const { test, expect } = require('@playwright/test');

// BoatTrack Crew module - responsive audit across viewports.
// Seeds localStorage with demo data so the crew pages load without a backend,
// then checks: no horizontal scroll, 44px tap targets, 16px input font size.

const BASE = 'http://127.0.0.1:5500';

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
  { name: 'Dashboard', path: '/crew/dashboard.html', query: '' },
  { name: 'My Trips', path: '/crew/my-trips.html', query: '' },
  { name: 'Inspections (pre)', path: '/crew/inspections.html', query: '?trip_id=trp_c_sc' },
  { name: 'Inspections (post)', path: '/crew/inspections.html', query: '?trip_id=trp_c_arr' },
  { name: 'Passenger List', path: '/crew/passenger-list.html', query: '?trip_id=trp_c_dep' },
  { name: 'SOS', path: '/crew/sos.html', query: '' },
  { name: 'Profile', path: '/crew/profile.html', query: '' },
];

const FAR_FUTURE = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

function localDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Minimal seed data covering every crew page's reads. Mirrors js/seed.js shapes.
function seedData() {
  const today = new Date();
  const todayStr = localDateStr(today);
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const tomorrowStr = localDateStr(tomorrow);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const yesterdayStr = localDateStr(yesterday);

  const users = [
    { id: 'usr_crew_test', full_name: 'Crew Dante Reyes', email: 'crew@boattrack.local', username: 'dante', role: 'crew', status: 'Active', password_hash: 'x', password_salt: 'x', password: null },
    { id: 'usr_psg1', full_name: 'Angelica Dela Cruz', email: 'passenger@boattrack.local', username: 'angelica', role: 'passenger', status: 'Active', password_hash: 'x', password_salt: 'x', password: null },
  ];
  const session = { user_id: 'usr_crew_test', role: 'crew', full_name: 'Crew Dante Reyes', token: 'mock_token', expires_at: FAR_FUTURE };
  const crew_members = [
    { id: 'cm_test', user_id: 'usr_crew_test', boat_id: 'boat_c1', full_name: 'Crew Dante Reyes', role: 'Crew', status: 'Active', contact: '0917 555 0000' },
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
    { id: 'boat_c1', name: 'M/B Sto. Ni\u00f1o Express', boat_type: 'Normal', passenger_capacity: 45, max_load_kg: 3500, boat_status: 'Active', registration_status: 'Verified', remarks: 'All safety gear and life jackets verified.' },
  ];
  const trips = [
    { id: 'trp_c_dep', boat_id: 'boat_c1', route_id: 'rte_1', departure_time: `${todayStr}T06:30:00`, required_passengers: 20, trip_status: 'Departed', held_reason: null },
    { id: 'trp_c_sc', boat_id: 'boat_c1', route_id: 'rte_2', departure_time: `${todayStr}T09:00:00`, required_passengers: 15, trip_status: 'Scheduled', held_reason: null },
    { id: 'trp_c_held', boat_id: 'boat_c1', route_id: 'rte_3', departure_time: `${todayStr}T14:30:00`, required_passengers: 25, trip_status: 'Held', held_reason: 'Coast Guard gale warning issued for Laguna de Bay' },
    { id: 'trp_c_arr', boat_id: 'boat_c1', route_id: 'rte_1', departure_time: `${yesterdayStr}T08:00:00`, required_passengers: 10, trip_status: 'Arrived', held_reason: null },
    { id: 'trp_c_tomorrow', boat_id: 'boat_c1', route_id: 'rte_1', departure_time: `${tomorrowStr}T07:00:00`, required_passengers: 20, trip_status: 'Scheduled', held_reason: null },
  ];
  const passengers = [
    { id: 'psg_1', user_id: 'usr_psg1', full_name: 'Angelica Dela Cruz', weight_kg: 58 },
    { id: 'psg_senior', user_id: null, full_name: 'Lolo Jose Bautista', weight_kg: 60 },
    { id: 'psg_student', user_id: null, full_name: 'Maria Santos Student', weight_kg: 50 },
  ];
  const manifests = [
    { id: 'mnf_c1', trip_id: 'trp_c_dep', passenger_id: 'psg_1', ticket_no: `BT-${todayStr.replace(/-/g, '')}-0001`, discount_type: 'Student', fare: 68.00, baggage_weight_kg: 4.5, booking_id: null },
    { id: 'mnf_c2', trip_id: 'trp_c_dep', passenger_id: 'psg_senior', ticket_no: `BT-${todayStr.replace(/-/g, '')}-0002`, discount_type: 'Senior', fare: 68.00, baggage_weight_kg: 3.0, booking_id: 'bok_c1' },
    { id: 'mnf_c3', trip_id: 'trp_c_sc', passenger_id: 'psg_student', ticket_no: `BT-${todayStr.replace(/-/g, '')}-0003`, discount_type: 'None', fare: 72.00, baggage_weight_kg: 5.0, booking_id: null },
  ];
  const bookings = [
    { id: 'bok_c1', passenger_id: 'psg_senior', trip_id: 'trp_c_dep', booking_type: 'Passenger', passenger_count: 1, status: 'Approved', amount_due: 85.00, cargo_weight_kg: 3.0, discount_type: 'Senior' },
    { id: 'bok_c2', passenger_id: 'psg_student', trip_id: 'trp_c_sc', booking_type: 'Passenger', passenger_count: 1, status: 'Reviewing', amount_due: 90.00, cargo_weight_kg: 2.0, discount_type: 'Student' },
  ];
  const inspections = [
    {
      id: 'insp_c1', trip_id: 'trp_c_sc', boat_id: 'boat_c1', inspection_type: 'Pre-departure',
      items: [
        { item: 'Life jackets', result: 'Pass', note: 'All 45 check out' },
        { item: 'Engine', result: 'Pass', note: 'Smooth idle' },
        { item: 'Fuel', result: 'Pass', note: 'Full tank' },
        { item: 'Hull', result: 'Pass', note: 'No leaks' },
        { item: 'Passenger count', result: 'Pass', note: 'Count matches manifest' },
      ],
      counted_passengers: 1, manifest_count: 1, overall: 'Passed',
      remarks: 'All pre-departure safety items verified.',
      inspected_by: 'PCG Officer Cdr. Edgardo Mendoza', inspected_at: new Date().toISOString(),
    },
  ];
  const alerts = [
    { id: 'alt_c1', trip_id: 'trp_c_dep', boat_id: 'boat_c1', sent_by_user_id: 'usr_crew_test', sender_role: 'Crew', message: 'Strong winds and rough waters encountered near Talim channel.', status: 'Open', created_at: new Date().toISOString(), acknowledged_at: null },
    { id: 'alt_c2', trip_id: 'trp_c_dep', boat_id: 'boat_c1', sent_by_user_id: 'usr_crew_test', sender_role: 'Crew', message: 'Engine warning light flickered near Cardona wharf.', status: 'Acknowledged', created_at: new Date().toISOString(), acknowledged_at: new Date().toISOString() },
  ];
  const settings = { discount_rate_senior: 20, discount_rate_pwd: 20, discount_rate_student: 20, cargo_rate_per_kg: 2.00 };

  return {
    users, session, crew_members, terminals, routes, boats, trips, passengers, manifests, bookings, inspections, alerts, settings,
  };
}

