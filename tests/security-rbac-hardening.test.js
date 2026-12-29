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
    { id: 'u_pax1', full_name: 'Pax One', email: 'pax1@sec.test', username: 'pax1', role: 'passenger', status: 'Active', ...pw },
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
      { id: 'cm_1', user_id: 'u_crew1', boat_id: 'boat_1', full_name: 'Crew One', role: 'Crew', status: 'Inactive' },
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
      { id: 'pay_paid', booking_id: 'bk_paid', boat_id: 'boat_1', method: 'GCash', amount: 50, status: 'Paid', remittance_id: 'rem_1', created_at: now },
      { id: 'pay_pending', booking_id: 'bk_paid', boat_id: 'boat_1', method: 'GCash', amount: 50, status: 'Pending', remittance_id: null, created_at: now },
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
      { id: 'notif_admin', user_id: 'u_admin', type: 'System', message: 'Admin notice', is_read: false, created_at: now },
      { id: 'notif_own1', user_id: 'u_own1', type: 'Boat', message: 'Owner notice', is_read: false, created_at: now },
    ],
    audit_logs: [],
    weather_records: [],
    risk_scans: [],
    departure_approvals: [],
    password_reset_requests: [],
    payment_gateway: [],
  };

  const serialized = {};
  for (const [k, v] of Object.entries(state)) serialized[k] = JSON.stringify(v);
  return serialized;
}

async function loginAs(username) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: username, password: 'TestPass123' }),
  });
  expect(res.status).toBe(200);
  const body = await res.json();
  return body.session.token;
}

