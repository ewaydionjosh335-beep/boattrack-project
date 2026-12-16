const { test, expect } = require('@playwright/test');

// BoatTrack Passenger module - responsive audit across viewports.
// Seeds localStorage with demo data so the passenger pages load without a backend,
// then checks: no horizontal scroll, 44px tap targets, 16px input font size.

const BASE = 'http://127.0.0.1:5500';

// (drawer behavior test appended at end of file)

const VIEWPORTS = [
  { label: '320', width: 320, height: 568 },
  { label: '360', width: 360, height: 640 },
  { label: '369', width: 369, height: 861 },
  { label: '375', width: 375, height: 667 },
  { label: '390', width: 390, height: 844 },
  { label: '412', width: 412, height: 732 },
  { label: '430', width: 430, height: 932 },
  { label: '480', width: 480, height: 800 },
  { label: '600', width: 600, height: 800 },
  { label: '768', width: 768, height: 1024 },
  { label: '844x390 landscape', width: 844, height: 390 },
];

const PAGES = [
  { name: 'Book Trip', path: '/passenger/book-trip.html', sessionUser: 'usr_psg1', query: '' },
  { name: 'Dashboard', path: '/passenger/dashboard.html', sessionUser: 'usr_psg1', query: '' },
  { name: 'My Bookings', path: '/passenger/my-bookings.html', sessionUser: 'usr_psg1', query: '' },
  { name: 'My Trips', path: '/passenger/my-trips.html', sessionUser: 'usr_psg1', query: '' },
  { name: 'My QR', path: '/passenger/my-qr.html', sessionUser: 'usr_psg1', query: '' },
  { name: 'Notifications', path: '/passenger/notifications.html', sessionUser: 'usr_psg1', query: '' },
  { name: 'Payment', path: '/passenger/payment.html', sessionUser: 'usr_psg_unpaid', query: '?booking_id=bok_pax_unpaid' },
  { name: 'Profile', path: '/passenger/profile.html', sessionUser: 'usr_psg1', query: '' },
  { name: 'Schedules', path: '/passenger/schedules.html', sessionUser: 'usr_psg1', query: '' },
  { name: 'SOS', path: '/passenger/sos.html', sessionUser: 'usr_psg1', query: '' },
  { name: 'E-Ticket', path: '/passenger/eticket.html', sessionUser: 'usr_psg_paid', query: '?booking_id=bok_pax_paid' },
];

const FAR_FUTURE = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
const TODAY = '2026-11-30';
const TOMORROW = '2026-12-01';

