const { test, expect } = require('@playwright/test');

const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:5500';

// Format an epoch timestamp as a naive Asia/Manila ISO string ("YYYY-MM-DDTHH:mm:ss"),
// matching how BoatTrack stores trip departure_time and eta values.
function toManilaNaiveIso(ms) {
  const pht = new Date(ms + 8 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pht.getUTCFullYear()}-${pad(pht.getUTCMonth() + 1)}-${pad(pht.getUTCDate())}T${pad(pht.getUTCHours())}:${pad(pht.getUTCMinutes())}:${pad(pht.getUTCSeconds())}`;
}

function buildPublicPayload(trips) {
  return {
    boats: [
      { id: 'b1', name: 'M/B Sto. Niño Express', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active' },
      { id: 'b2', name: 'M/B Laguna Star', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active' },
      { id: 'b3', name: 'M/B Lake Voyager', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active' },
      { id: 'b4', name: 'M/B Talim Dawn', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active' }
    ],
    terminals: [
      { id: 't_bin', name: 'Binangonan Main Port', location: 'Binangonan', lat: 14.4619, lng: 121.1914 },
      { id: 't_bub', name: 'Talim Island - Bubukal Wharf', location: 'Talim', lat: 14.3633, lng: 121.2198 },
      { id: 't_lib', name: 'Talim Island - Libtong Landing', location: 'Talim', lat: 14.4048, lng: 121.2258 }
    ],
    routes: [
      { id: 'r1', origin_terminal_id: 't_bin', destination_terminal_id: 't_bub', fare: 85 },
      { id: 'r2', origin_terminal_id: 't_bin', destination_terminal_id: 't_lib', fare: 90 }
    ],
    trips,
    gps_logs: [],
    server_time: new Date().toISOString()
  };
}

test('Crew gate: RTL banner stays hidden until crew clicks Departing Now, and manual statuses are never overridden', async ({ browser }) => {
  // Run in America/New_York to prove Asia/Manila time calculation works on any phone timezone.
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    timezoneId: 'America/New_York'
  });
  const page = await context.newPage();

  let crewAnnounced = false;
  await page.route('**/api/state', (route) => route.abort());
  await page.route('**/api/public/schedules', (route) => {
    const now = Date.now();
    const payload = buildPublicPayload([
      {
        id: 't_crew_1',
        boat_id: 'b1',
        route_id: 'r1',
        departure_time: toManilaNaiveIso(now + 60 * 1000), // 1 min away, NOT departing until crew clicks
        eta: toManilaNaiveIso(now + 45 * 60000),
        trip_status: 'Scheduled',
        departing_announced: crewAnnounced,
        departing_announced_at: crewAnnounced ? new Date(now).toISOString() : null
      },
      {
        id: 't_cancelled',
        boat_id: 'b3',
        route_id: 'r1',
        departure_time: toManilaNaiveIso(now + 45 * 1000),
        eta: toManilaNaiveIso(now + 50 * 60000),
        trip_status: 'Cancelled',
        departing_announced: true
      },
      {
        id: 't_delayed',
        boat_id: 'b4',
        route_id: 'r2',
        departure_time: toManilaNaiveIso(now - 60 * 1000),
        eta: toManilaNaiveIso(now + 50 * 60000),
        trip_status: 'Delayed',
        departing_announced: true
      }
    ]);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });

  await page.goto(`${BASE}/index.html`);

  // Before crew clicks Departing Now: banner MUST stay hidden even though trip is 1 min away
  const banner = page.locator('#departingBanner');
  await expect(page.locator('#schedulesTable tr')).toHaveCount(3);
  await expect(page.locator('tr', { hasText: 'M/B Sto. Niño Express' }).locator('.badge')).toHaveText('Scheduled');
  await expect(page.locator('tr', { hasText: 'M/B Lake Voyager' }).locator('.badge')).toHaveText('Cancelled');
  await expect(page.locator('tr', { hasText: 'M/B Talim Dawn' }).locator('.badge')).toHaveText('Delayed');
  await expect(banner).toBeHidden();

  // Simulate crew clicking "Departing Now" -> next poll (~4s) reveals Departing badge + RTL banner
  crewAnnounced = true;
  await expect(page.locator('tr', { hasText: 'M/B Sto. Niño Express' }).locator('.badge')).toHaveText('Departing', { timeout: 6000 });
  await expect(page.locator('tr', { hasText: 'M/B Sto. Niño Express' }).locator('.badge')).toHaveClass(/badge-departing/);
  await expect(banner).toBeVisible();
  await expect(banner).toHaveAttribute('role', 'status');
  await expect(page.locator('#departingBannerText')).toContainText('M/B Sto. Niño Express is departing');
  await expect(page.locator('#departingBannerText')).toHaveClass(/is-revealing/);

  // Filtering out the departing boat hides the banner
  await page.fill('#searchInput', 'Lake Voyager');
  await expect(banner).toBeHidden();
  await page.fill('#searchInput', '');
  await expect(banner).toBeVisible();

  await context.close();
});

test('End-to-end Crew Dashboard Departing Now button toggles live announcement on public board', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const crewPage = await context.newPage();

  // Isolate storage per test via in-memory /api/state mock so local data/state.json is untouched
  const memState = {};
  await context.route('**/api/state', async (route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(memState) });
    }
    if (req.method() === 'PUT') {
      const { key, value } = JSON.parse(req.postData() || '{}');
      memState[key] = value;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    }
    return route.continue();
  });
  // Let public board read from the same in-memory state
  await context.route('**/api/public/schedules', async (route) => {
    const parse = (k) => { try { return JSON.parse(memState[k] || '[]'); } catch { return []; } };
    const boats = parse('boats').filter(b => b.registration_status === 'Verified' && b.boat_status === 'Active');
    const boatIds = new Set(boats.map(b => b.id));
    const trips = parse('trips').filter(t => boatIds.has(t.boat_id));
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        trips,
        boats,
        routes: parse('routes'),
        terminals: parse('terminals'),
        gps_logs: parse('gps_logs'),
        server_time: new Date().toISOString()
      })
    });
  });

  // Log in as seeded Crew Dante Reyes (crew1 / 123)
  await crewPage.goto(`${BASE}/login.html`);
  await crewPage.fill('#loginIdentifier', 'crew1@boattrack.local');
  await crewPage.fill('#loginPassword', '123');
  await crewPage.click('#loginForm button[type="submit"]');
  await crewPage.waitForURL('**/crew/dashboard.html');

  const btn = crewPage.locator('#shareGpsBtn');
  await expect(btn).toBeEnabled();
  await expect(btn).toHaveText('Departing Now');

  // Public board in second tab: banner should be hidden before crew clicks
  const publicPage = await context.newPage();
  await publicPage.goto(`${BASE}/index.html`);
  await expect(publicPage.locator('#departingBanner')).toBeHidden();

  // Crew clicks "Departing Now"
  await btn.click();
  await expect(btn).toHaveText('Stop Departing');

  // Public board shows RTL banner and Departing badge for M/B Sto. Niño Express
  await expect(publicPage.locator('#departingBanner')).toBeVisible({ timeout: 6000 });
  await expect(publicPage.locator('#departingBannerText')).toContainText('M/B Sto. Niño Express is departing now: Binangonan Main Port → Talim Island - Bubukal Wharf');
  await expect(publicPage.locator('tr', { hasText: 'M/B Sto. Niño Express' }).locator('.badge')).toHaveText('Departing');

  // Reload crew dashboard -> button stays "Stop Departing"
  await crewPage.reload();
  await expect(crewPage.locator('#shareGpsBtn')).toHaveText('Stop Departing');

  // Crew clicks "Stop Departing" -> banner hides on public board
  await crewPage.locator('#shareGpsBtn').click();
  await expect(crewPage.locator('#shareGpsBtn')).toHaveText('Departing Now');
  await expect(publicPage.locator('#departingBanner')).toBeHidden({ timeout: 6000 });

  await context.close();
});

test('Feature 2: multiple crew-announced departing trips rotate every ~4s and respect prefers-reduced-motion', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce'
  });
  const page = await context.newPage();

  await page.route('**/api/state', (route) => route.abort());
  await page.route('**/api/public/schedules', (route) => {
    const now = Date.now();
    const payload = buildPublicPayload([
      {
        id: 't_rot_1',
        boat_id: 'b1',
        route_id: 'r1',
        departure_time: toManilaNaiveIso(now + 55 * 1000),
        eta: toManilaNaiveIso(now + 45 * 60000),
        trip_status: 'Scheduled',
        departing_announced: true,
        departing_announced_at: new Date(now - 5000).toISOString()
      },
      {
        id: 't_rot_2',
        boat_id: 'b2',
        route_id: 'r2',
        departure_time: toManilaNaiveIso(now + 100 * 1000),
        eta: toManilaNaiveIso(now + 60 * 60000),
        trip_status: 'Scheduled',
        departing_announced: true,
        departing_announced_at: new Date(now).toISOString()
      }
    ]);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });

  await page.goto(`${BASE}/index.html`);

  const textEl = page.locator('#departingBannerText');
  await expect(textEl).toContainText('M/B Sto. Niño Express is departing in 1 min');
  await expect(page.locator('#departingBannerCounter')).toHaveText('1 / 2');

  const animName = await textEl.evaluate((el) => getComputedStyle(el).animationName);
  expect(animName).toBe('none');

  await expect(textEl).toContainText('M/B Laguna Star is departing in 2 min', { timeout: 8000 });
  await expect(page.locator('#departingBannerCounter')).toHaveText('2 / 2');

  await context.close();
});

test('Feature 3: mobile <= 640px renders stacked cards with labels and zero horizontal scroll', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await context.newPage();

  await page.route('**/api/state', (route) => route.abort());
  await page.route('**/api/public/schedules', (route) => {
    const now = Date.now();
    const payload = buildPublicPayload([
      {
        id: 't_mob_1',
        boat_id: 'b1',
        route_id: 'r1',
        departure_time: toManilaNaiveIso(now + 80 * 1000),
        eta: toManilaNaiveIso(now + 45 * 60000),
        trip_status: 'Scheduled',
        departing_announced: true,
        departing_announced_at: new Date(now).toISOString()
      }
    ]);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });

  await page.goto(`${BASE}/index.html`);

  await expect(page.locator('#departingBanner')).toBeVisible();
  await expect(page.locator('thead')).toBeHidden();

  const labels = await page.locator('#schedulesTable tr:first-child td').evaluateAll(
    (cells) => cells.map((c) => c.getAttribute('data-label'))
  );
  expect(labels).toEqual(['Time', 'Vessel', 'Route', 'ETA', 'Fare', 'Status']);

  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

  await context.close();
});

test('ETA Fix (Part 1 & 2): computes realistic route ETA when eta === departure_time and shows Live GPS ETA with 2+ points', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  await page.route('**/api/state', (route) => route.abort());
  await page.route('**/api/public/schedules', (route) => {
    const now = Date.now();
    const depIso = toManilaNaiveIso(now + 10 * 60000);
    const payload = buildPublicPayload([
      {
        // Simulates existing DB trip where eta was saved equal to departure_time (no GPS logs)
        id: 't_same_eta',
        boat_id: 'b1',
        route_id: 'r1',
        departure_time: depIso,
        eta: depIso,
        trip_status: 'Scheduled',
        departing_announced: false
      },
      {
        // Departing boat with 2 recent moving GPS logs -> must compute Live GPS ETA + show Live badge
        id: 't_live_gps',
        boat_id: 'b2',
        route_id: 'r2',
        departure_time: toManilaNaiveIso(now - 5 * 60000),
        eta: toManilaNaiveIso(now - 5 * 60000),
        trip_status: 'Scheduled',
        departing_announced: true,
        departing_announced_at: new Date(now - 2 * 60000).toISOString()
      }
    ]);
    payload.gps_logs = [
      { boat_id: 'b2', lat: 14.4550, lng: 121.1950, recorded_at: new Date(now - 2 * 60000).toISOString() },
      { boat_id: 'b2', lat: 14.4480, lng: 121.2020, recorded_at: new Date(now - 10 * 1000).toISOString() }
    ];
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });

  await page.goto(`${BASE}/index.html`);

  // Part 1: M/B Sto. Niño Express ETA must NOT equal its Departure Time
  const row1 = page.locator('tr', { hasText: 'M/B Sto. Niño Express' });
  const depText1 = await row1.locator('td[data-label="Time"]').innerText();
  const etaText1 = await row1.locator('td[data-label="ETA"]').innerText();
  expect(etaText1).not.toBe(depText1);

  // Part 2: M/B Laguna Star has 2 moving GPS points -> shows Live badge next to ETA
  const row2 = page.locator('tr', { hasText: 'M/B Laguna Star' });
  await expect(row2.locator('td[data-label="ETA"] .badge')).toHaveText('Live');

  await context.close();
});