async function getState(token) {
  const res = await fetch(`${BASE}/api/state`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(res.status).toBe(200);
  const raw = await res.json();
  const parsed = {};
  for (const [k, v] of Object.entries(raw)) {
    try { parsed[k] = JSON.parse(v); } catch { parsed[k] = v; }
  }
  return parsed;
}

async function putState(token, key, valueObj) {
  const res = await fetch(`${BASE}/api/state`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ key, value: JSON.stringify(valueObj) }),
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

test.describe.serial('Server-Side RBAC & F12 Bypass Hardening (Critical #1 & #2)', () => {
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

    // 2. Editing another owner's boat -> 403
    const editOtherBoat = st.boats.map((b) => (b.id === 'boat_2' ? { ...b, name: 'Hijacked' } : b));
    expect((await putState(token, 'boats', editOtherBoat)).status).toBe(403);

    // 3. Deleting any boat -> 403
    expect((await putState(token, 'boats', st.boats.filter((b) => b.id !== 'boat_pending'))).status).toBe(403);

    // 4. Deleting another owner's document or Verified boat doc -> 403
    expect((await putState(token, 'boat_documents', st.boat_documents.filter((d) => d.id !== 'doc_own2'))).status).toBe(403);
    expect((await putState(token, 'boat_documents', st.boat_documents.filter((d) => d.id !== 'doc_own1_verified'))).status).toBe(403);

    // 5. Managing crew on another owner's boat -> 403
    const hijackCrew = st.crew_members.map((m) => (m.id === 'cm_2' ? { ...m, status: 'Inactive' } : m));
    expect((await putState(token, 'crew_members', hijackCrew)).status).toBe(403);

    // 6. Deleting Admin's notification -> 403
    expect((await putState(token, 'notifications', st.notifications.filter((n) => n.id !== 'notif_admin'))).status).toBe(403);

    // 7. Legitimate writes still succeed: edit own Pending boat + mark own notification read
    const legitEdit = st.boats.map((b) => (b.id === 'boat_pending' ? { ...b, name: 'M/B Pending Renamed' } : b));
    expect((await putState(token, 'boats', legitEdit)).status).toBe(200);
    const markOwnRead = st.notifications.map((n) => (n.id === 'notif_own1' ? { ...n, is_read: true } : n));
    expect((await putState(token, 'notifications', markOwnRead)).status).toBe(200);
  });

  test('Crew cannot self-reactivate, alter trip_status, spoof other boats, edit inspections, or resolve SOS', async () => {
    const token = await loginAs('crew1');
    const st = await getState(token);

    // 1. Self-reactivating Inactive crew record -> 403
    const reactivateSelf = st.crew_members.map((m) => (m.id === 'cm_1' ? { ...m, status: 'Active' } : m));
    expect((await putState(token, 'crew_members', reactivateSelf)).status).toBe(403);

    // 2. Changing trip_status or another boat's trip -> 403
    const forceDepart = st.trips.map((t) => (t.id === 'trp_1' ? { ...t, trip_status: 'Departed' } : t));
    expect((await putState(token, 'trips', forceDepart)).status).toBe(403);
    const otherBoatTrip = st.trips.map((t) => (t.id === 'trp_2' ? { ...t, departing_announced: true } : t));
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
    const otherApp = st.crew_applications.map((a) => (a.id === 'capp_2' ? { ...a, stage: 'Form Pending' } : a));
    expect((await putState(token, 'crew_applications', otherApp)).status).toBe(403);

    // 3. Deleting another operator's attendance -> 403
    expect((await putState(token, 'crew_attendance', [])).status).toBe(403);

    // 4. Legitimate forward progression + own boat attendance succeed
    const legitStage = st.crew_applications.map((a) => (a.id === 'capp_1' ? { ...a, stage: 'Form Pending' } : a));
    expect((await putState(token, 'crew_applications', legitStage)).status).toBe(200);
    const legitAtt = [...st.crew_attendance, { id: 'att_1', crew_member_id: 'cm_1', date: '2026-12-29', status: 'Present' }];
    expect((await putState(token, 'crew_attendance', legitAtt)).status).toBe(200);
  });

  test('Port Manager cannot verify boats, touch boat_documents, fabricate SOS, or forge inspections', async () => {
    const token = await loginAs('mgr');
    const st = await getState(token);

    // 1. Verifying a boat (Admin-only) -> 403
    const verifyBoat = st.boats.map((b) => (b.id === 'boat_pending' ? { ...b, registration_status: 'Verified' } : b));
    expect((await putState(token, 'boats', verifyBoat)).status).toBe(403);

    // 2. Writing boat_documents -> 403
    expect((await putState(token, 'boat_documents', [])).status).toBe(403);

    // 3. Creating fake SOS alert -> 403
    expect((await putState(token, 'alerts', [...st.alerts, { id: 'alt_fake', status: 'Open', message: 'fake' }])).status).toBe(403);

    // 4. Forging inspection -> 403
    expect((await putState(token, 'inspections', [...st.inspections, { id: 'insp_fake', trip_id: 'trp_1', overall: 'Passed' }])).status).toBe(403);

    // 5. Legitimate boat suspension + SOS acknowledge succeed
    const suspendBoat = st.boats.map((b) => (b.id === 'boat_1' ? { ...b, boat_status: 'Suspended' } : b));
    expect((await putState(token, 'boats', suspendBoat)).status).toBe(200);
    const ackAlert = st.alerts.map((a) => (a.id === 'alt_open' ? { ...a, status: 'Acknowledged' } : a));
    expect((await putState(token, 'alerts', ackAlert)).status).toBe(200);
  });

  test('Receptionist cannot delete/tamper Paid payments, finalized remittances, e-tickets, or cancelled bookings', async () => {
    const token = await loginAs('rec');
    const st = await getState(token);

    // 1. Deleting Paid payment -> 403
    expect((await putState(token, 'payments', st.payments.filter((p) => p.id !== 'pay_paid'))).status).toBe(403);

    // 2. Altering amount of Paid payment -> 403
    const tamperPay = st.payments.map((p) => (p.id === 'pay_paid' ? { ...p, amount: 0 } : p));
    expect((await putState(token, 'payments', tamperPay)).status).toBe(403);

    // 3. Deleting or tampering finalized remittance -> 403
    expect((await putState(token, 'remittances', [])).status).toBe(403);
    const tamperRem = st.remittances.map((r) => (r.id === 'rem_1' ? { ...r, total_amount: 0 } : r));
    expect((await putState(token, 'remittances', tamperRem)).status).toBe(403);

    // 4. Deleting or tampering issued e-ticket -> 403
    expect((await putState(token, 'etickets', [])).status).toBe(403);

    // 5. Reactivating a Cancelled booking -> 403
    const reactivateBk = st.bookings.map((b) => (b.id === 'bk_cancelled' ? { ...b, status: 'Approved' } : b));
    expect((await putState(token, 'bookings', reactivateBk)).status).toBe(403);

    // 6. Legitimate verification of Pending payment -> 200
    const verifyPay = st.payments.map((p) => (p.id === 'pay_pending' ? { ...p, status: 'Paid' } : p));
    expect((await putState(token, 'payments', verifyPay)).status).toBe(200);
  });

  test('Passenger Critical #2: payment_gateway blocked, server computes amount_due, no post-approval edits, no unlinked Refunded, no SOS self-resolve', async () => {
    const token = await loginAs('pax1');
    const st = await getState(token);

    // 1. Writing payment_gateway -> 403
    expect((await putState(token, 'payment_gateway', [{ hijacked: true }])).status).toBe(403);

    // 2. Creating booking with tampered amount_due: 0 -> server overrides to authoritative route fare (50)
    const tamperedNewBk = {
      id: 'bk_new_tamper',
      trip_id: 'trp_1',
      passenger_id: 'psg_1',
      booking_type: 'Passenger',
      passenger_count: 2,
      cargo_weight_kg: 0,
      discount_type: 'Adult',
      status: 'Reviewing',
      amount_due: 0,
    };
    const createRes = await putState(token, 'bookings', [...st.bookings, tamperedNewBk]);
    expect(createRes.status).toBe(200);
    const savedBookings = JSON.parse(createRes.body.synced_value);
    const created = savedBookings.find((b) => b.id === 'bk_new_tamper');
    expect(created.amount_due).toBe(100); // 2 pax * 50 fare

    // 3. Mutating passenger_count on already-Paid booking -> 403
    const mutatePaid = savedBookings.map((b) => (b.id === 'bk_paid' ? { ...b, passenger_count: 10 } : b));
    expect((await putState(token, 'bookings', mutatePaid)).status).toBe(403);

    // 4. Flipping Paid payment to Refunded while booking is still Paid -> 403
    const unlinkedRefund = st.payments.map((p) => (p.id === 'pay_paid' ? { ...p, status: 'Refunded' } : p));
    expect((await putState(token, 'payments', unlinkedRefund)).status).toBe(403);

    // 5. Self-resolving own SOS alert -> 403
    const resolveOwnSos = st.alerts.map((a) => (a.id === 'alt_open' ? { ...a, status: 'Resolved' } : a));
    expect((await putState(token, 'alerts', resolveOwnSos)).status).toBe(403);

    // 6. Invalid passenger weight_kg -> 400
    const badWeight = st.passengers.map((p) => (p.id === 'psg_1' ? { ...p, weight_kg: 0 } : p));
    expect((await putState(token, 'passengers', badWeight)).status).toBe(400);

    // 7. Legitimate cancel of bk_paid then Refunded payment succeeds
    const cancelBk = savedBookings.map((b) => (b.id === 'bk_paid' ? { ...b, status: 'Cancelled' } : b));
    expect((await putState(token, 'bookings', cancelBk)).status).toBe(200);
    expect((await putState(token, 'payments', unlinkedRefund)).status).toBe(200);
  });
});
