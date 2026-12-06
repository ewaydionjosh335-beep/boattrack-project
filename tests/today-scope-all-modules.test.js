const { test, expect } = require('@playwright/test');

// "Today by default" audit across admin / manager / passenger modules.
// Convention: dated lists default to the PHT business day (ui.localDateStr)
// and offer a date filter so past days stay reachable.

const BASE = 'http://127.0.0.1:5500';

// 2026-12-04T18:00Z is 02:00 on 2026-12-05 in PHT. The browser runs in UTC so
// a device-local "today" (12-04) differs from the PHT business day (12-05).
const FIXED_NOW = new Date('2026-12-04T18:00:00Z');
const TODAY = '2026-12-05';
const YESTERDAY = '2026-12-04';
const TOMORROW = '2026-12-06';

test.use({ timezoneId: 'UTC' });

const FAR_FUTURE = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

function baseState(user) {
  return {
    users: [
      user,
      { id: 'usr_other', full_name: 'Other User', role: 'boat_owner', status: 'Active' },
    ],
    session: {
      user_id: user.id,
      role: user.role,
      full_name: user.full_name,
      token: 'mock_token',
      expires_at: FAR_FUTURE,
    },
    passengers: [],
    boats: [],
    boat_documents: [],
    terminals: [],
    routes: [],
    trips: [],
    manifests: [],
    payments: [],
    bookings: [],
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

async function seedAndGoto(page, path, state) {
  await page.clock.install({ time: FIXED_NOW });
  // The fixture localStorage must decide the data, not the dev server state file.
  await page.route('**/api/state', (route) => route.abort());
  await page.context().addInitScript((d) => {
    if (localStorage.getItem('__test_seeded')) return;
    for (const [k, v] of Object.entries(d)) {
      localStorage.setItem(k, JSON.stringify(v));
    }
    localStorage.setItem('__test_seeded', '1');
  }, state);

  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(900);
}

const ADMIN = { id: 'usr_admin_t', full_name: 'Admin Test', role: 'administrator', status: 'Active' };
const MANAGER = { id: 'usr_mgr_t', full_name: 'Manager Test', role: 'port_manager', status: 'Active' };
const PASSENGER = { id: 'usr_pax_t', full_name: 'Passenger Test', role: 'passenger', status: 'Active' };

const BOAT = {
  id: 'b1', name: 'M/B Test One', owner_id: 'usr_other', operator_id: 'usr_other',
  boat_type: 'Normal', registration_status: 'Verified', passenger_capacity: 40,
  cargo_capacity: 500, max_load_kg: 3000, boat_status: 'Active', created_at: FIXED_NOW.toISOString(),
};
const TERMINALS = [
  { id: 'term_1', name: 'Port Origin', location: 'A' },
  { id: 'term_2', name: 'Port Destination', location: 'B' },
];
const ROUTES = [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 }];

// --- A1: admin bookings ------------------------------------------------------
test('admin bookings default to today (PHT) with a date filter for past days', async ({ page }) => {
  const state = baseState(ADMIN);
  state.passengers = [{ id: 'psg_1', full_name: 'Juan Dela Cruz' }];
  state.boats = [BOAT];
  // 20:00Z on 12-04 is 04:00 on 12-05 in PHT: must bucket as today.
  state.bookings = [
    { id: 'bkg_today', passenger_id: 'psg_1', trip_id: 'trp_1', booking_type: 'Passenger', passenger_count: 1, status: 'Approved', amount_due: 85, created_at: `${YESTERDAY}T20:00:00Z` },
    { id: 'bkg_yday', passenger_id: 'psg_1', trip_id: 'trp_1', booking_type: 'Passenger', passenger_count: 1, status: 'Approved', amount_due: 85, created_at: `${YESTERDAY}T08:00:00` },
  ];
  state.etickets = [];
  state.payments = [];
  await seedAndGoto(page, '/admin/bookings.html', state);

  const dateFilter = page.locator('#dateFilter');
  await expect(dateFilter).toHaveValue(TODAY);

  const rows = page.locator('#bookingsTableBody tr');
  await expect(rows).toHaveCount(1);

  await dateFilter.fill(YESTERDAY);
  await dateFilter.dispatchEvent('change');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Juan Dela Cruz');

  await dateFilter.fill('');
  await dateFilter.dispatchEvent('change');
  await expect(rows).toHaveCount(2);
});

// --- A2: admin manifests -----------------------------------------------------
test('admin manifests picker defaults to today and reaches past trips by date', async ({ page }) => {
  const state = baseState(ADMIN);
  state.boats = [BOAT];
  state.terminals = TERMINALS;
  state.routes = ROUTES;
  state.trips = [
    { id: 'trp_today_a', boat_id: 'b1', route_id: 'rte_1', departure_time: `${TODAY}T06:30:00`, trip_status: 'Scheduled' },
    { id: 'trp_today_b', boat_id: 'b1', route_id: 'rte_1', departure_time: `${TODAY}T10:00:00`, trip_status: 'Scheduled' },
    { id: 'trp_yday', boat_id: 'b1', route_id: 'rte_1', departure_time: `${YESTERDAY}T09:00:00`, trip_status: 'Scheduled' },
  ];
  await seedAndGoto(page, '/admin/manifests.html', state);

  const dateFilter = page.locator('#manifestDateFilter');
  await expect(dateFilter).toHaveValue(TODAY);

  const options = page.locator('#tripSelectOptions .custom-select-option');
  await expect(options).toHaveCount(2);

  await dateFilter.fill(YESTERDAY);
  await dateFilter.dispatchEvent('change');
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText('Departed');

  await dateFilter.fill('');
  await dateFilter.dispatchEvent('change');
  await expect(options).toHaveCount(3);
});

// --- A3: manager payments ----------------------------------------------------
test('manager payments default to a today-to-today range with history reachable', async ({ page }) => {
  const state = baseState(MANAGER);
  state.boats = [BOAT];
  state.payments = [
    { id: 'pay_today', boat_id: 'b1', method: 'Cash', amount: 85, status: 'Paid', reference_no: 'R-TODAY', created_at: `${TODAY}T09:00:00`, remittance_id: null },
    { id: 'pay_yday', boat_id: 'b1', method: 'Cash', amount: 85, status: 'Paid', reference_no: 'R-YDAY', created_at: `${YESTERDAY}T09:00:00`, remittance_id: null },
  ];
  await seedAndGoto(page, '/manager/payments.html', state);

  await expect(page.locator('#startDateFilter')).toHaveValue(TODAY);
  await expect(page.locator('#endDateFilter')).toHaveValue(TODAY);

  const rows = page.locator('#paymentsTableBody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('R-TODAY');

  await page.locator('#startDateFilter').fill('');
  await page.locator('#endDateFilter').fill('');
  await expect(rows).toHaveCount(2);
});

// --- A4: passenger schedules -------------------------------------------------
test('passenger schedules default to today in PHT and reach other days', async ({ page }) => {
  const state = baseState(PASSENGER);
  state.boats = [BOAT];
  state.terminals = TERMINALS;
  state.routes = ROUTES;
  state.trips = [
    { id: 'trp_today', boat_id: 'b1', route_id: 'rte_1', departure_time: `${TODAY}T06:30:00`, trip_status: 'Scheduled' },
    // 23:30Z on 12-04 is 07:30 on 12-05 in PHT: must bucket as today, not 12-04.
    { id: 'trp_today_utc', boat_id: 'b1', route_id: 'rte_1', departure_time: `${YESTERDAY}T23:30:00Z`, trip_status: 'Scheduled' },
    { id: 'trp_yday', boat_id: 'b1', route_id: 'rte_1', departure_time: `${YESTERDAY}T09:00:00`, trip_status: 'Arrived' },
    { id: 'trp_tomorrow', boat_id: 'b1', route_id: 'rte_1', departure_time: `${TOMORROW}T09:00:00`, trip_status: 'Scheduled' },
  ];
  await seedAndGoto(page, '/passenger/schedules.html', state);

  const dateFilter = page.locator('#dateFilter');
  await expect(dateFilter).toHaveValue(TODAY);

  const rows = page.locator('#tripsTableBody tr');
  await expect(rows).toHaveCount(2);

  await dateFilter.fill(YESTERDAY);
  await dateFilter.dispatchEvent('change');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Arrived');

  await dateFilter.fill('');
  await dateFilter.dispatchEvent('change');
  await expect(rows).toHaveCount(4);
});

// --- B5: admin SOS alerts ----------------------------------------------------
test('admin SOS alerts show open alerts plus the selected day', async ({ page }) => {
  const state = baseState(ADMIN);
  state.boats = [BOAT];
  state.alerts = [
    { id: 'alert_open_yday', boat_id: 'b1', sent_by_user_id: 'usr_pax_t', sender_role: 'Passenger', message: 'Open alert from yesterday', status: 'Open', created_at: `${YESTERDAY}T09:00:00` },
    { id: 'alert_ack_today', boat_id: 'b1', sent_by_user_id: 'usr_pax_t', sender_role: 'Passenger', message: 'Acknowledged today', status: 'Acknowledged', acknowledged_by: 'usr_admin_t', acknowledged_at: `${TODAY}T09:00:00`, created_at: `${TODAY}T08:00:00` },
    { id: 'alert_ack_yday', boat_id: 'b1', sent_by_user_id: 'usr_pax_t', sender_role: 'Passenger', message: 'Acknowledged yesterday', status: 'Acknowledged', acknowledged_by: 'usr_admin_t', acknowledged_at: `${YESTERDAY}T10:00:00`, created_at: `${YESTERDAY}T08:00:00` },
  ];
  await seedAndGoto(page, '/admin/sos-alerts.html', state);

  const dateFilter = page.locator('#sosDateFilter');
  await expect(dateFilter).toHaveValue(TODAY);

  const rows = page.locator('#alertsTableBody tr');
  await expect(rows).toHaveCount(2);
  await expect(page.locator('#alertsTableBody')).toContainText('Open alert from yesterday');
  await expect(page.locator('#alertsTableBody')).toContainText('Acknowledged today');
  await expect(page.locator('#alertsTableBody')).not.toContainText('Acknowledged yesterday');

  await dateFilter.fill(YESTERDAY);
  await dateFilter.dispatchEvent('change');
  await expect(rows).toHaveCount(2);
  await expect(page.locator('#alertsTableBody')).toContainText('Acknowledged yesterday');
  await expect(page.locator('#alertsTableBody')).not.toContainText('Acknowledged today');

  await dateFilter.fill('');
  await dateFilter.dispatchEvent('change');
  await expect(rows).toHaveCount(3);
});

// --- B6: manager monitoring --------------------------------------------------
test('manager monitoring counts only today\'s active trips', async ({ page }) => {
  const state = baseState(MANAGER);
  state.boats = [
    BOAT,
    { ...BOAT, id: 'b2', name: 'M/B Test Two' },
  ];
  state.terminals = TERMINALS;
  state.routes = ROUTES;
  state.trips = [
    { id: 'trp_today', boat_id: 'b1', route_id: 'rte_1', departure_time: `${TODAY}T06:30:00`, trip_status: 'Scheduled' },
    { id: 'trp_yday', boat_id: 'b1', route_id: 'rte_1', departure_time: `${YESTERDAY}T09:00:00`, trip_status: 'Scheduled' },
    { id: 'trp_tomorrow', boat_id: 'b2', route_id: 'rte_1', departure_time: `${TOMORROW}T09:00:00`, trip_status: 'Scheduled' },
  ];
  await seedAndGoto(page, '/manager/monitoring.html', state);

  await expect(page.locator('#boat-details-b1')).toContainText('Active Trips (1)');
  await expect(page.locator('#boat-details-b1')).not.toContainText(YESTERDAY);
  await expect(page.locator('#boat-details-b2')).toContainText('No active trips for this boat.');
});

// --- C8: manager risk assessment --------------------------------------------
test('risk assessment defaults to today and shows past days read-only', async ({ page }) => {
  const state = baseState(MANAGER);
  state.boats = [BOAT];
  state.terminals = TERMINALS;
  state.routes = ROUTES;
  state.trips = [
    { id: 'trp_today', boat_id: 'b1', route_id: 'rte_1', departure_time: `${TODAY}T06:30:00`, trip_status: 'Scheduled' },
    { id: 'trp_yday', boat_id: 'b1', route_id: 'rte_1', departure_time: `${YESTERDAY}T09:00:00`, trip_status: 'Scheduled' },
  ];
  state.risk_scans = [
    { id: 'scan_today', trip_id: 'trp_today', boat_id: 'b1', classification: 'Safe', explanation: 'ok', scanned_by: 'CG Test', scanned_at: `${TODAY}T05:00:00` },
    { id: 'scan_yday', trip_id: 'trp_yday', boat_id: 'b1', classification: 'Caution', explanation: 'old', scanned_by: 'CG Test', scanned_at: `${YESTERDAY}T05:00:00` },
  ];
  await seedAndGoto(page, '/manager/risk-assessment.html', state);

  const dateFilter = page.locator('#riskDateFilter');
  await expect(dateFilter).toHaveValue(TODAY);

  await expect(page.locator('#tripsRiskContainer .card')).toHaveCount(1);
  await expect(page.locator('#recentScansBody tr')).toHaveCount(1);

  await dateFilter.fill(YESTERDAY);
  await dateFilter.dispatchEvent('change');
  await expect(page.locator('#tripsRiskContainer .card')).toHaveCount(1);
  await expect(page.locator('#recentScansBody tr')).toHaveCount(1);
  // History is read-only: a past trip cannot be re-scanned.
  await expect(page.locator('.scan-btn')).toBeDisabled();

  await dateFilter.fill(TODAY);
  await dateFilter.dispatchEvent('change');
  await expect(page.locator('.scan-btn')).toBeEnabled();
});

// --- C9: manager departure approval -----------------------------------------
test('departure approval defaults to today and shows past days read-only', async ({ page }) => {
  const state = baseState(MANAGER);
  state.boats = [BOAT];
  state.terminals = TERMINALS;
  state.routes = ROUTES;
  state.trips = [
    { id: 'trp_today', boat_id: 'b1', route_id: 'rte_1', departure_time: `${TODAY}T06:30:00`, trip_status: 'Scheduled', approval_revision: 0 },
    { id: 'trp_yday', boat_id: 'b1', route_id: 'rte_1', departure_time: `${YESTERDAY}T09:00:00`, trip_status: 'Departed', approval_revision: 0 },
  ];
  await seedAndGoto(page, '/manager/departure-approval.html', state);

  const dateFilter = page.locator('#approvalDateFilter');
  await expect(dateFilter).toHaveValue(TODAY);

  await expect(page.locator('#approvalList .card')).toHaveCount(1);
  await expect(page.locator('.approve')).toBeEnabled();

  await dateFilter.fill(YESTERDAY);
  await dateFilter.dispatchEvent('change');
  await expect(page.locator('#approvalList .card')).toHaveCount(1);
  await expect(page.locator('#approvalList')).toContainText('Departed');
  await expect(page.locator('.approve')).toBeDisabled();
  await expect(page.locator('.hold')).toBeDisabled();
  await expect(page.locator('.depart')).toBeDisabled();
});