async function seedAndGoto(page, pageInfo) {
  const data = seedData();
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
  // Confirm we landed on the crew page (not redirected to login).
  await expect(page).toHaveURL(new RegExp(`/crew/${pageInfo.path.split('/').pop()}`));
  // Bounded settle: external CDNs (QR libs, maps, fonts) can stall
  // networkidle for minutes; the layout under test is font-agnostic.
  await page.waitForTimeout(900);
}

function stripNs(s) { return String(s).replace('px', ''); }

const results = [];

test('crew module responsive audit @ all viewports', async ({ page }) => {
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
  console.log('CREW MODULE RESPONSIVE AUDIT RESULTS');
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

test('sidebar drawer navigates on phone, hidden on desktop; no bottom tab bar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // Partial fixture would wipe server records it doesn't contain; isolate.
  await page.route('**/api/state', (route) => route.abort());
  await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded' });
  await page.evaluate((d) => {
    for (const [k, v] of Object.entries(d)) { if (k === 'session') continue; localStorage.setItem(k, JSON.stringify(v)); }
    localStorage.setItem('session', JSON.stringify(d.session));
  }, seedData());
  await page.goto(`${BASE}/crew/dashboard.html`, { waitUntil: 'domcontentloaded', timeout: 30000 });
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

  // Crew navigates via the drawer only: no bottom tab bar, no reserved space for it
  await expect(page.locator('.bottom-tab-bar')).toHaveCount(0);
  const reserved = await page.evaluate(() =>
    parseFloat(getComputedStyle(document.querySelector('.admin-content')).paddingBottom));
  expect(reserved).toBeLessThan(60);

  // Desktop: toggle hidden, sidebar visible
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(400);
  const desktop = await page.evaluate(() => {
    const s = document.querySelector('.admin-sidebar');
    const t = document.getElementById('sidebarToggle');
    return {
      sidebarVisible: getComputedStyle(s).display !== 'none' && s.getBoundingClientRect().x === 0,
      toggleDisplay: getComputedStyle(t).display,
    };
  });
  expect(desktop.sidebarVisible).toBe(true);
  expect(desktop.toggleDisplay).toBe('none');
});
