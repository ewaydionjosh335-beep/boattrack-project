const { test, expect } = require('@playwright/test');

// BoatTrack Boat Operator module - "today by default" scope audit.
// Pages that list schedules/attendance must default to today's PHT date and
// offer a date filter for other days (project convention: ui.localDateStr).

const BASE = 'http://127.0.0.1:5500';

// 2026-12-04T18:00Z is 02:00 on 2026-12-05 in PHT. The browser runs in UTC so
// a device-local "today" (12-04) differs from the PHT business day (12-05):
// the pages must bucket by the PHT helper, not device-local getters.
const FIXED_NOW = new Date('2026-12-04T18:00:00Z');
const TODAY = '2026-12-05';
const YESTERDAY = '2026-12-04';
const TOMORROW = '2026-12-06';

test.use({ timezoneId: 'UTC' });

const FAR_FUTURE = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

function seedData(trips) {
  const now = new Date().toISOString();
  const users = [
    { id: 'usr_op_test', full_name: 'Operator Nestor Cruz', email: 'operator@boattrack.local', username: 'nestor', role: 'boat_operator', status: 'Active', password_hash: 'x', password_salt: 'x', password: null, cluster: 'Cluster North' },
    { id: 'usr_crew_a', full_name: 'Crew Dante Reyes', email: 'dante@boattrack.local', username: 'dante', role: 'crew', status: 'Active', password_hash: 'x', password_salt: 'x', password: null, contact: '0917 555 0000' },
  ];
  const session = { user_id: 'usr_op_test', role: 'boat_operator', full_name: 'Operator Nestor Cruz', token: 'mock_token', expires_at: FAR_FUTURE };
  const boats = [
    { id: 'boat_op1', name: 'M/B Sto. Ni\u00f1o Express', owner_id: 'usr_owner1', operator_id: 'usr_op_test', boat_type: 'Normal', registration_status: 'Verified', passenger_capacity: 45, cargo_capacity: 800, max_load_kg: 3500, boat_status: 'Active', created_at: now },
    { id: 'boat_op2', name: 'M/B Laguna Star Cargo', owner_id: 'usr_owner1', operator_id: 'usr_op_test', boat_type: 'Cargo', registration_status: 'Verified', passenger_capacity: 30, cargo_capacity: 1500, max_load_kg: 4000, boat_status: 'Suspended', created_at: now },
  ];
  const crew_members = [
    { id: 'cm_op1', user_id: 'usr_crew_a', boat_id: 'boat_op1', full_name: 'Crew Dante Reyes', role: 'Crew', status: 'Active', contact: '0917 555 0000', created_at: now },
  ];
  const crew_applications = [];
  const crew_attendance = [
    { id: 'att_1', crew_member_id: 'cm_op1', date: TODAY, time_in: '08:00', time_out: null, status: 'Timed in' },
  ];
  const terminals = [
    { id: 'term_1', name: 'Binangonan Main Port' },
    { id: 'term_2', name: 'Talim Island - Bubukal Wharf' },
  ];
  const routes = [
    { id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 },
  ];
  const settings = { discount_rate_senior: 20, discount_rate_pwd: 20, discount_rate_student: 20, cargo_rate_per_kg: 2.00 };
  return { users, session, boats, crew_members, crew_applications, crew_attendance, terminals, routes, trips, settings, seeded: true };
}

async function seedAndGoto(page, path, trips) {
  await page.clock.install({ time: FIXED_NOW });
  // The seeded localStorage must decide the data, not whatever the dev server
  // happens to hold in data/state.json.
  await page.route('**/api/state', (route) => route.abort());
  // Seed before any page script runs. Loading login.html first would let its
  // auto-seedDatabase() race this fixture and replace it with demo data.
  await page.context().addInitScript((d) => {
    if (localStorage.getItem('__test_seeded')) return;
    for (const [k, v] of Object.entries(d)) {
      localStorage.setItem(k, JSON.stringify(v));
    }
    localStorage.setItem('__test_seeded', '1');
  }, seedData(trips));

  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(900);
}

test('operator trips default to today (PHT) and the date filter reaches other days', async ({ page }) => {
  await seedAndGoto(page, '/operator/trips.html', [
    { id: 'trp_today_a', boat_id: 'boat_op1', route_id: 'rte_1', departure_time: `${TODAY}T06:30:00`, trip_status: 'Scheduled' },
    { id: 'trp_today_b', boat_id: 'boat_op1', route_id: 'rte_1', departure_time: `${TODAY}T10:00:00`, trip_status: 'Departed' },
    { id: 'trp_yesterday', boat_id: 'boat_op1', route_id: 'rte_1', departure_time: `${YESTERDAY}T09:00:00`, trip_status: 'Arrived' },
    { id: 'trp_tomorrow', boat_id: 'boat_op2', route_id: 'rte_1', departure_time: `${TOMORROW}T09:00:00`, trip_status: 'Scheduled' },
  ]);

  const dateFilter = page.locator('#filterDate');
  await expect(dateFilter).toHaveValue(TODAY);

  const rows = page.locator('#tripsTableBody tr');
  await expect(rows).toHaveCount(2);

  // Picking a past date shows that day's trips instead of today's.
  await dateFilter.fill(YESTERDAY);
  await dateFilter.dispatchEvent('change');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Arrived');

  // A date with no trips gets an empty state, not stale rows.
  await dateFilter.fill('2026-12-01');
  await dateFilter.dispatchEvent('change');
  await expect(rows.first()).toContainText('No trips');

  // Clearing the date removes the day constraint (manager schedule convention).
  await dateFilter.fill('');
  await dateFilter.dispatchEvent('change');
  await expect(rows).toHaveCount(4);
});

test('operator dashboard counts only today\'s scheduled trips', async ({ page }) => {
  await seedAndGoto(page, '/operator/dashboard.html', [
    { id: 'trp_today', boat_id: 'boat_op1', route_id: 'rte_1', departure_time: `${TODAY}T06:30:00`, trip_status: 'Scheduled' },
    { id: 'trp_past', boat_id: 'boat_op1', route_id: 'rte_1', departure_time: `${YESTERDAY}T09:00:00`, trip_status: 'Scheduled' },
    { id: 'trp_future', boat_id: 'boat_op2', route_id: 'rte_1', departure_time: `${TOMORROW}T09:00:00`, trip_status: 'Scheduled' },
    { id: 'trp_departed', boat_id: 'boat_op1', route_id: 'rte_1', departure_time: `${TODAY}T11:00:00`, trip_status: 'Departed' },
  ]);

  await expect(page.locator('.stat-card').filter({ hasText: "Today's Trips" })).toHaveCount(1);
  await expect(page.locator('#statTrips')).toHaveText('1');
});

test('operator attendance date defaults to today in PHT, not the device-local date', async ({ page }) => {
  await seedAndGoto(page, '/operator/crew-attendance.html', []);

  await expect(page.locator('#datePicker')).toHaveValue(TODAY);
});
