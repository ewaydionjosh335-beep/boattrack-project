const { test, expect } = require('@playwright/test');

const BASE = 'http://127.0.0.1:5500';
const FAR_FUTURE = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
const NOW_ISO = new Date().toISOString();

const USERS = [
  { id: 'usr_admin', full_name: 'Administrator', email: 'admin@boat.test', username: 'admin', role: 'administrator', status: 'Active' },
  { id: 'usr_mgr', full_name: 'Elena Reyes', email: 'manager@boat.test', username: 'manager', role: 'port_manager', status: 'Active' },
  { id: 'usr_crew', full_name: 'Marco Santos', email: 'crew@boat.test', username: 'crew', role: 'crew', status: 'Active' },
  { id: 'usr_pax', full_name: 'Juan Dela Cruz', email: 'pax@boat.test', username: 'pax', role: 'passenger', status: 'Active' },
];

function makeSession(userId) {
  const u = USERS.find((x) => x.id === userId);
  return { user_id: userId, role: u.role, full_name: u.full_name, token: 'mock_tok', expires_at: FAR_FUTURE };
}

function makeState(overrides = {}) {
  return {
    users: USERS,
    session: makeSession('usr_admin'),
    passengers: [{ id: 'psg_1', user_id: 'usr_pax', full_name: 'Juan Dela Cruz', weight_kg: 65 }],
    boats: [
      { id: 'b1', name: 'M/B Laguna Star', boat_type: 'Normal', passenger_capacity: 30, cargo_capacity: 500, max_load_kg: 2500, registration_status: 'Verified', boat_status: 'Active' },
    ],
    boat_documents: [],
    terminals: [
      { id: 'term_1', name: 'Binangonan Port', location: 'Binangonan, Rizal', coast_guard_personnel: 'PO1 Cruz', lat: 14.4619, lng: 121.1914 },
      { id: 'term_2', name: 'Talim Bubukal', location: 'Talim Island', coast_guard_personnel: 'PO2 Reyes', lat: 14.3633, lng: 121.2198 },
    ],
    routes: [
      { id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 50 },
    ],
    trips: [
      { id: 'trp_1', boat_id: 'b1', route_id: 'rte_1', departure_time: NOW_ISO, eta: NOW_ISO, trip_status: 'Departed', required_passengers: 15 },
    ],
    manifests: [],
    payments: [],
    bookings: [],
    etickets: [],
    gps_logs: [
      { id: 'gps_1', boat_id: 'b1', lat: 14.4182, lng: 121.2045, recorded_at: NOW_ISO },
    ],
    alerts: [],
    settings: { discount_rate_senior: 20, discount_rate_pwd: 20, discount_rate_student: 20, cargo_rate_per_kg: 2 },
    crew_applications: [],
    crew_members: [{ id: 'cm_1', user_id: 'usr_crew', boat_id: 'b1', full_name: 'Marco Santos', role: 'Crew', status: 'Active' }],
    crew_attendance: [],
    remittances: [],
    notifications: [],
    inspections: [],
    weather_records: [],
    risk_scans: [],
    departure_approvals: [],
    audit_logs: [],
    seeded: true,
    ...overrides,
  };
}

async function seedAndGoto(page, urlPath, state) {
  await page.route('**/api/state', (route) => route.abort());
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await page.addInitScript((s) => {
    if (!sessionStorage.getItem('__seeded_test')) {
      localStorage.clear();
      for (const [k, v] of Object.entries(s)) {
        localStorage.setItem(k, JSON.stringify(v));
      }
      sessionStorage.setItem('__seeded_test', '1');
    }
  }, state);
  await page.goto(`${BASE}${urlPath}`, { waitUntil: 'domcontentloaded' });
}

test('Admin Audit Logs renders, filters, and inspects recorded events', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  const state = makeState({
    session: makeSession('usr_admin'),
    audit_logs: [
      {
        id: 'audit_1',
        user_id: 'usr_mgr',
        user_role: 'port_manager',
        user_name: 'Elena Reyes',
        action: 'ACKNOWLEDGE',
        target_type: 'alert',
        target_id: 'alt_99',
        details: { oldStatus: 'Open', newStatus: 'Acknowledged', boat_id: 'b1' },
        timestamp: NOW_ISO,
      },
      {
        id: 'audit_2',
        user_id: 'usr_admin',
        user_role: 'administrator',
        user_name: 'Administrator',
        action: 'LOGIN',
        target_type: 'user',
        target_id: 'usr_admin',
        details: { identifier: 'admin' },
        timestamp: NOW_ISO,
      },
    ],
  });

  await seedAndGoto(page, '/admin/audit-logs.html', state);

  await expect(page.locator('#statToday')).toHaveText('2');
  await expect(page.locator('#statSafety')).toHaveText('1');
  await expect(page.locator('#statAuth')).toHaveText('1');
  await expect(page.locator('#auditTableBody tr')).toHaveCount(2);

  // Filter by role
  await page.selectOption('#roleFilter', 'port_manager');
  await expect(page.locator('#auditTableBody tr')).toHaveCount(1);
  await expect(page.locator('#auditTableBody')).toContainText('Elena Reyes');
  await expect(page.locator('#auditTableBody')).toContainText('M/B Laguna Star');

  // Inspect details modal
  await page.locator('#auditTableBody button[data-action="inspect"]').first().click();
  await expect(page.locator('#auditDetailModal')).toBeVisible();
  await expect(page.locator('#auditDetailBody')).toContainText('alt_99');
  await page.locator('#closeDetailModalBtn').click();

  expect(errors).toEqual([]);
});

