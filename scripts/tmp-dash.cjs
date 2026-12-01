const { chromium } = require('playwright');

const BASE = 'http://127.0.0.1:5500';
const FAR_FUTURE = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
const TODAY = '2026-11-30';
const TOMORROW = '2026-12-01';

function seedData(sessionUserId) {
  const users = [
    { id: 'usr_psg1', full_name: 'Angelica Dela Cruz', email: 'passenger@boattrack.local', username: 'angelica', role: 'passenger', status: 'Active', password_hash: 'x', password_salt: 'x', password: null },
  ];
  const passengers = [
    { id: 'psg_1', user_id: 'usr_psg1', full_name: 'Angelica Dela Cruz', weight_kg: 58, qr_code: JSON.stringify({ passenger_id: 'psg_1', full_name: 'Angelica Dela Cruz', weight_kg: 58 }) },
  ];
  const terminals = [
    { id: 'term_binangonan', name: 'Binangonan Main Port', lat: 14.4619, lng: 121.1914 },
    { id: 'term_talim_bubukal', name: 'Talim Island - Bubukal Wharf', lat: 14.3633, lng: 121.2198 },
  ];
  const routes = [
    { id: 'rte_1', origin_terminal_id: 'term_binangonan', destination_terminal_id: 'term_talim_bubukal', fare: 85.0 },
  ];
  const boats = [
    { id: 'boat_1', name: 'M/B Sto. Ni\u00f1o Express', boat_type: 'Normal', passenger_capacity: 45 },
  ];
  const trips = [
    { id: 'trp_1', boat_id: 'boat_1', route_id: 'rte_1', departure_time: `${TODAY}T06:30:00`, trip_status: 'Departed', held_reason: null },
    { id: 'trp_4', boat_id: 'boat_1', route_id: 'rte_1', departure_time: `${TOMORROW}T07:00:00`, trip_status: 'Scheduled', held_reason: null },
  ];
  const manifests = [
    { id: 'mnf_1', trip_id: 'trp_1', passenger_id: 'psg_1', ticket_no: 'BT-1', discount_type: 'Student', fare: 68.0 },
  ];
  const bookings = [
    { id: 'bok_3', passenger_id: 'psg_1', trip_id: 'trp_4', booking_type: 'Passenger', passenger_count: 2, status: 'Reviewing', amount_due: 120.0, cargo_weight_kg: 8.0, discount_type: 'Adult' },
  ];
  const notifications = [
    { id: 'notif_1', user_id: 'usr_psg1', type: 'Booking', message: 'Test notification', link: '/passenger/my-bookings.html', is_read: false, created_at: new Date().toISOString() },
  ];
  const settings = { cargo_rate_per_kg: 2.0 };
  const session = { user_id: sessionUserId, role: 'passenger', full_name: 'Angelica Dela Cruz', token: 'mock_token', expires_at: FAR_FUTURE };
  return { users, passengers, session, terminals, routes, boats, trips, manifests, bookings, payments: [], etickets: [], alerts: [], notifications, settings };
}

(async () => {
  const browser = await chromium.launch();
  for (const w of [320, 360, 390, 768]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded' });
    await page.evaluate((d) => {
      for (const [k, v] of Object.entries(d)) {
        if (k === 'session') continue;
        localStorage.setItem(k, JSON.stringify(v));
      }
      localStorage.setItem('session', JSON.stringify(d.session));
    }, seedData('usr_psg1'));
    await page.goto(`${BASE}/passenger/dashboard.html`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.TEMP}/dash-${w}.png`, fullPage: true });
    console.log('shot', w);
    await ctx.close();
  }
  await browser.close();
})();