// Minimal seed data covering every passenger page's reads. Mirrors js/seed.js shapes.
function seedData(sessionUserId) {
  const isPaid = sessionUserId === 'usr_psg_paid';
  const isUnpaid = sessionUserId === 'usr_psg_unpaid';

  const users = [
    { id: 'usr_psg1', full_name: 'Angelica Dela Cruz', email: 'passenger@boattrack.local', username: 'angelica', role: 'passenger', status: 'Active', password_hash: 'x', password_salt: 'x', password: null },
    { id: 'usr_psg_paid', full_name: 'Marco Alcantara', email: 'marco@boattrack.local', username: 'pax_paid', role: 'passenger', status: 'Active', password_hash: 'x', password_salt: 'x', password: null },
    { id: 'usr_psg_unpaid', full_name: 'Elena Blanco', email: 'elena@boattrack.local', username: 'pax_unpaid', role: 'passenger', status: 'Active', password_hash: 'x', password_salt: 'x', password: null },
  ];
  const passengers = [
    { id: 'psg_1', user_id: 'usr_psg1', full_name: 'Angelica Dela Cruz', weight_kg: 58, qr_code: JSON.stringify({ passenger_id: 'psg_1', full_name: 'Angelica Dela Cruz', weight_kg: 58 }) },
    { id: 'psg_paid', user_id: 'usr_psg_paid', full_name: 'Marco Alcantara', weight_kg: 72, qr_code: JSON.stringify({ passenger_id: 'psg_paid', full_name: 'Marco Alcantara', weight_kg: 72 }) },
    { id: 'psg_unpaid', user_id: 'usr_psg_unpaid', full_name: 'Elena Blanco', weight_kg: 55, qr_code: JSON.stringify({ passenger_id: 'psg_unpaid', full_name: 'Elena Blanco', weight_kg: 55 }) },
  ];
  const terminals = [
    { id: 'term_binangonan', name: 'Binangonan Main Port', lat: 14.4619, lng: 121.1914 },
    { id: 'term_talim_bubukal', name: 'Talim Island - Bubukal Wharf', lat: 14.3633, lng: 121.2198 },
    { id: 'term_cardona', name: 'Cardona Port', lat: 14.4769, lng: 121.2252 },
  ];
  const routes = [
    { id: 'rte_1', origin_terminal_id: 'term_binangonan', destination_terminal_id: 'term_talim_bubukal', fare: 85.00 },
    { id: 'rte_2', origin_terminal_id: 'term_binangonan', destination_terminal_id: 'term_cardona', fare: 60.00 },
    { id: 'rte_3', origin_terminal_id: 'term_talim_bubukal', destination_terminal_id: 'term_cardona', fare: 90.00 },
  ];
  const boats = [
    { id: 'boat_1', name: 'M/B Sto. Ni\u00f1o Express', boat_type: 'Normal', passenger_capacity: 45 },
    { id: 'boat_2', name: 'M/B Laguna Star', boat_type: 'Cargo', passenger_capacity: 30 },
    { id: 'boat_3', name: 'M/B Lake Voyager', boat_type: 'Normal', passenger_capacity: 40 },
  ];
  const trips = [
    { id: 'trp_1', boat_id: 'boat_1', route_id: 'rte_1', departure_time: `${TODAY}T06:30:00`, trip_status: 'Departed', held_reason: null },
    { id: 'trp_2', boat_id: 'boat_2', route_id: 'rte_2', departure_time: `${TODAY}T09:00:00`, trip_status: 'Scheduled', held_reason: null },
    { id: 'trp_3', boat_id: 'boat_3', route_id: 'rte_1', departure_time: `${TODAY}T14:30:00`, trip_status: 'Held', held_reason: 'Coast Guard gale warning' },
    { id: 'trp_4', boat_id: 'boat_1', route_id: 'rte_3', departure_time: `${TOMORROW}T07:00:00`, trip_status: 'Scheduled', held_reason: null },
  ];
  const manifests = [
    { id: 'mnf_1', trip_id: 'trp_1', passenger_id: 'psg_1', ticket_no: `BT-${TODAY.replace(/-/g, '')}-0001`, discount_type: 'Student', fare: 68.00 },
  ];
  const bookings = [
    { id: 'bok_3', passenger_id: 'psg_1', trip_id: 'trp_4', booking_type: 'Passenger', passenger_count: 2, status: 'Reviewing', amount_due: 120.00, cargo_weight_kg: 8.0, discount_type: 'Adult' },
    { id: 'bok_pax_unpaid', passenger_id: 'psg_unpaid', trip_id: 'trp_2', booking_type: 'Passenger', passenger_count: 1, status: 'Approved', amount_due: 90.00, cargo_weight_kg: 0, discount_type: 'Adult' },
    { id: 'bok_pax_paid', passenger_id: 'psg_paid', trip_id: 'trp_1', booking_type: 'Passenger', passenger_count: 1, status: 'Approved', amount_due: 85.00, cargo_weight_kg: 3.0, discount_type: 'Adult' },
  ];
  const payments = [
    { id: 'pay_pax_paid', booking_id: 'bok_pax_paid', status: 'Paid', reference_no: 'GCASH_REF_MARCO01' },
  ];
  const etickets = [
    { id: 'etk_1', booking_id: 'bok_pax_paid', ticket_no: `ET-${TODAY.replace(/-/g, '')}-0001`, passenger_name: 'Marco Alcantara', gcash_ref: 'GCASH_REF_MARCO01' },
  ];
  const alerts = [
    { id: 'alt_1', trip_id: 'trp_1', boat_id: 'boat_1', sent_by_user_id: 'usr_psg1', status: 'Open', message: 'SOS test' },
  ];
  const notifications = [
    { id: 'notif_1', user_id: 'usr_psg1', type: 'Booking', message: 'Test notification', link: '/passenger/my-bookings.html', is_read: false, created_at: new Date().toISOString() },
  ];
  const settings = { discount_rate_senior: 20, discount_rate_pwd: 20, discount_rate_student: 20, cargo_rate_per_kg: 2.00 };

  const session = { user_id: sessionUserId, role: 'passenger', full_name: users.find(u => u.id === sessionUserId).full_name, token: 'mock_token', expires_at: FAR_FUTURE };

  return {
    users, passengers, session, terminals, routes, boats, trips, manifests, bookings, payments, etickets, alerts, notifications, settings,
  };
}

