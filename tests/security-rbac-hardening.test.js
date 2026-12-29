const { test, expect } = require('@playwright/test');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const STATE_FILE = path.join(ROOT, 'data', 'state.json');
const PORT = 5591;
const BASE = `http://127.0.0.1:${PORT}`;

function hashPw(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(pw, salt, 100000, 32, 'sha256');
  return { password: null, password_hash: hash.toString('hex'), password_salt: salt.toString('hex') };
}

function buildSeedState() {
  const pw = hashPw('TestPass123');
  const now = new Date().toISOString();
  const futureDep = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();

  const users = [
    { id: 'u_admin', full_name: 'Admin', email: 'admin@sec.test', username: 'admin', role: 'administrator', status: 'Active', ...pw },
    { id: 'u_mgr', full_name: 'Manager', email: 'mgr@sec.test', username: 'mgr', role: 'port_manager', status: 'Active', ...pw },
    { id: 'u_rec', full_name: 'Receptionist', email: 'rec@sec.test', username: 'rec', role: 'receptionist', status: 'Active', ...pw },
    { id: 'u_own1', full_name: 'Owner One', email: 'own1@sec.test', username: 'own1', role: 'boat_owner', status: 'Active', ...pw },
    { id: 'u_own2', full_name: 'Owner Two', email: 'own2@sec.test', username: 'own2', role: 'boat_owner', status: 'Active', ...pw },
    { id: 'u_op1', full_name: 'Operator One', email: 'op1@sec.test', username: 'op1', role: 'boat_operator', status: 'Active', ...pw },
    { id: 'u_op2', full_name: 'Operator Two', email: 'op2@sec.test', username: 'op2', role: 'boat_operator', status: 'Active', ...pw },
    { id: 'u_crew1', full_name: 'Crew One', email: 'crew1@sec.test', username: 'crew1', role: 'crew', status: 'Active', ...pw },
    { id: 'u_crew_inact', full_name: 'Inactive Crew', email: 'crewinact@sec.test', username: 'crewinact', role: 'crew', status: 'Active', ...pw },
    { id: 'u_pax1', full_name: 'Pax One', email: 'pax1@sec.test', username: 'pax1', role: 'passenger', status: 'Active', ...pw },
    { id: 'u_temp', full_name: 'Temp Password User', email: 'temp@sec.test', username: 'tempuser', role: 'receptionist', status: 'Active', must_change_password: true, ...pw },
  ];

  const state = {
    seeded: true,
    settings: { discount_rate_senior: 20, discount_rate_pwd: 20, discount_rate_student: 20, cargo_rate_per_kg: 2 },
    users,
    passengers: [
      { id: 'psg_1', user_id: 'u_pax1', full_name: 'Pax One', weight_kg: 65, created_at: now },
    ],
    terminals: [
      { id: 'term_1', name: 'Binangonan', location: 'Rizal', lat: 14.4619, lng: 121.1914 },
      { id: 'term_2', name: 'Talim', location: 'Rizal', lat: 14.3633, lng: 121.2198 },
    ],
    routes: [
      { id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 50 },
    ],
    boats: [
      { id: 'boat_1', owner_id: 'u_own1', operator_id: 'u_op1', name: 'M/B One', boat_type: 'Normal', passenger_capacity: 20, cargo_capacity: 200, max_load_kg: 1500, registration_status: 'Verified', boat_status: 'Active' },
      { id: 'boat_pending', owner_id: 'u_own1', operator_id: null, name: 'M/B Pending', boat_type: 'Normal', passenger_capacity: 20, cargo_capacity: 200, max_load_kg: 1500, registration_status: 'Pending', boat_status: 'Active' },
      { id: 'boat_2', owner_id: 'u_own2', operator_id: 'u_op2', name: 'M/B Two', boat_type: 'Normal', passenger_capacity: 20, cargo_capacity: 200, max_load_kg: 1500, registration_status: 'Verified', boat_status: 'Active' },
    ],
    boat_documents: [
      { id: 'doc_own2', boat_id: 'boat_2', doc_type: 'Permit', file_name: 'other.pdf', data_url: 'data:application/pdf;base64,AAA' },
      { id: 'doc_own1_verified', boat_id: 'boat_1', doc_type: 'Permit', file_name: 'locked.pdf', data_url: 'data:application/pdf;base64,AAA' },
    ],
    trips: [
      { id: 'trp_1', boat_id: 'boat_1', route_id: 'rte_1', departure_time: futureDep, eta: futureDep, trip_status: 'Scheduled', required_passengers: 5, approval_revision: 1, departing_announced: false },
      { id: 'trp_2', boat_id: 'boat_2', route_id: 'rte_1', departure_time: futureDep, eta: futureDep, trip_status: 'Scheduled', required_passengers: 5, approval_revision: 1, departing_announced: false },
    ],
    crew_members: [
      { id: 'cm_1', user_id: 'u_crew1', boat_id: 'boat_1', full_name: 'Crew One', role: 'Crew', status: 'Active' },
      { id: 'cm_inact', user_id: 'u_crew_inact', boat_id: 'boat_1', full_name: 'Inactive Crew', role: 'Crew', status: 'Inactive' },
      { id: 'cm_2', user_id: null, boat_id: 'boat_2', full_name: 'Crew Two', role: 'Crew', status: 'Active' },
    ],
    crew_applications: [
      { id: 'capp_1', boat_id: 'boat_1', full_name: 'Applicant One', stage: 'Requested', applicant_user_id: null, crew_member_id: null },
      { id: 'capp_2', boat_id: 'boat_2', full_name: 'Applicant Two', stage: 'Requested', applicant_user_id: null, crew_member_id: null },
    ],
    crew_attendance: [
      { id: 'att_2', crew_member_id: 'cm_2', date: '2026-12-29', status: 'Present' },
    ],
    bookings: [
      { id: 'bk_paid', trip_id: 'trp_1', passenger_id: 'psg_1', booking_type: 'Passenger', passenger_count: 1, cargo_weight_kg: 0, discount_type: 'Adult', status: 'Paid', amount_due: 50, created_at: now },
      { id: 'bk_cancelled', trip_id: 'trp_1', passenger_id: 'psg_1', booking_type: 'Passenger', passenger_count: 1, cargo_weight_kg: 0, discount_type: 'Adult', status: 'Cancelled', amount_due: 50, created_at: now },
    ],
    payments: [
      { id: 'pay_paid', booking_id: 'bk_paid', boat_id: 'boat_1', method: 'GCash', amount: 50, status: 'Paid', remittance_id: 'rem_1', sender_mobile: '09171234567', receipt_data_url: 'data:image/png;base64,iVBORw0KGgo=', created_at: now },
      { id: 'pay_pending', booking_id: 'bk_paid', boat_id: 'boat_1', method: 'GCash', amount: 50, status: 'Pending', remittance_id: null, sender_mobile: '09179999999', receipt_data_url: 'data:image/png;base64,iVBORw0KGgo=', created_at: now },
    ],
    remittances: [
      { id: 'rem_1', boat_id: 'boat_1', date: '2026-12-29', total_amount: 50, recorded_by: 'u_rec', remitted_at: now },
    ],
    etickets: [
      { id: 'etk_1', booking_id: 'bk_paid', ticket_no: 'ET-20261229-0001', passenger_name: 'Pax One', issued_at: now },
    ],
    manifests: [],
    inspections: [
      { id: 'insp_1', trip_id: 'trp_1', boat_id: 'boat_1', inspection_type: 'Pre-departure', overall: 'Failed', inspected_by: 'u_crew1', inspected_at: now },
    ],
    gps_logs: [
      { id: 'gps_1', boat_id: 'boat_1', lat: 14.40, lng: 121.20, recorded_at: now },
    ],
    alerts: [
      { id: 'alt_open', trip_id: 'trp_1', boat_id: 'boat_1', user_id: 'u_pax1', sent_by_user_id: 'u_pax1', sender_role: 'Passenger', message: 'Help!', status: 'Open', created_at: now },
    ],
    notifications: [
      { id: 'notif_admin', user_id: 'u_admin', type: 'System', message: 'Admin secret notice', is_read: false, created_at: now },
      { id: 'notif_own1', user_id: 'u_own1', type: 'Boat', message: 'Owner notice', is_read: false, created_at: now },
    ],
    audit_logs: [
      { id: 'aud_1', user_id: 'u_admin', user_role: 'administrator', action: 'SENSITIVE_ADMIN_EVENT', timestamp: now },
    ],
    weather_records: [],
    risk_scans: [],
    departure_approvals: [],
    password_reset_requests: [
      { id: 'pwr_1', user_id: 'u_pax1', username: 'pax1', status: 'Pending', requested_at: now },
    ],
    payment_gateway: [],
  };

  const serialized = {};
  for (const [k, v] of Object.entries(state)) serialized[k] = JSON.stringify(v);
  return serialized;
}

