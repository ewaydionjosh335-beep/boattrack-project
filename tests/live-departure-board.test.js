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

test('Feature 1 & 2: auto Departing -> Departed without reload, manual statuses preserved, RTL banner rotates and hides', async ({ browser }) => {
  // Run in America/New_York to prove Asia/Manila time calculation works on any phone timezone.
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    timezoneId: 'America/New_York'
  });
  const page = await context.newPage();

  await page.route('**/api/state', (route) => route.abort());
  await page.route('**/api/public/schedules', (route) => {
    const now = Date.now();
    const payload = buildPublicPayload([
      {
        id: 't_soon_depart',
        boat_id: 'b1',
        route_id: 'r1',
        departure_time: toManilaNaiveIso(now + 4500), // 4.5s from fetch -> Departing, then Departed
        eta: toManilaNaiveIso(now + 45 * 60000),
        trip_status: 'Scheduled'
      },
      {
        id: 't_departing_2',
        boat_id: 'b2',
        route_id: 'r2',
        departure_time: toManilaNaiveIso(now + 95 * 1000), // 1m35s from now -> Departing (2 min)
        eta: toManilaNaiveIso(now + 60 * 60000),
        trip_status: 'Scheduled'
      },
      {
        id: 't_cancelled',
        boat_id: 'b3',
        route_id: 'r1',
        departure_time: toManilaNaiveIso(now + 45 * 1000), // within 2 min, MUST stay Cancelled
        eta: toManilaNaiveIso(now + 50 * 60000),
        trip_status: 'Cancelled'
      },
      {
        id: 't_delayed',
        boat_id: 'b4',
        route_id: 'r2',
        departure_time: toManilaNaiveIso(now - 60 * 1000), // past time, MUST stay Delayed
        eta: toManilaNaiveIso(now + 50 * 60000),
        trip_status: 'Delayed'
      }
    ]);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });

  await page.goto(`${BASE}/index.html`);

  const rows = page.locator('#schedulesTable tr');
  await expect(rows).toHaveCount(4);

  // Initial statuses: b1 & b2 Departing, b3 Cancelled (never overridden), b4 Delayed (never overridden)
  await expect(page.locator('tr', { hasText: 'M/B Sto. Niño Express' }).locator('.badge')).toHaveText('Departing');
  await expect(page.locator('tr', { hasText: 'M/B Sto. Niño Express' }).locator('.badge')).toHaveClass(/badge-departing/);
  await expect(page.locator('tr', { hasText: 'M/B Laguna Star' }).locator('.badge')).toHaveText('Departing');
  await expect(page.locator('tr', { hasText: 'M/B Lake Voyager' }).locator('.badge')).toHaveText('Cancelled');
  await expect(page.locator('tr', { hasText: 'M/B Talim Dawn' }).locator('.badge')).toHaveText('Delayed');

  // Banner visible with role="status", RTL reveal class, and 1 / 2 counter
  const banner = page.locator('#departingBanner');
  await expect(banner).toBeVisible();
  await expect(banner).toHaveAttribute('role', 'status');
  await expect(page.locator('#departingBannerText')).toContainText('M/B Sto. Niño Express is departing in 1 min: Binangonan Main Port → Talim Island - Bubukal Wharf');
  await expect(page.locator('#departingBannerText')).toHaveClass(/is-revealing/);
  await expect(page.locator('#departingBannerCounter')).toHaveText('1 / 2');

  // Without reloading, wait for t_soon_depart to cross 0s -> transitions to Departed automatically
  await expect(page.locator('tr', { hasText: 'M/B Sto. Niño Express' }).locator('.badge')).toHaveText('Departed', { timeout: 8000 });
  // Banner should now announce only M/B Laguna Star (counter hidden)
  await expect(page.locator('#departingBannerText')).toContainText('M/B Laguna Star is departing in 2 min: Binangonan Main Port → Talim Island - Libtong Landing');
  await expect(page.locator('#departingBannerCounter')).toBeHidden();

  // Search filter re-applies statuses and hides banner when no departing trip matches
  await page.fill('#searchInput', 'Lake Voyager');
  await expect(rows).toHaveCount(1);
  await expect(rows.first().locator('.badge')).toHaveText('Cancelled');
  await expect(banner).toBeHidden();

  // Clear search -> banner reappears
  await page.fill('#searchInput', '');
  await expect(banner).toBeVisible();

  await context.close();
});

test('Feature 2: multiple departing trips rotate every ~4s and respect prefers-reduced-motion', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce'
  });
  const page = await context.newPage();

  const now = Date.now();
  const payload = buildPublicPayload([
    {
      id: 't_rot_1',
      boat_id: 'b1',
      route_id: 'r1',
      departure_time: toManilaNaiveIso(now + 55 * 1000),
      eta: toManilaNaiveIso(now + 45 * 60000),
      trip_status: 'Scheduled'
    },
    {
      id: 't_rot_2',
      boat_id: 'b2',
      route_id: 'r2',
      departure_time: toManilaNaiveIso(now + 100 * 1000),
      eta: toManilaNaiveIso(now + 60 * 60000),
      trip_status: 'Scheduled'
    }
  ]);

  await page.route('**/api/state', (route) => route.abort());
  await page.route('**/api/public/schedules', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) })
  );

  await page.goto(`${BASE}/index.html`);

  const textEl = page.locator('#departingBannerText');
  await expect(textEl).toContainText('M/B Sto. Niño Express is departing in 1 min');
  await expect(page.locator('#departingBannerCounter')).toHaveText('1 / 2');

  // Verify prefers-reduced-motion disables animation
  const animName = await textEl.evaluate((el) => getComputedStyle(el).animationName);
  expect(animName).toBe('none');

  // Wait ~4.5s for rotation to second departing trip
  await expect(textEl).toContainText('M/B Laguna Star is departing in 2 min', { timeout: 6000 });
  await expect(page.locator('#departingBannerCounter')).toHaveText('2 / 2');

  await context.close();
});

test('Feature 3: mobile <= 640px renders stacked cards with labels and zero horizontal scroll', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await context.newPage();

  const now = Date.now();
  const payload = buildPublicPayload([
    {
      id: 't_mob_1',
      boat_id: 'b1',
      route_id: 'r1',
      departure_time: toManilaNaiveIso(now + 80 * 1000),
      eta: toManilaNaiveIso(now + 45 * 60000),
      trip_status: 'Scheduled'
    }
  ]);

  await page.route('**/api/state', (route) => route.abort());
  await page.route('**/api/public/schedules', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) })
  );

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