async function seedAndGoto(page, pageInfo) {
  const data = seedData(pageInfo.sessionUser);
  // Establish origin on login.html, then seed localStorage (api.js reads it at module import).
  await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded' });
  await page.evaluate((d) => {
    for (const [k, v] of Object.entries(d)) {
      if (k === 'session') continue;
      localStorage.setItem(k, JSON.stringify(v));
    }
    localStorage.setItem('session', JSON.stringify(d.session));
  }, data);

  const url = `${BASE}${pageInfo.path}${pageInfo.query}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  // Confirm we landed on the passenger page (not redirected to login).
  await expect(page).toHaveURL(new RegExp(`/passenger/${pageInfo.path.split('/').pop()}`));
  // Bounded settle: external CDNs (QR libs, maps, fonts) can stall
  // networkidle for minutes; the layout under test is font-agnostic.
  await page.waitForTimeout(900);
}

function stripNs(s) { return String(s).replace('px', ''); }

const results = [];

test('passenger module responsive audit @ all viewports', async ({ page }) => {
  // 11 viewports x ~8 pages with settle waits: inherently longer than the
  // default 30s test timeout.
  test.setTimeout(300000);
  // Serve fully offline: third-party CDNs can stall page loads for minutes.
  await page.route('**/*', (route) => {
    const url = route.request().url();
    // Isolate from the shared server store: parallel workers seed different
    // fixture users, and each upload would clobber the others' auth records.
    if (url.includes('/api/state')) return route.abort();
    if (url.startsWith(BASE)) return route.continue();
    return route.abort();
  });
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    for (const pageInfo of PAGES) {
      await seedAndGoto(page, pageInfo);

      const metrics = await page.evaluate(() => {
        const scrollWidth = document.documentElement.scrollWidth;
        const clientWidth = document.documentElement.clientWidth;

        // Tappable interactive elements smaller than 44px in either dimension.
        const sel = 'a[href], button, input, select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])';
        const tap = [];
        for (const el of Array.from(document.querySelectorAll(sel))) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          if (r.width < 44 || r.height < 44) {
            tap.push({
              tag: el.tagName,
              id: el.id || '',
              cls: el.className || '',
              text: (el.textContent || '').trim().slice(0, 28),
              w: Math.round(r.width),
              h: Math.round(r.height),
            });
          }
        }

        // Input font sizes (iOS zooms inputs under 16px).
        const fonts = new Set();
        for (const el of document.querySelectorAll('input, select, textarea')) {
          fonts.add(getComputedStyle(el).fontSize);
        }

        // Which element (if any) pushes the document wider than the viewport.
        let overflowEl = null;
        const cw2 = document.documentElement.clientWidth;
        const walk = (el) => {
          if (overflowEl) return;
          const r = el.getBoundingClientRect();
          if (r.width > 0 && Math.round(r.right) > Math.round(cw2) + 1) {
            overflowEl = { tag: el.tagName, id: el.id || '', cls: (el.className || '').slice(0, 30), right: Math.round(r.right), overflow: Math.round(r.right - cw2) };
            return;
          }
          for (const c of el.children) walk(c);
        };
        walk(document.body);

        // Clipped overflow: elements wider than .admin-content get visually cut
        // on the right because .admin-content has overflow-x: hidden. Horizontally
        // scrolling tables (.table-container descendants) are the one exception.
        const clipped = [];
        const ac = document.querySelector('.admin-content');
        if (ac) {
          const acRight = ac.getBoundingClientRect().right;
          for (const el of ac.querySelectorAll('*')) {
            if (el.closest('.table-container')) continue;
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
            const r = el.getBoundingClientRect();
            if (r.width > 0 && Math.round(r.right) > Math.round(acRight) + 1) {
              clipped.push({
                tag: el.tagName,
                cls: String(el.className || '').slice(0, 30),
                over: Math.round(r.right - acRight),
              });
            }
          }
        }

        return { scrollWidth, clientWidth, tap, fonts: Array.from(fonts), overflowEl, clipped };
      });

      const viewportWidth = vp.width;
      const scrollOK = metrics.scrollWidth <= viewportWidth + 2;
      // No inputs on the page = no iOS zoom risk. Otherwise every input must be 16px.
      const inputOK = metrics.fonts.length === 0 || (metrics.fonts.length === 1 && stripNs(metrics.fonts[0]) === '16');
      const tapTargets = metrics.tap;
      const clippedOK = metrics.clipped.length === 0;
      const pass = scrollOK && inputOK && tapTargets.length === 0 && clippedOK;

      results.push({
        page: pageInfo.name,
        viewport: vp.label,
        width: vp.width,
        scrollWidth: metrics.scrollWidth,
        clientWidth: metrics.clientWidth,
        scrollOK,
        inputFonts: metrics.fonts.join(', '),
        inputOK,
        tapCount: tapTargets.length,
        tapDetails: tapTargets,
        clipped: metrics.clipped,
        pass,
      });
    }
  }

  // Print report table.
  console.log('\n================================================================================');
  console.log('PASSENGER MODULE RESPONSIVE AUDIT RESULTS');
  console.log('================================================================================');
  const header = `| Page            | VP    | scrollW | clientW | scrollOK | inputSize | inputOK | tap<44px | clip | PASS |`;
  console.log(header);
  console.log(header.replace(/./g, '-'));
  let failures = 0;
  for (const r of results) {
    const tapList = r.tapDetails.map(t => `${t.tag}#${t.id || '-'}[${t.w}x${t.h}]${t.text ? ':' + t.text : ''}`).join('; ');
    const clipList = r.clipped.map(c => `${c.tag}.${c.cls}+${c.over}px`).join('; ');
    const over = r.scrollOK ? '' : ` OVERFLOW:${r.overflowEl.tag}#${r.overflowEl.id}[+${r.overflowEl.overflow}px]`;
    console.log(`| ${r.page.padEnd(15)} | ${String(r.viewport).padEnd(5)} | ${String(r.scrollWidth).padEnd(7)} | ${String(r.clientWidth).padEnd(7)} | ${String(r.scrollOK).padEnd(8)} | ${r.inputFonts.padEnd(9)} | ${String(r.inputOK).padEnd(7)} | ${r.tapCount} ${r.tapCount ? '(' + tapList + ')' : ''} | ${clipList || '0'} | ${String(r.pass).padEnd(4)} |${over}`);
    if (!r.pass) failures++;
  }
  console.log('================================================================================');
  console.log(`Total cases: ${results.length} | Failures: ${failures}`);
  console.log('================================================================================\n');

  expect(failures).toBe(0);
});

