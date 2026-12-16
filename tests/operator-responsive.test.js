const { test, expect } = require('@playwright/test');

// BoatTrack Boat Operator module - responsive audit across viewports.
// Seeds localStorage with demo data so the operator pages load without a backend,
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
  { name: 'Dashboard', path: '/operator/dashboard.html', query: '' },
  { name: 'My Boats', path: '/operator/my-boats.html', query: '' },
  { name: 'Crew Applications', path: '/operator/crew-applications.html', query: '' },
  { name: 'Crew List', path: '/operator/crew-list.html', query: '' },
  { name: 'Attendance', path: '/operator/crew-attendance.html', query: '' },
  { name: 'Trips', path: '/operator/trips.html', query: '' },
  { name: 'Profile', path: '/operator/profile.html', query: '' },
];

const FAR_FUTURE = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
const localDateStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TODAY = localDateStr(new Date());
const TOMORROW = localDateStr(new Date(Date.now() + 24 * 60 * 60 * 1000));

// Minimal seed data covering every operator page's reads. Mirrors js/seed.js shapes.
function seedData() {
  const now = new Date().toISOString();
  const users = [
    { id: 'usr_op_test', full_name: 'Operator Nestor Cruz', email: 'operator@boattrack.local', username: 'nestor', role: 'boat_operator', status: 'Active', password_hash: 'x', password_salt: 'x', password: null, cluster: 'Cluster North' },
    { id: 'usr_crew_a', full_name: 'Crew Dante Reyes', email: 'dante@boattrack.local', username: 'dante', role: 'crew', status: 'Active', password_hash: 'x', password_salt: 'x', password: null, contact: '0917 555 0000' },
    { id: 'usr_crew_b', full_name: 'Crew Elena Ramos', email: 'elena@boattrack.local', username: 'elena', role: 'crew', status: 'Active', password_hash: 'x', password_salt: 'x', password: null, contact: '0918 555 1111' },
  ];
  const session = { user_id: 'usr_op_test', role: 'boat_operator', full_name: 'Operator Nestor Cruz', token: 'mock_token', expires_at: FAR_FUTURE };
  const boats = [
    { id: 'boat_op1', name: 'M/B Sto. Ni\u00f1o Express', owner_id: 'usr_owner1', operator_id: 'usr_op_test', boat_type: 'Normal', registration_status: 'Verified', passenger_capacity: 45, cargo_capacity: 800, max_load_kg: 3500, boat_status: 'Active', created_at: now },
    { id: 'boat_op2', name: 'M/B Laguna Star Cargo', owner_id: 'usr_owner1', operator_id: 'usr_op_test', boat_type: 'Cargo', registration_status: 'Verified', passenger_capacity: 30, cargo_capacity: 1500, max_load_kg: 4000, boat_status: 'Suspended', created_at: now },
    { id: 'boat_other', name: 'M/B Not Mine', owner_id: 'usr_owner1', operator_id: 'usr_op_other', boat_type: 'Normal', registration_status: 'Verified', passenger_capacity: 20, cargo_capacity: 100, max_load_kg: 1000, boat_status: 'Active', created_at: now },
  ];
  const crew_members = [
    { id: 'cm_op1', user_id: 'usr_crew_a', boat_id: 'boat_op1', full_name: 'Crew Dante Reyes', role: 'Crew', status: 'Active', contact: '0917 555 0000', created_at: now },
    { id: 'cm_op2', user_id: 'usr_crew_b', boat_id: 'boat_op1', full_name: 'Crew Elena Ramos', role: 'Boat Operator', status: 'Active', contact: '0918 555 1111', created_at: now },
    { id: 'cm_op3', user_id: null, boat_id: 'boat_op2', full_name: 'Crew Miguel Santos', role: 'Crew', status: 'Inactive', contact: '0919 555 2222', created_at: now },
    { id: 'cm_other', user_id: null, boat_id: 'boat_other', full_name: 'Crew Not Mine', role: 'Crew', status: 'Active', contact: '0900 000 0000', created_at: now },
  ];
  const crew_applications = [
    { id: 'app_1', boat_id: 'boat_op1', full_name: 'Juan Dela Cruz', contact: '09171234567', stage: 'Operator Review', created_at: now },
    { id: 'app_2', boat_id: 'boat_op1', full_name: 'Bartolome De Los Reyes III', contact: '09181234567', stage: 'Pending Admin Verification', created_at: now },
    { id: 'app_3', boat_id: 'boat_op2', full_name: 'Ana Marie Velasco', contact: '09191234567', stage: 'Requested', created_at: now },
    { id: 'app_4', boat_id: 'boat_op1', full_name: 'Pedro Penduko', contact: '09201234567', stage: 'Form Pending', created_at: now },
  ];
  const crew_attendance = [
    { id: 'att_1', crew_member_id: 'cm_op1', date: TODAY, time_in: '08:00', time_out: null, status: 'Timed in' },
    { id: 'att_2', crew_member_id: 'cm_op2', date: TODAY, time_in: '08:15', time_out: '17:00', status: 'Completed' },
  ];
  const terminals = [
    { id: 'term_1', name: 'Binangonan Main Port' },
    { id: 'term_2', name: 'Talim Island - Bubukal Wharf' },
  ];
  const routes = [
    { id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 },
  ];
  const trips = [
    { id: 'trp_op1', boat_id: 'boat_op1', route_id: 'rte_1', departure_time: `${TODAY}T06:30:00`, trip_status: 'Scheduled', held_reason: null },
    { id: 'trp_op2', boat_id: 'boat_op2', route_id: 'rte_1', departure_time: `${TOMORROW}T09:00:00`, trip_status: 'Held', held_reason: 'Coast Guard gale warning' },
    { id: 'trp_op3', boat_id: 'boat_op1', route_id: 'rte_1', departure_time: `${TOMORROW}T14:30:00`, trip_status: 'Departed', held_reason: null },
  ];
  const settings = { discount_rate_senior: 20, discount_rate_pwd: 20, discount_rate_student: 20, cargo_rate_per_kg: 2.00 };

  return { users, session, boats, crew_members, crew_applications, crew_attendance, terminals, routes, trips, settings };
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
  // Confirm we landed on the operator page (not redirected to login).
  await expect(page).toHaveURL(new RegExp(`/operator/${pageInfo.path.split('/').pop()}`));
  // Bounded settle: external CDNs (QR libs, maps, fonts) can stall
  // networkidle for minutes; the layout under test is font-agnostic.
  await page.waitForTimeout(900);
}

function stripNs(s) { return String(s).replace('px', ''); }

const results = [];

test('operator module responsive audit @ all viewports', async ({ page }) => {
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
  console.log('OPERATOR MODULE RESPONSIVE AUDIT RESULTS');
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

test('operator sidebar drawer toggles on phone, hidden on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // Partial fixture would wipe server records it doesn't contain; isolate.
  await page.route('**/api/state', (route) => route.abort());
  await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded' });
  await page.evaluate((d) => {
    for (const [k, v] of Object.entries(d)) { if (k === 'session') continue; localStorage.setItem(k, JSON.stringify(v)); }
    localStorage.setItem('session', JSON.stringify(d.session));
  }, seedData());
  await page.goto(`${BASE}/operator/dashboard.html`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(800);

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

  // Operator navigates via the drawer only: no bottom tab bar
  await expect(page.locator('.bottom-tab-bar')).toHaveCount(0);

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