test('Port Manager Dashboard shows global SOS banner when open alert exists and hides when clear', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  const openAlert = {
    id: 'alt_open_1',
    trip_id: 'trp_1',
    boat_id: 'b1',
    sent_by_user_id: 'usr_crew',
    sender_role: 'Crew',
    message: 'Engine stalled near Talim Channel',
    status: 'Open',
    created_at: NOW_ISO,
  };

  await seedAndGoto(page, '/manager/dashboard.html', makeState({
    session: makeSession('usr_mgr'),
    alerts: [openAlert],
  }));

  await expect(page.locator('#globalSosBanner')).toBeVisible();
  await expect(page.locator('#globalSosText')).toContainText('M/B Laguna Star');
  await expect(page.locator('#globalSosText')).toContainText('Engine stalled near Talim Channel');
  await expect(page.locator('#sosBadge')).toHaveText('1');
  await expect(page.locator('#statSos')).toHaveText('1');

  // Mute alarm button toggles cleanly
  await page.locator('#globalSosMuteBtn').click();
  await expect(page.locator('#globalSosMuteBtn')).toHaveText('Unmute Alarm');

  expect(errors).toEqual([]);
});

test('Port Manager SOS Alerts page supports Locate, Sound toggle, and Acknowledge with audit logging', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  const openAlert = {
    id: 'alt_mgr_1',
    trip_id: 'trp_1',
    boat_id: 'b1',
    sent_by_user_id: 'usr_crew',
    sender_role: 'Crew',
    message: 'Taking water near Talim',
    status: 'Open',
    created_at: NOW_ISO,
  };

  await seedAndGoto(page, '/manager/sos-alerts.html', makeState({
    session: makeSession('usr_mgr'),
    alerts: [openAlert],
  }));

  // Global banner must NOT duplicate the dedicated SOS alarm bar on sos-alerts.html
  await expect(page.locator('#globalSosBanner')).toHaveCount(0);
  await expect(page.locator('#sosAlarmBar')).toBeVisible();
  await expect(page.locator('#sosMap')).toBeVisible();
  await expect(page.locator('#alertsTableBody')).toContainText('Taking water near Talim');

  // Sound toggle & Locate button work without error
  await page.locator('#soundToggleBtn').click();
  await expect(page.locator('#soundToggleBtn')).toHaveText('Sound: OFF');
  await page.locator('#soundToggleBtn').click();
  await expect(page.locator('#soundToggleBtn')).toHaveText('Sound: ON');
  await page.locator('button[data-action="locate"]').first().click();
  await expect(page.locator('#sosMap .leaflet-popup-content')).toContainText('M/B Laguna Star');

  // Acknowledge SOS alert as Port Manager
  await page.locator('button[data-action="acknowledge"]').first().click();
  await page.locator('.modal-backdrop button.btn-primary, .modal-backdrop button.btn-danger').last().click();

  await expect(page.locator('#sosAlarmBar')).toBeHidden();
  await expect(page.locator('#alertsTableBody')).toContainText('Acknowledged');
  await expect(page.locator('#alertsTableBody')).toContainText('Elena Reyes');

  const stored = await page.evaluate(() => ({
    alerts: JSON.parse(localStorage.getItem('alerts') || '[]'),
    audit_logs: JSON.parse(localStorage.getItem('audit_logs') || '[]'),
  }));
  expect(stored.alerts[0].status).toBe('Acknowledged');
  expect(stored.alerts[0].acknowledged_by).toBe('usr_mgr');
  expect(stored.audit_logs.some((l) => l.action === 'ACKNOWLEDGE' && l.target_id === 'alt_mgr_1' && l.user_role === 'port_manager')).toBe(true);

  expect(errors).toEqual([]);
});

test('Audit Logs and SOS Alerts have no horizontal overflow on mobile (375px)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const state = makeState({
    session: makeSession('usr_admin'),
    alerts: [{ id: 'alt_m', trip_id: 'trp_1', boat_id: 'b1', sent_by_user_id: 'usr_crew', sender_role: 'Crew', message: 'SOS test', status: 'Open', created_at: NOW_ISO }],
  });

  await seedAndGoto(page, '/admin/audit-logs.html', state);
  let overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  expect(overflow).toBe(false);

  await page.goto(`${BASE}/admin/sos-alerts.html`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#sosAlarmBar')).toBeVisible();
  overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  expect(overflow).toBe(false);
});
