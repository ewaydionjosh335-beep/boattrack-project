// Runnable check for the provisioning / verification / wipe fixes.
// Runs the browser modules in Node via a temporary .mjs copy.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(path.join(tmpdir(), 'boat-check-'));
for (const file of ['api.js', 'auth.js', 'seed.js']) {
  const src = (await readFile(new URL(`../js/${file}`, import.meta.url), 'utf8'))
    .replace(/(['"]\.\/[a-z]+)\.js(['"])/g, '$1.mjs$2');
  await writeFile(path.join(dir, file.replace(/\.js$/, '.mjs')), src);
}
// Admin shared helpers: point the absolute /js/*.js imports at the flat copies.
await writeFile(
  path.join(dir, 'ui.mjs'),
  await readFile(new URL('../js/ui.js', import.meta.url), 'utf8')
);
await writeFile(
  path.join(dir, 'common.mjs'),
  (await readFile(new URL('../admin/common.js', import.meta.url), 'utf8'))
    .replace('"/js/api.js"', '"./api.mjs"')
    .replace('"/js/ui.js"', '"./ui.mjs"')
);
// weatherService has no relative imports; copy flat so Node treats it as ESM.
await writeFile(
  path.join(dir, 'weatherService.mjs'),
  await readFile(new URL('../js/services/weatherService.js', import.meta.url), 'utf8')
);

const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
  clear: () => store.clear()
};
globalThis.window = { crypto: globalThis.crypto };

// Minimal DOM shim so ui.confirm's promise plumbing can be exercised in Node.
class FakeEl {
  constructor() {
    this.children = [];
    this.style = {};
    this.attrs = {};
    this.className = '';
    this.textContent = '';
    this.innerHTML = '';
    this._q = new Map();
  }
  appendChild(child) { this.children.push(child); child.parentNode = this; return child; }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(c => c !== this);
    this.parentNode = null;
  }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener() {}
  focus() {}
  querySelector(sel) {
    if (!this._q.has(sel)) this._q.set(sel, new FakeEl());
    return this._q.get(sel);
  }
  querySelectorAll() { return []; }
}
const fakeBody = new FakeEl();
globalThis.document = {
  createElement: () => new FakeEl(),
  body: fakeBody,
  activeElement: null,
  addEventListener() {},
  removeEventListener() {},
  querySelector: () => null
};
globalThis.requestAnimationFrame = (fn) => fn();

const { api, ensureCSRFToken } = await import(pathToFileURL(path.join(dir, 'api.mjs')));
const { auth } = await import(pathToFileURL(path.join(dir, 'auth.mjs')));
const { ui } = await import(pathToFileURL(path.join(dir, 'ui.mjs')));

// ui.confirm must resolve true for a plain `await ui.confirm(msg)` call. It used
// to invoke a missing onConfirm, throw, and resolve false — so every destructive
// action closed the dialog and did nothing.
{
  const pending = ui.confirm('Delete this?');
  fakeBody.children.at(-1).querySelector('#confirmModal').onclick();
  assert.equal(await pending, true, 'confirm without a callback resolves true');
}
{
  let ran = 0;
  const pending = ui.confirm('Delete this?', async () => { ran++; });
  fakeBody.children.at(-1).querySelector('#confirmModal').onclick();
  assert.equal(await pending, true, 'callback form resolves true');
  assert.equal(ran, 1, 'callback form still runs the callback');
}
{
  const realToast = ui.showToast;
  let toast = null;
  ui.showToast = (msg, type) => { toast = { msg, type }; };
  const pending = ui.confirm('Delete this?', async () => { throw new Error('nope'); });
  fakeBody.children.at(-1).querySelector('#confirmModal').onclick();
  assert.equal(await pending, false, 'failed callback resolves false');
  assert.equal(toast?.type, 'error', 'failed callback surfaces an error toast');
  ui.showToast = realToast;
}
{
  const pending = ui.confirm('Delete this?');
  fakeBody.children.at(-1).querySelector('#cancelModal').onclick();
  assert.equal(await pending, false, 'cancel resolves false');
}
const { seedDatabase } = await import(pathToFileURL(path.join(dir, 'seed.mjs')));
const { weatherService } = await import(pathToFileURL(path.join(dir, 'weatherService.mjs')));
const { handleApiError, formatDisplayDate } = await import(pathToFileURL(path.join(dir, 'common.mjs')));

// Admin shared helpers: plain-string errors surface, and dates render in PHT.
assert.equal(handleApiError('plain failure', { toast: false }), 'plain failure');
assert.equal(handleApiError(new Error('object failure'), { toast: false }), 'object failure');
assert.equal(handleApiError(undefined, { toast: false, fallbackMessage: 'fallback' }), 'fallback');
// 22:00 UTC is 06:00 the next day in Manila (UTC+8); a device-local render would miss it.
const boundary = new Date('2026-01-01T22:00:00Z');
assert.equal(new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', day: '2-digit' }).format(boundary), '01');
assert.ok(
  formatDisplayDate(boundary, { year: 'numeric', month: '2-digit', day: '2-digit' }).includes('02'),
  'formatDisplayDate renders the Manila calendar day'
);

const session = { user_id: 'usr_admin', role: 'administrator', expires_at: new Date(Date.now() + 3600e3).toISOString() };
const csrfToken = ensureCSRFToken();
const seedBoat = { id: 'b1', name: 'B1', operator_id: 'usr_op', registration_status: 'Pending', boat_status: 'Active', boat_type: 'Passenger Ferry', registration_type: 'Franchised', passenger_capacity: 10, max_load_kg: 2000 };
const seedUsers = [
  { id: 'usr_admin', full_name: 'Admin', role: 'administrator', status: 'Active' },
  { id: 'usr_op', full_name: 'Operator', role: 'boat_operator', status: 'Active' },
  { id: 'usr_suspended', full_name: 'Suspended', role: 'boat_operator', status: 'Suspended' },
  { id: 'usr_pax', full_name: 'Applicant', role: 'passenger', status: 'Active', password_hash: 'old-hash' }
];

// Admin-only operations reject non-admin sessions at the API layer.
api._set('session', { ...session, user_id: 'usr_pax', role: 'passenger' });
await assert.rejects(api.users.create({ full_name: 'X', username: 'x' }), /Forbidden/);
await assert.rejects(api.users.delete('usr_op'), /Forbidden/);
await assert.rejects(api.boats.verify('b1', { registration_status: 'Verified' }), /Forbidden/);
await assert.rejects(api.routes.create({ origin_terminal_id: 'a', destination_terminal_id: 'b', fare: 1 }), /Forbidden/);
await assert.rejects(api.terminals.create({ name: 'T', location: 'L' }), /Forbidden/);
await assert.rejects(api.settings.update({ cargo_rate_per_kg: 1 }), /Forbidden/);
await assert.rejects(api.crewApplications.verifyAndProvision('c1', {}), /Forbidden/);

// Boat approval: documents, active operator, and no silent un-suspension.
api._set('session', session);
api._set('users', seedUsers);
api._set('boats', [seedBoat]);
api._set('boat_documents', []);
await assert.rejects(api.boats.verify('b1', { registration_status: 'Verified', operator_id: 'usr_op' }, csrfToken), /documents/);
api._set('boat_documents', [{ id: 'd1', boat_id: 'b1' }]);
await assert.rejects(api.boats.verify('b1', { registration_status: 'Verified', operator_id: null }, csrfToken), /active boat operator/);
await assert.rejects(api.boats.verify('b1', { registration_status: 'Verified', operator_id: 'usr_suspended' }, csrfToken), /active boat operator/);

let boat = await api.boats.verify('b1', { registration_status: 'Verified', operator_id: 'usr_op' }, csrfToken);
assert.equal(boat.registration_status, 'Verified');
api._set('boats', [{ ...boat, boat_status: 'Suspended' }]);
boat = await api.boats.verify('b1', { registration_status: 'Verified', operator_id: 'usr_op' }, csrfToken);
assert.equal(boat.boat_status, 'Suspended');

// Rejection requires a reason at the API level, not only in the page.
api._set('boats', [seedBoat]);
await assert.rejects(api.boats.verify('b1', { registration_status: 'Rejected' }, csrfToken), /reason/);
await assert.rejects(api.boats.verify('b1', { registration_status: 'Rejected', remarks: '   ' }, csrfToken), /reason/);
const rejectedBoat = await api.boats.verify('b1', { registration_status: 'Rejected', remarks: 'Hull damage' }, csrfToken);
assert.equal(rejectedBoat.registration_status, 'Rejected');

// Suspension holds scheduled trips and notifies passengers + operator.
api._set('boats', [seedBoat]);
api._set('trips', [{ id: 't1', boat_id: 'b1', trip_status: 'Scheduled' }]);
api._set('manifests', [{ id: 'm1', trip_id: 't1', passenger_id: 'p1' }]);
api._set('passengers', [{ id: 'p1', user_id: 'usr_pax' }]);
api._set('notifications', []);
await api.boats.updateStatus('b1', 'Suspended', 'Maintenance', csrfToken);
assert.equal(api._get('trips')[0].trip_status, 'Held');
const notifs = api._get('notifications');
assert.ok(notifs.some(n => n.user_id === 'usr_pax'), 'passenger notified');
assert.ok(notifs.some(n => n.user_id === 'usr_op'), 'operator notified');

// Reactivation releases only trips the suspension held; manually held trips stay held.
api._set('boats', [seedBoat]);
api._set('trips', [
  { id: 't1', boat_id: 'b1', trip_status: 'Scheduled' },
  { id: 't2', boat_id: 'b1', trip_status: 'Held', held_reason: 'Awaiting payment review' }
]);
api._set('manifests', []);
api._set('notifications', []);
await api.boats.updateStatus('b1', 'Suspended', 'Maintenance', csrfToken);
assert.equal(api._get('trips')[0].trip_status, 'Held');
assert.equal(api._get('trips')[1].trip_status, 'Held', 'manually held trip untouched');
await api.boats.updateStatus('b1', 'Active', null, csrfToken);
const after = api._get('trips');
assert.equal(after[0].trip_status, 'Scheduled', 'suspension-held trip resumed');
assert.equal(after[1].trip_status, 'Held', 'manual hold survives reactivation');

// Suspension is a hard block for release, coast guard approval, and departure.
api._set('boats', [seedBoat]);
api._set('trips', [{ id: 't1', boat_id: 'b1', route_id: 'r1', trip_status: 'Scheduled', approval_revision: 0 }]);
api._set('departure_approvals', []);
await api.boats.updateStatus('b1', 'Suspended', 'Hull damage', csrfToken);
await assert.rejects(api.departureApprovals.create({ trip_id: 't1', decision: 'Approved', recorded_at: new Date().toISOString() }), /Reactivate/);
await assert.rejects(api.trips.updateStatus('t1', 'Scheduled'), /Reactivate/);
// Even a Scheduled trip with a current approval cannot depart while suspended.
api._set('trips', [{ id: 't1', boat_id: 'b1', route_id: 'r1', trip_status: 'Scheduled', approval_revision: 0 }]);
api._set('departure_approvals', [{ id: 'da_seed', trip_id: 't1', decision: 'Approved', trip_revision: 0, recorded_at: new Date().toISOString() }]);
await assert.rejects(api.trips.markDeparted('t1'), /Reactivate/);
// Reactivation is the only way back.
await api.boats.updateStatus('b1', 'Active', null, csrfToken);
assert.equal(api._get('trips')[0].trip_status, 'Scheduled', 'reactivation releases suspension-held trips');
const cleared = await api.departureApprovals.create({ trip_id: 't1', decision: 'Approved', recorded_at: new Date().toISOString() });
assert.equal(cleared.decision, 'Approved', 'approval works once the boat is active');

// Cached weather re-selects the hour for the caller's target time.
const hour = (t, temp) => ({ for_time: t, temperature_c: temp, wind_speed_kmh: 10, wind_gust_kmh: 15, precipitation_probability: 10, precipitation_mm: 0, weather_code: 1, visibility_m: 10000 });
localStorage.setItem('weather_cache_term1', JSON.stringify({
  terminal_id: 'term1', fetched_at: Date.now(),
  for_time: '2026-01-01T10:00:00+08:00', temperature_c: 30,
  hourly: [hour('2026-01-01T10:00:00+08:00', 30), hour('2026-01-01T14:00:00+08:00', 20)]
}));
const cachedWeather = await weatherService.fetchForTerminal({ id: 'term1', lat: 1, lng: 1 }, '2026-01-01T14:00:00+08:00');
assert.equal(cachedWeather.temperature_c, 20, 'cache hit uses the target hour, not the cached hour');

// The forecast is not truncated to the first 24 hours.
const times = [], temps = [];
for (let i = 0; i < 72; i++) {
  times.push(new Date(Date.UTC(2026, 0, 1, 0) + i * 3600e3).toISOString());
  temps.push(i);
}
globalThis.fetch = async () => ({
  ok: true,
  json: async () => ({ hourly: {
    time: times,
    temperature_2m: temps,
    precipitation_probability: times.map(() => 1),
    precipitation: times.map(() => 0),
    weather_code: times.map(() => 1),
    wind_speed_10m: times.map(() => 10),
    wind_gusts_10m: times.map(() => 15),
    visibility: times.map(() => 10000)
  } })
});
const farWeather = await weatherService.fetchForTerminal({ id: 'term_far', lat: 1, lng: 1 }, times[40]);
assert.equal(farWeather.temperature_c, 40, 'reads hourly entries beyond the first 24 hours');

// Manual refresh bypasses a fresh cache; automatic reads still use it.
localStorage.setItem('weather_cache_term_force', JSON.stringify({
  terminal_id: 'term_force', fetched_at: Date.now(), for_time: times[0], temperature_c: 5,
  hourly: [hour(times[0], 5)]
}));
const cachedNoForce = await weatherService.fetchForTerminal({ id: 'term_force', lat: 1, lng: 1 }, times[0]);
assert.equal(cachedNoForce.temperature_c, 5, 'default read uses the cache');
const forcedWeather = await weatherService.fetchForTerminal({ id: 'term_force', lat: 1, lng: 1 }, times[0], { force: true });
assert.equal(forcedWeather.temperature_c, 0, 'force bypasses the cache');

// Schedule edits are allowed with an existing approval: the revision bump expires it.
api._set('boats', [{ ...seedBoat, registration_status: 'Verified', boat_status: 'Active' }]);
api._set('trips', [{ id: 't_edit', boat_id: 'b1', route_id: 'r1', departure_time: new Date(Date.now() + 3600e3).toISOString(), required_passengers: 5, trip_status: 'Scheduled', approval_revision: 0 }]);
api._set('manifests', []);
api._set('bookings', []);
api._set('departure_approvals', [{ id: 'da_edit', trip_id: 't_edit', decision: 'Approved', trip_revision: 0, recorded_at: new Date().toISOString() }]);
const editedTrip = await api.trips.update('t_edit', { departure_time: new Date(Date.now() + 7200e3).toISOString() });
assert.equal(editedTrip.approval_revision, 1, 'edit bumps approval_revision, expiring the old clearance');

// Provisioning an existing applicant promotes the account and reuses one crew row.
api._set('crew_applications', [{ id: 'c1', applicant_user_id: 'usr_pax', full_name: 'Applicant', boat_id: 'b1', stage: 'Pending Admin Verification' }]);
api._set('crew_members', []);
await api.crewApplications.verifyAndProvision('c1', { password: 'new-pass', email: 'promoted@x.local', username: 'promoted' }, csrfToken);
const promoted = api._get('users').find(u => u.id === 'usr_pax');
assert.equal(promoted.role, 'crew');
assert.equal(promoted.status, 'Active');
assert.equal(promoted.must_change_password, true);
assert.equal(promoted.email, 'promoted@x.local', 'admin-edited email is applied');
assert.equal(promoted.username, 'promoted', 'admin-edited username is applied');
assert.notEqual(promoted.password_hash, 'old-hash');
const members = api._get('crew_members').filter(m => m.user_id === 'usr_pax');
assert.equal(members.length, 1);
assert.equal(members[0].boat_id, 'b1');

// Discount rates apply to API-calculated passenger bookings, not just walk-ins.
api._set('settings', { discount_rate_senior: 20, discount_rate_pwd: 10, discount_rate_student: 5, cargo_rate_per_kg: 2.00 });
api._set('routes', [{ id: 'rte_1', origin_terminal_id: 'a', destination_terminal_id: 'b', fare: 100 }]);
api._set('trips', [{ id: 'trip_1', route_id: 'rte_1', trip_status: 'Scheduled', departure_time: new Date(Date.now() + 86400e3).toISOString() }]);
assert.equal(api._calculateAmountDue('trip_1', 'Passenger', 2, 0, 'Adult'), 200);
assert.equal(api._calculateAmountDue('trip_1', 'Passenger', 2, 0, 'Senior'), 160);
assert.equal(api._calculateAmountDue('trip_1', 'Passenger', 2, 0, 'PWD'), 180);
assert.equal(api._calculateAmountDue('trip_1', 'Passenger', 2, 0, 'Student'), 190);
const discountBooking = await api.bookings.create({ passenger_id: 'psg_discount', trip_id: 'trip_1', booking_type: 'Passenger', passenger_count: 1, discount_type: 'Student' });
assert.equal(discountBooking.amount_due, 95);
api._set('settings', { discount_rate_senior: 20, discount_rate_pwd: 10, discount_rate_student: 50, cargo_rate_per_kg: 2.00 });
const reviewed = await api.bookings.updateReview(discountBooking.id, { status: 'Approved' });
assert.equal(reviewed.amount_due, 50);

// Route edits cannot create duplicates.
api._set('terminals', [
  { id: 'a', name: 'Terminal A', location: 'A' },
  { id: 'b', name: 'Terminal B', location: 'B' },
  { id: 'c', name: 'Terminal C', location: 'C' }
]);
api._set('routes', [
  { id: 'rte_1', origin_terminal_id: 'a', destination_terminal_id: 'b', fare: 100 },
  { id: 'rte_2', origin_terminal_id: 'a', destination_terminal_id: 'c', fare: 100 }
]);
await assert.rejects(api.routes.update('rte_2', { origin_terminal_id: 'a', destination_terminal_id: 'b', fare: 100 }, csrfToken), /already exists/);
assert.equal(api._get('routes').find(r => r.id === 'rte_2').destination_terminal_id, 'c');

// Route creation rejects the same pair in either direction.
await assert.rejects(api.routes.create({ origin_terminal_id: 'a', destination_terminal_id: 'b', fare: 100 }, csrfToken), /already exists/);
await assert.rejects(api.routes.create({ origin_terminal_id: 'b', destination_terminal_id: 'a', fare: 100 }, csrfToken), /already exists/);
assert.equal(api._get('routes').length, 2);
await api.routes.create({ origin_terminal_id: 'b', destination_terminal_id: 'c', fare: 100 }, csrfToken);
assert.equal(api._get('routes').length, 3);

// Terminal coordinates are validated and coerced before Leaflet sees them.
  api._set('terminals', [{ id: 'term_1', name: 'Terminal', location: 'Loc', coast_guard_personnel: 'PCG', lat: 14.4, lng: 121.2 }]);
  await assert.rejects(api.terminals.create({ name: 'Bad', location: 'Loc', lat: 'abc', lng: '121' }, csrfToken), /Latitude/);
  // Partial coordinates (only one provided) should not update - they keep existing values
  const partialUpdate = await api.terminals.update('term_1', { lat: '14.5', lng: '' }, csrfToken);
  assert.equal(partialUpdate.lat, 14.4); // lat unchanged because lng was empty
  assert.equal(partialUpdate.lng, 121.2); // lng unchanged
await assert.rejects(api.terminals.update('term_1', { lat: '14.5', lng: 'not-a-number' }, csrfToken), /Longitude/);
const fixedTerminal = await api.terminals.update('term_1', { lat: '14.5', lng: '121.25' }, csrfToken);
  assert.equal(fixedTerminal.lat, 14.5);
  assert.equal(fixedTerminal.lng, 121.25);
  const clearedTerminal = await api.terminals.update('term_1', { lat: null, lng: null }, csrfToken);
  assert.equal(clearedTerminal.lat, null);
  assert.equal(clearedTerminal.lng, null);

// GPS simulation moves boats on any active trip, not only Departed ones.
api._set('boats', [{ id: 'b1' }, { id: 'b2' }]);
api._set('trips', [
  { id: 't1', boat_id: 'b1', trip_status: 'Scheduled' },
  { id: 't2', boat_id: 'b2', trip_status: 'Arrived' }
]);
api._set('gps_logs', []);
const gpsLogs = await api.gpsLogs.simulateMovement();
assert.ok(gpsLogs.some(l => l.boat_id === 'b1'), 'scheduled boat moved');
assert.ok(!gpsLogs.some(l => l.boat_id === 'b2'), 'arrived boat stays put');

// Simulation steers active boats toward their destination terminal so the live ETA converges.
api._set('terminals', [{ id: 'term_gps', lat: 14.40, lng: 121.30 }]);
api._set('routes', [{ id: 'rt_gps', destination_terminal_id: 'term_gps' }]);
api._set('trips', [{ id: 't_gps', boat_id: 'b_gps', trip_status: 'Departed', route_id: 'rt_gps' }]);
api._set('boats', [{ id: 'b_gps' }]);
api._set('gps_logs', [{ id: 'g0', boat_id: 'b_gps', lat: 14.40, lng: 121.20, recorded_at: new Date(Date.now() - 60000).toISOString() }]);
await api.gpsLogs.simulateMovement();
const steered = api._get('gps_logs').filter(l => l.boat_id === 'b_gps').pop();
assert.ok(steered.lng > 121.20, 'simulation moves the boat toward its destination terminal');

// A boat holding both a Departed and a Scheduled trip still gets one log per tick;
// duplicate near-simultaneous logs would break the speed-based ETA.
api._set('trips', [
  { id: 't_a', boat_id: 'b_dup', trip_status: 'Departed', route_id: 'rt_gps', departure_time: '2026-01-01T06:00:00' },
  { id: 't_b', boat_id: 'b_dup', trip_status: 'Scheduled', route_id: 'rt_gps', departure_time: '2026-01-02T06:00:00' }
]);
api._set('boats', [{ id: 'b_dup' }]);
api._set('gps_logs', []);
await api.gpsLogs.simulateMovement();
assert.equal(api._get('gps_logs').filter(l => l.boat_id === 'b_dup').length, 1, 'a boat with two active trips gets a single log per simulation tick');

// Crew GPS broadcast records the device position against the crew's assigned vessel.
api._set('session', { user_id: 'usr_gps', role: 'crew', expires_at: new Date(Date.now() + 3600e3).toISOString() });
api._set('crew_members', [{ id: 'cm_gps', user_id: 'usr_gps', boat_id: 'b_gps', status: 'Active' }]);
api._set('gps_logs', []);
const gpsEntry = await api.gpsLogs.record({ lat: '14.401', lng: '121.2' });
assert.equal(gpsEntry.boat_id, 'b_gps', 'crew GPS point records against their assigned boat');
assert.equal(gpsEntry.lat, 14.401, 'crew GPS latitude is stored as a number');
await assert.rejects(api.gpsLogs.record({ lat: 'abc', lng: '121.2' }), /coordinates/, 'invalid GPS coordinates are rejected');
api._set('crew_members', [{ id: 'cm_gps', user_id: 'usr_gps', boat_id: null, status: 'Active' }]);
await assert.rejects(api.gpsLogs.record({ lat: 14.4, lng: 121.2 }), /vessel/, 'crew without a vessel cannot broadcast GPS');
api._set('session', { user_id: 'usr_pax', role: 'passenger', expires_at: new Date(Date.now() + 3600e3).toISOString() });
await assert.rejects(api.gpsLogs.record({ lat: 14.4, lng: 121.2 }), /Forbidden|crew/, 'passengers cannot broadcast vessel GPS');

// SOS acknowledgement records who acknowledged it.
api._set('session', session);
api._set('alerts', [{ id: 'alert_1', status: 'Open' }]);
const acked = await api.alerts.acknowledge('alert_1', null, csrfToken);
assert.equal(acked.acknowledged_by, 'usr_admin');
assert.ok(acked.acknowledged_at);

// Self-service profile/password: own whitelisted fields only, hash verified once.
api._set('session', session);
const selfUser = await api.users.create({
  full_name: 'Self User', email: 'self@x.local', username: 'selfuser',
  password_hash: 'oldpass1', role: 'port_manager', status: 'Active'
}, csrfToken);
api._set('session', { ...session, user_id: selfUser.id, role: 'port_manager' });

const selfUpdated = await api.users.updateSelf({
  full_name: 'Renamed', contact: '0917', role: 'administrator', status: 'Suspended', email: 'evil@x.local'
});
assert.equal(selfUpdated.full_name, 'Renamed');
assert.equal(selfUpdated.contact, '0917');
assert.equal(selfUpdated.role, 'port_manager', 'role cannot be escalated');
assert.equal(selfUpdated.status, 'Active', 'status cannot be changed');
assert.equal(selfUpdated.email, 'self@x.local', 'email is not self-editable');

await assert.rejects(api.users.changePassword('wrongpass', 'newpass1'), /incorrect/);
const pwChanged = await api.users.changePassword('oldpass1', 'newpass1');
assert.equal(pwChanged.must_change_password, false);
assert.ok(pwChanged.password_salt, 'new password is salted');
assert.notEqual(pwChanged.password_hash, 'oldpass1');
await assert.rejects(api.auth.login('self@x.local', 'oldpass1'), /Invalid/);
const reLogin = await api.auth.login('self@x.local', 'newpass1');
assert.equal(reLogin.user_id, selfUser.id);

// --- Boat Owner self-service paths ---
// Owners register boats for themselves only; every admin-controlled field is forced off.
api._set('session', { user_id: 'usr_owner1', role: 'boat_owner', expires_at: new Date(Date.now() + 3600e3).toISOString() });
const ownerBoat = await api.boats.create({
  name: 'Owner Bangka', owner_id: 'someone_else', registration_status: 'Verified', verified_by: 'usr_admin',
  operator_id: 'usr_op', registration_type: 'Franchised', home_terminal_id: 'term_1', discount_rates: { x: 1 },
  passenger_capacity: 20, cargo_capacity: 100, max_load_kg: 2000
}, csrfToken);
assert.equal(ownerBoat.owner_id, 'usr_owner1', 'owner_id stamped from session, not payload');
assert.equal(ownerBoat.registration_status, 'Pending', 'owner submissions always start Pending');
assert.equal(ownerBoat.verified_by, null, 'owner cannot self-verify');
assert.equal(ownerBoat.operator_id, null, 'operator stays admin-assigned');
assert.equal(ownerBoat.registration_type, null, 'registration type stays admin-set');
assert.equal(ownerBoat.home_terminal_id, null, 'home terminal stays admin-set');
assert.equal(ownerBoat.discount_rates, null, 'discount rates stay admin-set');

// Editing a Pending boat keeps it Pending, preserves admin-controlled fields, and
// does not count as a resubmission. Zero cargo capacity survives the round-trip.
const edited = await api.boats.update(ownerBoat.id, {
  name: 'Owner Bangka II', passenger_capacity: 25, cargo_capacity: 0, max_load_kg: 25 * 65,
  registration_status: 'Verified', verified_by: 'usr_admin', operator_id: 'usr_op', boat_status: 'Suspended'
}, csrfToken);
assert.equal(edited.name, 'Owner Bangka II');
assert.equal(edited.registration_status, 'Pending', 'edit cannot self-verify');
assert.equal(edited.verified_by, null, 'edit cannot forge verifier');
assert.equal(edited.operator_id, null, 'edit cannot self-assign operator');
assert.equal(edited.boat_status, 'Active', 'edit cannot suspend/unsuspend the boat');
assert.equal(edited.cargo_capacity, 0, 'zero cargo capacity is preserved');
assert.equal(edited.resubmission_count, 0, 'editing a Pending boat is not a resubmission');

// Resubmitting a rejected boat: admin remarks survive, count increments once.
const rejected = { ...edited, registration_status: 'Rejected', remarks: 'Hull damage' };
api._set('boats', [rejected]);
const resubmitted = await api.boats.update(rejected.id, { name: 'Owner Bangka II', passenger_capacity: 25, cargo_capacity: 0, max_load_kg: 25 * 65 }, csrfToken);
assert.equal(resubmitted.registration_status, 'Pending', 'resubmission returns the boat to Pending');
assert.equal(resubmitted.remarks, 'Hull damage', 'admin rejection remarks survive resubmission');
assert.equal(resubmitted.resubmission_count, 1, 'resubmission count increments only on the rejected transition');

// Other owners' boats and already-Verified boats are off-limits.
api._set('boats', [{ ...rejected, owner_id: 'usr_owner2' }]);
await assert.rejects(api.boats.update(rejected.id, { name: 'Hijack' }, csrfToken), /your own boats/);
api._set('boats', [{ ...rejected, owner_id: 'usr_owner1', registration_status: 'Verified' }]);
await assert.rejects(api.boats.update(rejected.id, { name: 'Sneak edit' }, csrfToken), /locked/);

// Crew: own-boat crew only, operational fields only, and the linked login account
// (suspension) stays an administrator decision.
api._set('boats', [{ id: 'boat_own', owner_id: 'usr_owner1' }, { id: 'boat_other', owner_id: 'usr_owner2' }]);
api._set('crew_members', [
  { id: 'cm_own', boat_id: 'boat_own', contact: '', status: 'Active', role: 'Crew', user_id: 'usr_crew1' },
  { id: 'cm_other', boat_id: 'boat_other', contact: '', status: 'Active', role: 'Crew', user_id: 'usr_crew2' }
]);
const crewUpdated = await api.crewMembers.update('cm_own', { contact: '0917', status: 'Inactive', role: 'Captain', boat_id: 'boat_other' }, csrfToken);
assert.equal(crewUpdated.contact, '0917');
assert.equal(crewUpdated.status, 'Inactive');
assert.equal(crewUpdated.role, 'Crew', 'crew role is not owner-editable');
assert.equal(crewUpdated.boat_id, 'boat_own', 'crew reassignment is not owner-editable');
await assert.rejects(api.crewMembers.update('cm_other', { contact: 'x' }, csrfToken), /assigned to your own boats/);
await assert.rejects(api.crewMembers.update('cm_own', { status: 'Verified' }, csrfToken), /Invalid crew status/);
api._set('users', [{ id: 'usr_crew1', status: 'Suspended' }]);
await assert.rejects(api.users.update('usr_crew1', { status: 'Active' }), /Forbidden/, 'owner cannot reactivate a suspended account');

// Capacity defaults preserve legitimate zeros; passenger capacity matches the approval rule.
await assert.rejects(
  api.boats.create({ name: 'No Pax', passenger_capacity: 0, max_load_kg: 2000 }, csrfToken),
  /greater than 0/,
  'a boat with 0 passengers can never be approved, so creation rejects it'
);
const cargoOnly = await api.boats.create({ name: 'Cargo Only', boat_type: 'Cargo', passenger_capacity: 1, cargo_capacity: 0, max_load_kg: 100 }, csrfToken);
assert.equal(cargoOnly.cargo_capacity, 0, 'zero cargo capacity is not replaced by the 500kg default');

// Documents are owner-scoped and the uploaded evidence is kept, not discarded.
const ownerDoc = await api.boatDocuments.create({ boat_id: cargoOnly.id, file_name: 'permit.pdf', data_url: 'data:application/pdf;base64,AAA' }, csrfToken);
assert.equal(ownerDoc.data_url, 'data:application/pdf;base64,AAA', 'uploaded evidence is stored');
api._set('boats', [{ ...cargoOnly, owner_id: 'usr_owner2' }]);
await assert.rejects(api.boatDocuments.create({ boat_id: cargoOnly.id, file_name: 'x.pdf' }, csrfToken), /your own boats/);
localStorage.removeItem('session');
await assert.rejects(api.boatDocuments.create({ boat_id: cargoOnly.id, file_name: 'x.pdf' }), /login required/);

// Owners can remove a rejected document (replacement, not just stacking) —
// only on their own boats, and only while the boat is not yet verified.
api._set('session', { user_id: 'usr_owner1', role: 'boat_owner', expires_at: new Date(Date.now() + 3600e3).toISOString() });
api._set('boats', [{ ...cargoOnly, owner_id: 'usr_owner1', registration_status: 'Rejected' }]);
api._set('boat_documents', [
  { id: 'doc_own', boat_id: cargoOnly.id, file_name: 'wrong-permit.pdf' },
  { id: 'doc_foreign', boat_id: 'boat_other', file_name: 'other.pdf' }
]);
await assert.rejects(api.boatDocuments.delete('doc_foreign', csrfToken), /your own boats/);
assert.equal(api._get('boat_documents').length, 2);
await api.boatDocuments.delete('doc_own', csrfToken);
assert.equal(api._get('boat_documents').length, 1, 'owner deletes own rejected document');
api._set('boats', [{ ...cargoOnly, owner_id: 'usr_owner1', registration_status: 'Verified' }]);
api._set('boat_documents', [{ id: 'doc_verified', boat_id: cargoOnly.id, file_name: 'final.pdf' }]);
await assert.rejects(api.boatDocuments.delete('doc_verified', csrfToken), /locked/, 'verified boat documents are locked to the owner');

// Owner contact edits write through to the linked crew account (single source).
api._set('boats', [{ id: 'boat_own', owner_id: 'usr_owner1' }]);
api._set('crew_members', [{ id: 'cm_own', boat_id: 'boat_own', contact: '', status: 'Active', user_id: 'usr_crew1' }]);
api._set('users', [{ id: 'usr_crew1', role: 'crew', status: 'Active', contact: '' }]);
await api.crewMembers.update('cm_own', { contact: '0917 555 1234' }, csrfToken);
assert.equal(api._get('users')[0].contact, '0917 555 1234', 'owner edit reaches the crew user account');

// Operators manage crew on boats they operate — same guard, anchored to operator_id.
api._set('session', { user_id: 'usr_op', role: 'boat_operator', expires_at: new Date(Date.now() + 3600e3).toISOString() });
api._set('boats', [
  { id: 'boat_op', owner_id: 'usr_owner1', operator_id: 'usr_op' },
  { id: 'boat_op2', owner_id: 'usr_owner1', operator_id: 'usr_op2' }
]);
api._set('crew_members', [
  { id: 'cm_op', boat_id: 'boat_op', contact: '', status: 'Active', user_id: 'usr_crew1' },
  { id: 'cm_op2', boat_id: 'boat_op2', contact: '', status: 'Active', user_id: 'usr_crew2' }
]);
const opCrew = await api.crewMembers.update('cm_op', { status: 'Inactive' }, csrfToken);
assert.equal(opCrew.status, 'Inactive', 'operator manages crew on their operated boat');
await assert.rejects(api.crewMembers.update('cm_op2', { status: 'Inactive' }, csrfToken), /your own boats/);
await assert.rejects(api.users.update('usr_crew1', { status: 'Active' }), /Forbidden/, 'operator cannot touch login accounts');
await assert.rejects(api.boatDocuments.delete('doc_verified', csrfToken), /Forbidden/, 'documents stay owner/admin scoped');

// Administrator paths are unchanged by the owner branches.
api._set('session', { user_id: 'usr_admin', role: 'administrator', expires_at: new Date(Date.now() + 3600e3).toISOString() });
api._set('boats', [{ ...rejected, owner_id: 'usr_owner1', registration_status: 'Verified' }]);
const adminEdit = await api.boats.update(rejected.id, { name: 'Admin Renamed' }, csrfToken);
assert.equal(adminEdit.name, 'Admin Renamed', 'admin edit path still works');

// crewMembers.create accepts a csrfToken parameter (was a ReferenceError before).
api._set('session', { user_id: 'usr_admin', role: 'administrator', expires_at: new Date(Date.now() + 3600e3).toISOString() });
api._set('crew_members', []);
const createdCrew = await api.crewMembers.create({ user_id: 'u1', full_name: 'Direct Crew', boat_id: 'boat_op', role: 'Crew', status: 'Active' }, csrfToken);
assert.equal(createdCrew.full_name, 'Direct Crew', 'direct crew member create works with csrfToken');
assert.equal(createdCrew.boat_id, 'boat_op');

// Owner is notified on verify (approved and rejected) — the missing link in the flow.
api._set('session', { user_id: 'usr_admin', role: 'administrator', expires_at: new Date(Date.now() + 3600e3).toISOString() });
api._set('users', [{ id: 'usr_op', role: 'boat_operator', status: 'Active' }]);
api._set('boats', [{ id: 'b_notif', owner_id: 'usr_owner1', name: 'Notify Boat', registration_status: 'Pending', boat_type: 'Normal', registration_type: 'Franchised', passenger_capacity: 10, max_load_kg: 650 }]);
api._set('boat_documents', [{ id: 'doc_notif', boat_id: 'b_notif' }]);
api._set('notifications', []);
await api.boats.verify('b_notif', { registration_status: 'Verified', operator_id: 'usr_op' }, csrfToken);
assert.ok(api._get('notifications').some(n => n.user_id === 'usr_owner1' && n.message.includes('verified and approved')), 'owner notified on approval');
api._set('boats', [{ id: 'b_notif2', owner_id: 'usr_owner1', name: 'Notify Boat 2', registration_status: 'Pending' }]);
api._set('notifications', []);
await api.boats.verify('b_notif2', { registration_status: 'Rejected', remarks: 'Hull damage' }, csrfToken);
assert.ok(api._get('notifications').some(n => n.user_id === 'usr_owner1' && n.message.includes('rejected')), 'owner notified on rejection');

// Owner is notified on suspend/reactivate via updateStatus.
api._set('boats', [{ id: 'b_notif3', owner_id: 'usr_owner1', name: 'Notify Boat 3', boat_status: 'Active' }]);
api._set('trips', []);
api._set('manifests', []);
api._set('notifications', []);
await api.boats.updateStatus('b_notif3', 'Suspended', 'Hull damage', csrfToken);
assert.ok(api._get('notifications').some(n => n.user_id === 'usr_owner1' && n.message.includes('suspended')), 'owner notified on suspension');
api._set('boats', [{ id: 'b_notif3', owner_id: 'usr_owner1', name: 'Notify Boat 3', boat_status: 'Suspended' }]);
api._set('trips', []);
api._set('manifests', []);
api._set('notifications', []);
await api.boats.updateStatus('b_notif3', 'Active', null, csrfToken);
assert.ok(api._get('notifications').some(n => n.user_id === 'usr_owner1' && n.message.includes('active again')), 'owner notified on reactivation');

// Operator crew-application writes — same scoped guard as crew list.
api._set('session', { user_id: 'usr_op', role: 'boat_operator', expires_at: new Date(Date.now() + 3600e3).toISOString() });
api._set('users', [{ id: 'usr_op', role: 'boat_operator', status: 'Active' }]);
api._set('boats', [
  { id: 'boat_op', owner_id: 'usr_owner1', operator_id: 'usr_op', registration_status: 'Verified', boat_status: 'Active' },
  { id: 'boat_op2', owner_id: 'usr_owner1', operator_id: 'usr_op2', registration_status: 'Verified', boat_status: 'Active' }
]);
api._set('crew_applications', []);

const opApp = await api.crewApplications.create({
  boat_id: 'boat_op', full_name: 'Operator Applicant', contact: '0917', stage: 'Accepted', applicant_user_id: 'usr_admin'
}, csrfToken);
// Operators file for walk-in applicants: no account is linked, and the stage is
// forced to the bottom of the pipeline even if they try to set it.
assert.equal(opApp.applicant_user_id, null, 'operator cannot link an applicant account');
assert.equal(opApp.stage, 'Requested', 'operator cannot pre-set the stage');
assert.equal(opApp.decided_at, null);
assert.equal(opApp.crew_member_id, null);
assert.equal(opApp.boat_id, 'boat_op');

await assert.rejects(api.crewApplications.create({
  boat_id: 'boat_op2', full_name: 'Other App', contact: '0917'
}, csrfToken), /boats you operate/, 'operator cannot apply for another operator\'s boat');

await assert.rejects(api.crewApplications.create({
  full_name: 'No Boat', contact: '0917'
}, csrfToken), /boat is required/i, 'operator must name a boat');

// Operator can advance/submit, but never finalize or invent a stage.
const advanced = await api.crewApplications.decide(opApp.id, 'Pending Admin Verification', csrfToken);
assert.equal(advanced.stage, 'Pending Admin Verification', 'operator submits to admin verification');
await assert.rejects(api.crewApplications.decide(opApp.id, 'Accepted', csrfToken), /Operators may only advance/, 'operator cannot accept an application');
await assert.rejects(api.crewApplications.decide(opApp.id, 'Accepted ', csrfToken), /Operators may only advance/, 'stage whitelist blocks padded values');

// Operator cannot decide another operator's application (app on boat they don't operate).
api._set('session', { user_id: 'usr_admin', role: 'administrator', expires_at: new Date(Date.now() + 3600e3).toISOString() });
const otherApp = await api.crewApplications.create({
  boat_id: 'boat_op2', full_name: 'Other App', contact: '0917', stage: 'Requested', applicant_user_id: 'usr_op2'
}, csrfToken);
api._set('session', { user_id: 'usr_op', role: 'boat_operator', expires_at: new Date(Date.now() + 3600e3).toISOString() });
await assert.rejects(api.crewApplications.decide(otherApp.id, 'Operator Review', csrfToken), /boats you operate/, 'operator scope enforced on decide');

// Regression: approving an operator-filed application must NOT promote the
// operator's own account to crew (applicant_user_id is null, so a new login is
// created and the operator keeps their role).
api._set('session', { user_id: 'usr_admin', role: 'administrator', expires_at: new Date(Date.now() + 3600e3).toISOString() });
api._set('users', [
  { id: 'usr_op', role: 'boat_operator', status: 'Active', full_name: 'Op', email: 'op@x.test' },
  { id: 'usr_owner1', role: 'boat_owner', status: 'Active' }
]);
api._set('boats', [{ id: 'boat_op', owner_id: 'usr_owner1', operator_id: 'usr_op', registration_status: 'Verified', boat_status: 'Active' }]);
api._set('crew_members', []);
const provisioned = await api.crewApplications.verifyAndProvision(opApp.id, {}, csrfToken);
const opAfter = api._get('users').find(u => u.id === 'usr_op');
assert.equal(opAfter.role, 'boat_operator', 'operator is not demoted when their application is approved');
assert.notEqual(provisioned.applicant_user_id, 'usr_op', 'a separate crew account is created');
assert.equal(api._get('users').find(u => u.id === provisioned.applicant_user_id).role, 'crew');

// Administrator paths unchanged.
api._set('session', { user_id: 'usr_admin', role: 'administrator', expires_at: new Date(Date.now() + 3600e3).toISOString() });
api._set('boats', [{ id: 'boat_op', owner_id: 'usr_owner1', operator_id: 'usr_op', registration_status: 'Verified', boat_status: 'Active' }]);
api._set('crew_applications', [{ id: 'capp_admin', boat_id: 'boat_op', stage: 'Requested' }]);
const adminDecided = await api.crewApplications.decide('capp_admin', 'Accepted', csrfToken);
assert.equal(adminDecided.stage, 'Accepted', 'admin can still accept applications');

// --- Crew safety evidence + revocation ---
// A new pre-departure inspection expires the departure clearance it may contradict;
// a post-arrival inspection does not.
const crewSession = { user_id: 'usr_crew1', role: 'crew', expires_at: new Date(Date.now() + 3600e3).toISOString() };
api._set('session', crewSession);
api._set('crew_members', [{ id: 'cm_safety', user_id: 'usr_crew1', boat_id: 'b1', status: 'Active' }]);
api._set('trips', [{ id: 't_insp', boat_id: 'b1', trip_status: 'Scheduled', approval_revision: 0 }]);
api._set('inspections', []);
await api.inspections.create({
  trip_id: 't_insp', boat_id: 'b1', inspection_type: 'Pre-departure',
  overall: 'Failed', items: [], counted_passengers: 1, manifest_count: 1
});
assert.equal(api._get('trips')[0].approval_revision, 1, 'pre-departure inspection expires the old approval');
await api.inspections.create({
  trip_id: 't_insp', boat_id: 'b1', inspection_type: 'Post-arrival', overall: 'Passed'
});
assert.equal(api._get('trips')[0].approval_revision, 1, 'post-arrival inspection does not expire an approval');

// Inactive crew cannot keep writing safety records or their profile.
api._set('crew_members', [{ id: 'cm_safety', user_id: 'usr_crew1', boat_id: 'b1', status: 'Inactive' }]);
await assert.rejects(
  api.inspections.create({ trip_id: 't_insp', boat_id: 'b1', inspection_type: 'Pre-departure' }),
  /inactive/, 'inactive crew cannot file inspections'
);
await assert.rejects(
  api.alerts.create({ trip_id: 't_insp', boat_id: 'b1' }),
  /inactive/, 'inactive crew cannot trigger SOS'
);
await assert.rejects(
  api.crewMembers.updateSelf('usr_crew1', { full_name: 'X' }),
  /inactive/, 'inactive crew cannot edit their crew record'
);
await assert.rejects(
  api.crewMembers.updateSelf('usr_someone_else', { full_name: 'X' }),
  /Unauthorized/, 'crew cannot edit another crew record'
);

// The watcher used by every crew page logs an Inactive member out and reports false.
auth._crewInactiveShown = false;
api._set('users', [{ id: 'usr_crew1', role: 'crew', status: 'Active', full_name: 'Crew' }]);
api._set('session', crewSession);
assert.equal(await auth.enforceActiveCrew(), false, 'watcher blocks an inactive crew session');
assert.equal(localStorage.getItem('session'), null, 'watcher clears the session');
auth._crewInactiveShown = false;
api._set('session', crewSession);
api._set('crew_members', [{ id: 'cm_safety', user_id: 'usr_crew1', boat_id: 'b1', status: 'Active' }]);
assert.equal(await auth.enforceActiveCrew(), true, 'watcher leaves an active crew session alone');

api._set('session', { user_id: 'usr_admin', role: 'administrator', expires_at: new Date(Date.now() + 3600e3).toISOString() });

// "Wipe Data (Keep Accounts)" sticks, and a forced seed fills the verification queues.
localStorage.clear();
api._set('users', [{ id: 'usr_kept', full_name: 'Kept', role: 'administrator', status: 'Active' }]);
await seedDatabase();
assert.equal(api._get('users')[0].id, 'usr_kept');
assert.equal(api._get('trips'), null);
assert.equal(api._get('seeded'), true);

await seedDatabase(true);
assert.ok(api._get('trips').length > 0);
assert.ok(api._get('boat_documents').length > 0);
assert.ok(api._get('boats').some(b => b.registration_status === 'Pending'));
assert.ok(api._get('crew_applications').some(a => a.stage === 'Pending Admin Verification'));

// Re-running the seed must not rewrite trip dates: moving old demo trips onto
// today made past schedules show up on the public board as if newly scheduled.
const savedTrips = api._get('trips');
savedTrips.find(t => t.id === 'trp_2').departure_time = '2020-01-01T09:00:00';
savedTrips.find(t => t.id === 'trp_2').eta = '2020-01-01T10:00:00';
api._set('trips', savedTrips);
await seedDatabase();
assert.equal(api._get('trips').find(t => t.id === 'trp_2').departure_time, '2020-01-01T09:00:00', 'past trip dates are not moved to today');

// A demo trip that an older build moved onto today is put back on its seed day.
const phtToday = (() => {
  const d = new Date(Date.now() + 8 * 3600e3);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
})();
const restoredTrips = api._get('trips');
const demo = restoredTrips.find(t => t.id === 'trp_2');
demo.created_at = '2020-01-01T08:00:00+08:00';
demo.departure_time = `${phtToday}T09:00:00`;
demo.eta = `${phtToday}T10:00:00`;
api._set('trips', restoredTrips);
await seedDatabase();
assert.equal(api._get('trips').find(t => t.id === 'trp_2').departure_time, '2020-01-01T09:00:00', 're-anchored demo trip returns to its seed day');

console.log('All checks passed.');