function extractSessionCookie(res) {
  const setCookie = res.headers.get('set-cookie') || '';
  const match = /bt_session=([^;]+)/.exec(setCookie);
  return match ? `bt_session=${match[1]}` : '';
}

async function loginRaw(username, password = 'TestPass123', extraHeaders = {}) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
    body: JSON.stringify({ identifier: username, password }),
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body, cookie: extractSessionCookie(res), setCookie: res.headers.get('set-cookie') || '' };
}

async function loginAs(username, password = 'TestPass123') {
  const { status, body, cookie, setCookie } = await loginRaw(username, password);
  expect(status).toBe(200);
  expect(body.session.token).toBeUndefined();
  expect(setCookie).toContain('HttpOnly');
  expect(cookie).toContain('bt_session=');
  return cookie;
}

async function getStateRaw(cookie) {
  const res = await fetch(`${BASE}/api/state`, {
    headers: { Cookie: cookie },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function getState(cookie) {
  const { status, body } = await getStateRaw(cookie);
  expect(status).toBe(200);
  const parsed = {};
  for (const [k, v] of Object.entries(body)) {
    try { parsed[k] = JSON.parse(v); } catch { parsed[k] = v; }
  }
  return parsed;
}

async function putState(cookie, key, valueObj, extraHeaders = {}) {
  const res = await fetch(`${BASE}/api/state`, {
    method: 'PUT',
    headers: {
      Cookie: cookie,
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
    body: JSON.stringify({ key, value: JSON.stringify(valueObj) }),
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

test.describe.serial('Server-Side RBAC, Data Scoping & Auth Hardening (Critical #1-#2 & High #3-#5)', () => {
  let backupRaw = null;
  let hadBackup = false;
  let serverProc = null;

  test.beforeAll(async () => {
    if (fs.existsSync(STATE_FILE)) {
      hadBackup = true;
      backupRaw = fs.readFileSync(STATE_FILE, 'utf8');
    } else {
      fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    }
    fs.writeFileSync(STATE_FILE, JSON.stringify(buildSeedState()), 'utf8');

    serverProc = spawn(process.execPath, [path.join(ROOT, 'server.mjs')], {
      env: { ...process.env, PORT: String(PORT), SUPABASE_URL: '', SUPABASE_SECRET_KEY: '', SUPABASE_SERVICE_ROLE_KEY: '' },
      stdio: 'ignore',
    });

    for (let i = 0; i < 40; i++) {
      try {
        const res = await fetch(`${BASE}/api/health`);
        if (res.ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 150));
    }
  });

  test.afterAll(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGKILL');
    }
    if (hadBackup) {
      fs.writeFileSync(STATE_FILE, backupRaw, 'utf8');
    } else if (fs.existsSync(STATE_FILE)) {
      fs.unlinkSync(STATE_FILE);
    }
  });

  test('Boat Owner cannot self-verify boats, alter other owners boats/docs/crew, or delete notifications', async () => {
    const token = await loginAs('own1');
    const st = await getState(token);

    // 1. Self-verifying own Pending boat -> 403
    const selfVerifyBoats = st.boats.map((b) => (b.id === 'boat_pending' ? { ...b, registration_status: 'Verified' } : b));
    expect((await putState(token, 'boats', selfVerifyBoats)).status).toBe(403);

    // 2. Crafting/editing another owner's boat ID directly via F12 -> 403
    const editOtherBoat = [...st.boats, { id: 'boat_2', owner_id: 'u_own2', name: 'Hijacked' }];
    expect((await putState(token, 'boats', editOtherBoat)).status).toBe(403);

    // 3. Deleting own boat -> 403
    expect((await putState(token, 'boats', st.boats.filter((b) => b.id !== 'boat_pending'))).status).toBe(403);

    // 4. Deleting own Verified boat doc or editing other owner's doc -> 403
    expect((await putState(token, 'boat_documents', st.boat_documents.filter((d) => d.id !== 'doc_own1_verified'))).status).toBe(403);
    expect((await putState(token, 'boat_documents', [...st.boat_documents, { id: 'doc_own2', boat_id: 'boat_2', file_name: 'tampered.pdf' }])).status).toBe(403);

    // 5. Managing crew on another owner's boat -> 403
    const hijackCrew = [...st.crew_members, { id: 'cm_2', boat_id: 'boat_2', status: 'Inactive' }];
    expect((await putState(token, 'crew_members', hijackCrew)).status).toBe(403);

    // 6. Deleting own notification or editing Admin's notification -> 403
    expect((await putState(token, 'notifications', [])).status).toBe(403);
    expect((await putState(token, 'notifications', [...st.notifications, { id: 'notif_admin', user_id: 'u_admin', is_read: true }])).status).toBe(403);

    // 7. Legitimate writes succeed while preserving other owners' records untouched
    const legitEdit = st.boats.map((b) => (b.id === 'boat_pending' ? { ...b, name: 'M/B Pending Renamed' } : b));
    expect((await putState(token, 'boats', legitEdit)).status).toBe(200);
    const markOwnRead = st.notifications.map((n) => (n.id === 'notif_own1' ? { ...n, is_read: true } : n));
    expect((await putState(token, 'notifications', markOwnRead)).status).toBe(200);
  });

  test('Crew cannot alter own status, change trip_status, spoof other boats, edit inspections, or resolve SOS', async () => {
    const token = await loginAs('crew1');
    const st = await getState(token);

    // 1. Modifying own crew status -> 403
    const changeStatus = st.crew_members.map((m) => (m.id === 'cm_1' ? { ...m, status: 'Inactive' } : m));
    expect((await putState(token, 'crew_members', changeStatus)).status).toBe(403);

    // 2. Changing trip_status or forging another boat's trip -> 403
    const forceDepart = st.trips.map((t) => (t.id === 'trp_1' ? { ...t, trip_status: 'Departed' } : t));
    expect((await putState(token, 'trips', forceDepart)).status).toBe(403);
    const otherBoatTrip = [...st.trips, { id: 'trp_2', boat_id: 'boat_2', departing_announced: true }];
    expect((await putState(token, 'trips', otherBoatTrip)).status).toBe(403);

    // 3. Editing existing Failed inspection to Passed -> 403
    const tamperInsp = st.inspections.map((i) => (i.id === 'insp_1' ? { ...i, overall: 'Passed' } : i));
    expect((await putState(token, 'inspections', tamperInsp)).status).toBe(403);

    // 4. Spoofing GPS for another boat or deleting GPS logs -> 403
    expect((await putState(token, 'gps_logs', [...st.gps_logs, { id: 'gps_spoof', boat_id: 'boat_2', lat: 14.4, lng: 121.2 }])).status).toBe(403);
    expect((await putState(token, 'gps_logs', [])).status).toBe(403);

    // 5. Acknowledging or deleting existing SOS alert -> 403
    const resolveSos = st.alerts.map((a) => (a.id === 'alt_open' ? { ...a, status: 'Acknowledged' } : a));
    expect((await putState(token, 'alerts', resolveSos)).status).toBe(403);

    // 6. Legitimate crew writes succeed: departing_announced on own boat trip + own GPS log
    const legitAnnounce = st.trips.map((t) => (t.id === 'trp_1' ? { ...t, departing_announced: true } : t));
    expect((await putState(token, 'trips', legitAnnounce)).status).toBe(200);
    const legitGps = [...st.gps_logs, { id: 'gps_ok', boat_id: 'boat_1', lat: 14.41, lng: 121.21, recorded_at: new Date().toISOString() }];
    expect((await putState(token, 'gps_logs', legitGps)).status).toBe(200);
  });

  test('Boat Operator cannot finalize crew applications or touch another operators crew/attendance', async () => {
    const token = await loginAs('op1');
    const st = await getState(token);

    // 1. Self-accepting crew application -> 403
    const selfAccept = st.crew_applications.map((a) => (a.id === 'capp_1' ? { ...a, stage: 'Accepted' } : a));
    expect((await putState(token, 'crew_applications', selfAccept)).status).toBe(403);

    // 2. Advancing another operator's crew application -> 403
    const otherApp = [...st.crew_applications, { id: 'capp_2', boat_id: 'boat_2', stage: 'Form Pending' }];
    expect((await putState(token, 'crew_applications', otherApp)).status).toBe(403);

    // 3. Forging attendance for another operator's crew -> 403
    expect((await putState(token, 'crew_attendance', [...st.crew_attendance, { id: 'att_2', crew_member_id: 'cm_2', status: 'Absent' }])).status).toBe(403);

    // 4. Legitimate forward progression + own boat attendance succeed (and preserve att_2)
    const legitStage = st.crew_applications.map((a) => (a.id === 'capp_1' ? { ...a, stage: 'Form Pending' } : a));
    expect((await putState(token, 'crew_applications', legitStage)).status).toBe(200);
    const legitAtt = [...st.crew_attendance, { id: 'att_1', crew_member_id: 'cm_1', date: '2026-12-29', status: 'Present' }];
    expect((await putState(token, 'crew_attendance', legitAtt)).status).toBe(200);

    // Confirm admin still sees att_2 untouched
    const adminTok = await loginAs('admin');
    const adminSt = await getState(adminTok);
    expect(adminSt.crew_attendance.some((a) => a.id === 'att_2')).toBe(true);
    expect(adminSt.crew_attendance.some((a) => a.id === 'att_1')).toBe(true);
  });

  test('Port Manager cannot verify boats, touch boat_documents, fabricate SOS, or forge inspections', async () => {
    const token = await loginAs('mgr');
    const st = await getState(token);

    expect((await putState(token, 'boats', st.boats.map((b) => (b.id === 'boat_pending' ? { ...b, registration_status: 'Verified' } : b)))).status).toBe(403);
    expect((await putState(token, 'boat_documents', [])).status).toBe(403);
    expect((await putState(token, 'alerts', [...st.alerts, { id: 'alt_fake', status: 'Open', message: 'fake' }])).status).toBe(403);
    expect((await putState(token, 'inspections', [...st.inspections, { id: 'insp_fake', trip_id: 'trp_1', overall: 'Passed' }])).status).toBe(403);

    // Legitimate boat suspension + SOS acknowledge succeed
    expect((await putState(token, 'boats', st.boats.map((b) => (b.id === 'boat_1' ? { ...b, boat_status: 'Suspended' } : b)))).status).toBe(200);
    expect((await putState(token, 'alerts', st.alerts.map((a) => (a.id === 'alt_open' ? { ...a, status: 'Acknowledged' } : a)))).status).toBe(200);
  });

  test('Receptionist cannot delete/tamper Paid payments, finalized remittances, e-tickets, or cancelled bookings', async () => {
    const token = await loginAs('rec');
    const st = await getState(token);

    expect((await putState(token, 'payments', st.payments.filter((p) => p.id !== 'pay_paid'))).status).toBe(403);
    expect((await putState(token, 'payments', st.payments.map((p) => (p.id === 'pay_paid' ? { ...p, amount: 0 } : p)))).status).toBe(403);
    expect((await putState(token, 'remittances', [])).status).toBe(403);
    expect((await putState(token, 'remittances', st.remittances.map((r) => (r.id === 'rem_1' ? { ...r, total_amount: 0 } : r)))).status).toBe(403);
    expect((await putState(token, 'etickets', [])).status).toBe(403);
    expect((await putState(token, 'bookings', st.bookings.map((b) => (b.id === 'bk_cancelled' ? { ...b, status: 'Approved' } : b)))).status).toBe(403);

    // Legitimate verification of Pending payment -> 200
    expect((await putState(token, 'payments', st.payments.map((p) => (p.id === 'pay_pending' ? { ...p, status: 'Paid' } : p)))).status).toBe(200);
  });

  test('Passenger Critical #2: payment_gateway blocked, server computes amount_due, no post-approval edits, no unlinked Refunded, no SOS self-resolve', async () => {
    const token = await loginAs('pax1');
    const st = await getState(token);

    expect((await putState(token, 'payment_gateway', [{ hijacked: true }])).status).toBe(403);

    const createRes = await putState(token, 'bookings', [...st.bookings, {
      id: 'bk_new_tamper',
      trip_id: 'trp_1',
      passenger_id: 'psg_1',
      booking_type: 'Passenger',
      passenger_count: 2,
      cargo_weight_kg: 0,
      discount_type: 'Adult',
      status: 'Reviewing',
      amount_due: 0,
    }]);
    expect(createRes.status).toBe(200);
    const savedBookings = JSON.parse(createRes.body.synced_value);
    expect(savedBookings.find((b) => b.id === 'bk_new_tamper').amount_due).toBe(100);

    expect((await putState(token, 'bookings', savedBookings.map((b) => (b.id === 'bk_paid' ? { ...b, passenger_count: 10 } : b)))).status).toBe(403);
    const unlinkedRefund = st.payments.map((p) => (p.id === 'pay_paid' ? { ...p, status: 'Refunded' } : p));
    expect((await putState(token, 'payments', unlinkedRefund)).status).toBe(403);
    expect((await putState(token, 'alerts', st.alerts.map((a) => (a.id === 'alt_open' ? { ...a, status: 'Resolved' } : a)))).status).toBe(403);
    expect((await putState(token, 'passengers', st.passengers.map((p) => (p.id === 'psg_1' ? { ...p, weight_kg: 0 } : p)))).status).toBe(400);

    // Legitimate cancel then refund succeeds
    expect((await putState(token, 'bookings', savedBookings.map((b) => (b.id === 'bk_paid' ? { ...b, status: 'Cancelled' } : b)))).status).toBe(200);
    expect((await putState(token, 'payments', unlinkedRefund)).status).toBe(200);
  });

  test('High #3: Server enforces must_change_password and Inactive crew revocation', async () => {
    // 1. Inactive crew is blocked on login with 403
    const inactiveLogin = await loginRaw('crewinact');
    expect(inactiveLogin.status).toBe(403);

    // 2. Active crew deactivated mid-session by operator immediately loses server session (401)
    const crewTok = await loginAs('crew1');
    expect((await getStateRaw(crewTok)).status).toBe(200);
    const opTok = await loginAs('op1');
    const opSt = await getState(opTok);
    expect((await putState(opTok, 'crew_members', opSt.crew_members.map((m) => (m.id === 'cm_1' ? { ...m, status: 'Inactive' } : m)))).status).toBe(200);
    expect((await getStateRaw(crewTok)).status).toBe(401);
    // Reactivate cm_1 for clean state
    expect((await putState(opTok, 'crew_members', opSt.crew_members.map((m) => (m.id === 'cm_1' ? { ...m, status: 'Active' } : m)))).status).toBe(200);

    // 3. must_change_password user gets ONLY own user row on GET /api/state and 403 on PUT /api/state & /api/qr/verify
    const tempTok = await loginAs('tempuser');
    const tempState = await getState(tempTok);
    expect(Object.keys(tempState)).toEqual(['users']);
    expect(tempState.users).toHaveLength(1);
    expect(tempState.users[0].id).toBe('u_temp');
    expect((await putState(tempTok, 'bookings', [])).status).toBe(403);
    const qrRes = await fetch(`${BASE}/api/qr/verify`, {
      method: 'POST',
      headers: { Cookie: tempTok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload: '{}' }),
    });
    expect(qrRes.status).toBe(403);

    // Changing password lifts the lock
    const chRes = await fetch(`${BASE}/api/auth/change-password`, {
      method: 'POST',
      headers: { Cookie: tempTok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'TestPass123', newPassword: 'NewPass456' }),
    });
    expect(chRes.status).toBe(200);
    const unlockedState = await getState(tempTok);
    expect(Array.isArray(unlockedState.bookings)).toBe(true);
  });

  test('High #4: GET /api/state enforces least-privilege scoping across all non-admin roles', async () => {
    // Boat Owner: no other owners' boats/docs/crew, no passengers/payments/audit_logs/admin notifications
    const ownSt = await getState(await loginAs('own1'));
    expect(ownSt.boats.every((b) => b.owner_id === 'u_own1')).toBe(true);
    expect(ownSt.boat_documents.every((d) => d.boat_id === 'boat_1' || d.boat_id === 'boat_pending')).toBe(true);
    expect(ownSt.crew_members.every((m) => m.boat_id === 'boat_1')).toBe(true);
    expect(ownSt.passengers).toEqual([]);
    expect(ownSt.payments).toEqual([]);
    expect(ownSt.audit_logs).toEqual([]);
    expect(ownSt.notifications.some((n) => n.id === 'notif_admin')).toBe(false);
    expect(ownSt.users.some((u) => u.id === 'u_pax1' || u.id === 'u_admin')).toBe(false);

    // Boat Operator: only operated boats/apps/attendance, no docs/payments/passengers/audit_logs
    const opSt = await getState(await loginAs('op1'));
    expect(opSt.boats.every((b) => b.operator_id === 'u_op1')).toBe(true);
    expect(opSt.crew_applications.every((a) => a.boat_id === 'boat_1')).toBe(true);
    expect(opSt.crew_attendance.some((a) => a.id === 'att_2')).toBe(false);
    expect(opSt.boat_documents).toEqual([]);
    expect(opSt.payments).toEqual([]);
    expect(opSt.audit_logs).toEqual([]);

    // Crew: only assigned boat/trips, no QR signatures, no GCash receipts/mobiles, no audit_logs/remittances
    const crewSt = await getState(await loginAs('crew1'));
    expect(crewSt.boats.map((b) => b.id)).toEqual(['boat_1']);
    expect(crewSt.trips.every((t) => t.boat_id === 'boat_1')).toBe(true);
    expect(crewSt.audit_logs).toEqual([]);
    expect(crewSt.remittances).toEqual([]);
    expect(crewSt.boat_documents).toEqual([]);
    for (const p of crewSt.passengers) expect(p.qr_code).toBeUndefined();
    for (const pay of crewSt.payments) {
      expect(pay.receipt_data_url).toBeUndefined();
      expect(pay.sender_mobile).toBeUndefined();
    }

    // Port Manager: no audit_logs, boat_documents, password_reset_requests, passenger QR, or payment receipts
    const mgrSt = await getState(await loginAs('mgr'));
    expect(mgrSt.audit_logs).toEqual([]);
    expect(mgrSt.boat_documents).toEqual([]);
    expect(mgrSt.password_reset_requests).toEqual([]);
    for (const p of mgrSt.passengers) expect(p.qr_code).toBeUndefined();
    for (const pay of mgrSt.payments) {
      expect(pay.receipt_data_url).toBeUndefined();
      expect(pay.sender_mobile).toBeUndefined();
    }

    // Receptionist: no audit_logs, boat_documents, password_reset_requests, or admin notifications
    const recSt = await getState(await loginAs('rec'));
    expect(recSt.audit_logs).toEqual([]);
    expect(recSt.boat_documents).toEqual([]);
    expect(recSt.password_reset_requests).toEqual([]);
    expect(recSt.notifications.some((n) => n.id === 'notif_admin')).toBe(false);
  });

  test('High #5: Password reset revokes all sessions; self password change revokes other sessions', async () => {
    // 1. Two devices log in as pax1; device A changes password -> device A stays valid, device B is revoked (401)
    const tokA = await loginAs('pax1');
    const tokB = await loginAs('pax1');
    expect((await getStateRaw(tokB)).status).toBe(200);

    const chRes = await fetch(`${BASE}/api/auth/change-password`, {
      method: 'POST',
      headers: { Cookie: tokA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'TestPass123', newPassword: 'ChangedPass99' }),
    });
    expect(chRes.status).toBe(200);
    expect((await getStateRaw(tokA)).status).toBe(200);
    expect((await getStateRaw(tokB)).status).toBe(401);

    // 2. Admin resets pax1's password -> tokA is IMMEDIATELY revoked (401)
    const adminTok = await loginAs('admin');
    const resetRes = await fetch(`${BASE}/api/auth/admin-reset-password`, {
      method: 'POST',
      headers: { Cookie: adminTok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: 'u_pax1' }),
    });
    expect(resetRes.status).toBe(200);
    expect((await getStateRaw(tokA)).status).toBe(401);
  });

  test('Medium #6 & #7: Pure HttpOnly cookie auth, CSP headers, same-origin check, and IP rate limits', async () => {
    // 1. CSP header present on HTML and API responses (no unsafe-eval, frame-ancestors none)
    const htmlRes = await fetch(`${BASE}/login.html`);
    const csp = htmlRes.headers.get('content-security-policy') || '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-eval');

    // 2. Pure HttpOnly cookie: Bearer token header alone is NOT accepted
    const adminCookie = await loginAs('admin');
    const rawTok = adminCookie.replace(/^bt_session=/, '');
    const bearerRes = await fetch(`${BASE}/api/state`, {
      headers: { Authorization: `Bearer ${rawTok}` },
    });
    expect(bearerRes.status).toBe(401);

    // 3. Cross-origin mutations are blocked with 403; same-origin succeeds
    const evilOriginRes = await putState(adminCookie, 'payment_gateway', [], { Origin: 'https://evil.example' });
    expect(evilOriginRes.status).toBe(403);
    const nullOriginRes = await putState(adminCookie, 'payment_gateway', [], { Origin: 'null' });
    expect(nullOriginRes.status).toBe(403);
    const sameOriginRes = await putState(adminCookie, 'payment_gateway', [], { Origin: BASE });
    expect(sameOriginRes.status).toBe(200);

    // 4. Per-IP registration rate limit blocks the 11th signup from the same IP with 429
    const regIp = '203.0.113.42';
    for (let i = 0; i < 10; i++) {
      const r = await fetch(`${BASE}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': regIp },
        body: JSON.stringify({
          full_name: `Spam User ${i}`,
          email: `spam${i}@sec.test`,
          username: `spamuser${i}`,
          password: 'Password123',
        }),
      });
      expect(r.status).toBe(201);
    }
    const blockedReg = await fetch(`${BASE}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': regIp },
      body: JSON.stringify({
        full_name: 'Spam User 11',
        email: 'spam11@sec.test',
        username: 'spamuser11',
        password: 'Password123',
      }),
    });
    expect(blockedReg.status).toBe(429);
    expect(blockedReg.headers.get('retry-after')).toBeTruthy();

    // 5. Per-IP login spraying rate limit blocks after 30 failed attempts across distinct accounts
    const sprayIp = '203.0.113.99';
    for (let i = 0; i < 30; i++) {
      const r = await loginRaw(`nonexistent_${i}`, 'WrongPass1', { 'X-Forwarded-For': sprayIp });
      expect(r.status).toBe(401);
    }
    const blockedSpray = await loginRaw('nonexistent_31', 'WrongPass1', { 'X-Forwarded-For': sprayIp });
    expect(blockedSpray.status).toBe(429);
  });
});
