const { test, expect } = require('@playwright/test');

const BASE = 'http://127.0.0.1:5500';
const FAR_FUTURE = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
const NOW_ISO = new Date().toISOString();

const USERS = [
  { id: 'usr_admin', full_name: 'Administrator', role: 'administrator', status: 'Active' },
  { id: 'usr_mgr', full_name: 'Elena Reyes', role: 'port_manager', status: 'Active' },
  { id: 'usr_pax', full_name: 'Juan Dela Cruz', role: 'passenger', status: 'Active' },
];

function makeSession(userId) {
  const u = USERS.find((x) => x.id === userId);
  return { user_id: userId, role: u.role, full_name: u.full_name, token: 'mock', expires_at: FAR_FUTURE };
}

function makeState(userId) {
  return {
    users: USERS,
    session: makeSession(userId),
    passengers: [{ id: 'psg_1', user_id: 'usr_pax', full_name: 'Juan Dela Cruz', weight_kg: 65 }],
    boats: [
      { id: 'b1', name: 'M/B Laguna Star', boat_type: 'Normal', passenger_capacity: 30, cargo_capacity: 500, max_load_kg: 2500, registration_status: 'Verified', boat_status: 'Active' },
    ],
    boat_documents: [],
    terminals: [
      { id: 'term_1', name: 'Binangonan Port', location: 'Binangonan', coast_guard_personnel: 'PO1 Cruz', lat: 14.4619, lng: 121.1914 },
      { id: 'term_2', name: 'Talim Bubukal', location: 'Talim', coast_guard_personnel: 'PO2 Reyes', lat: 14.3633, lng: 121.2198 },
    ],
    routes: [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 50 }],
    trips: [
      { id: 'trp_1', boat_id: 'b1', route_id: 'rte_1', departure_time: NOW_ISO, eta: NOW_ISO, trip_status: 'Arrived', required_passengers: 15 },
    ],
    manifests: [
      { id: 'man_1', trip_id: 'trp_1', passenger_id: 'psg_1', baggage_weight_kg: 5, created_at: NOW_ISO },
    ],
    bookings: [
      { id: 'bk_1', trip_id: 'trp_1', passenger_id: 'psg_1', booking_type: 'Cargo', cargo_weight_kg: 120, status: 'Approved', created_at: NOW_ISO },
    ],
    payments: [
      { id: 'pay_1', boat_id: 'b1', method: 'Cash', amount: 150, status: 'Paid', remittance_id: 'rem_1', created_at: NOW_ISO },
      { id: 'pay_2', boat_id: 'b1', method: 'GCash', amount: 240, status: 'Paid', remittance_id: null, created_at: NOW_ISO },
    ],
    etickets: [],
    gps_logs: [],
    alerts: [],
    settings: { discount_rate_senior: 20, discount_rate_pwd: 20, discount_rate_student: 20, cargo_rate_per_kg: 2 },
    crew_applications: [],
    crew_members: [],
    crew_attendance: [],
    remittances: [],
    notifications: [],
    inspections: [],
    weather_records: [],
    risk_scans: [],
    departure_approvals: [],
    audit_logs: [],
    seeded: true,
  };
}

async function seedAndGoto(page, urlPath, state) {
  await page.route('**/api/state', (route) => route.abort());
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await page.addInitScript((s) => {
    localStorage.clear();
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v));
  }, state);
  await page.goto(`${BASE}${urlPath}`, { waitUntil: 'domcontentloaded' });
}

test('Port Manager Dashboard opens Printable Daily Operations Report with accurate totals', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await seedAndGoto(page, '/manager/dashboard.html', makeState('usr_mgr'));
  await page.locator('#openDailyReportBtn').click();

  await expect(page.locator('#dailyReportModal')).toBeVisible();
  const paper = page.locator('#dailyReportPaper');
  await expect(paper).toContainText('BOATTRACK — BINANGONAN PORT');
  await expect(paper).toContainText('Elena Reyes');
  await expect(paper).toContainText('M/B Laguna Star');
  await expect(paper).toContainText('120.0 kg');
  await expect(paper).toContainText('₱390.00');
  await expect(paper).toContainText('₱150.00');
  await expect(paper).toContainText('₱240.00');

  // Changing to an earlier date with no records shows clean empty state
  await page.fill('#dailyReportDateInput', '2025-01-01');
  await expect(paper).toContainText('No vessel trips or paid collections recorded for this date.');

  await page.locator('#dailyReportCloseBtn').click();
  await expect(page.locator('#dailyReportModal')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Admin Dashboard opens Printable Daily Operations Report cleanly on mobile (375px)', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 375, height: 812 });

  await seedAndGoto(page, '/admin/dashboard.html', makeState('usr_admin'));
  await page.locator('#openDailyReportBtn').click();

  await expect(page.locator('#dailyReportModal')).toBeVisible();
  await expect(page.locator('#dailyReportPaper')).toContainText('M/B Laguna Star');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  expect(overflow).toBe(false);
  expect(errors).toEqual([]);
});