test('sidebar drawer toggles on phone, stays visible on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // Partial fixture would wipe server records it doesn't contain; isolate.
  await page.route('**/api/state', (route) => route.abort());
  await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded' });
  await page.evaluate((d) => {
    for (const [k, v] of Object.entries(d)) { if (k === 'session') continue; localStorage.setItem(k, JSON.stringify(v)); }
    localStorage.setItem('session', JSON.stringify(d.session));
  }, seedData('usr_psg1'));
  await page.goto(`${BASE}/passenger/dashboard.html`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(500);

  // Toggle visible and 44x44 on phone
  const toggle = page.locator('#sidebarToggle');
  await expect(toggle).toBeVisible();
  const box = await toggle.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);

  // Sidebar starts hidden (translated off-screen)
  const before = await page.evaluate(() => {
    const s = document.querySelector('.admin-sidebar');
    return { open: s.classList.contains('open'), rect: s.getBoundingClientRect().x };
  });
  expect(before.open).toBe(false);
  expect(before.rect).toBeLessThan(0);

  // Open drawer
  await toggle.click();
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => ({
    open: document.querySelector('.admin-sidebar').classList.contains('open'),
    x: document.querySelector('.admin-sidebar').getBoundingClientRect().x,
    backdropOpen: document.getElementById('sidebarBackdrop').classList.contains('open'),
    bodyLocked: document.body.classList.contains('sidebar-open'),
    ariaExpanded: document.getElementById('sidebarToggle').getAttribute('aria-expanded'),
  }));
  expect(after.open).toBe(true);
  expect(after.x).toBe(0);
  expect(after.backdropOpen).toBe(true);
  expect(after.bodyLocked).toBe(true);
  expect(after.ariaExpanded).toBe('true');

  // Close via backdrop
  await page.locator('#sidebarBackdrop').click({ position: { x: 370, y: 400 } });
  await page.waitForTimeout(400);
  const closed = await page.evaluate(() => ({
    open: document.querySelector('.admin-sidebar').classList.contains('open'),
    x: document.querySelector('.admin-sidebar').getBoundingClientRect().x,
    bodyLocked: document.body.classList.contains('sidebar-open'),
  }));
  expect(closed.open).toBe(false);
  expect(closed.x).toBeLessThan(0);
  expect(closed.bodyLocked).toBe(false);

  // Desktop: toggle hidden, sidebar visible
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(400);
  const desktop = await page.evaluate(() => {
    const s = document.querySelector('.admin-sidebar');
    const t = document.getElementById('sidebarToggle');
    return { sidebarVisible: getComputedStyle(s).display !== 'none' && s.getBoundingClientRect().x === 0, toggleDisplay: getComputedStyle(t).display };
  });
  expect(desktop.sidebarVisible).toBe(true);
  expect(desktop.toggleDisplay).toBe('none');
});

