const { test, expect } = require('@playwright/test');

const BASE = 'http://127.0.0.1:5500';
const FAR_FUTURE = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

test('PWA manifest, service worker, favicon, and icon pack all return 200 OK', async ({ request }) => {
  const favIco = await request.get(`${BASE}/favicon.ico`);
  expect(favIco.status()).toBe(200);
  expect(favIco.headers()['content-type']).toContain('image/png');

  const manifestRes = await request.get(`${BASE}/manifest.webmanifest`);
  expect(manifestRes.status()).toBe(200);
  expect(manifestRes.headers()['content-type']).toContain('application/manifest+json');
  const manifest = await manifestRes.json();
  expect(manifest.short_name).toBe('BoatTrack');
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.length).toBeGreaterThanOrEqual(2);

  const swRes = await request.get(`${BASE}/sw.js`);
  expect(swRes.status()).toBe(200);

  for (const iconPath of ['/assets/favicon-32.png', '/assets/apple-touch-icon.png', '/assets/icon-192.png', '/assets/icon-512.png']) {
    const res = await request.get(`${BASE}${iconPath}`);
    expect(res.status(), `${iconPath} should return 200`).toBe(200);
    expect(res.headers()['content-type']).toContain('image/png');
  }
});

test('QR generator, jsQR scanner, and html2canvas work with external CDNs blocked', async ({ page }) => {
  const blockedCdnRequests = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.includes('cdn.jsdelivr.net') || url.includes('unpkg.com') || url.includes('cdnjs.cloudflare.com')) {
      blockedCdnRequests.push(url);
      return route.abort();
    }
    return route.continue();
  });
  await page.route('**/api/state', (route) => route.abort());

  // Regular website browser: Install App button is visible and opens guide modal when no native prompt is active
  await page.goto(`${BASE}/index.html`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#installAppBtn')).toBeVisible();
  await page.locator('#installAppBtn').click();
  await expect(page.locator('#pwaInstallGuideModal')).toBeVisible();
  await page.locator('#okPwaGuideBtn').click();
  await expect(page.locator('#pwaInstallGuideModal')).toBeHidden();

  // Installed standalone PWA mode: Install App button must be hidden
  const standaloneCtx = await page.context().browser().newContext();
  const standalonePage = await standaloneCtx.newPage();
  await standalonePage.addInitScript(() => {
    const origMatchMedia = window.matchMedia.bind(window);
    window.matchMedia = (q) => q.includes('display-mode: standalone')
      ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} }
      : origMatchMedia(q);
  });
  await standalonePage.goto(`${BASE}/index.html`, { waitUntil: 'domcontentloaded' });
  await expect(standalonePage.locator('#installAppBtn')).toBeHidden();
  await standaloneCtx.close();

  await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded' });
  expect(await page.evaluate(() => typeof window.QRCode)).toBe('function');

  // Set receptionist session to check boarding.html (QRCode + jsQR)
  await page.evaluate((exp) => {
    localStorage.setItem('users', JSON.stringify([
      { id: 'usr_rec', full_name: 'Rec', role: 'receptionist', status: 'Active' },
      { id: 'usr_pax', full_name: 'Pax', role: 'passenger', status: 'Active' },
    ]));
    localStorage.setItem('seeded', 'true');
    localStorage.setItem('session', JSON.stringify({
      user_id: 'usr_rec', role: 'receptionist', full_name: 'Rec', token: 'mock', expires_at: exp,
    }));
  }, FAR_FUTURE);

  await page.goto(`${BASE}/receptionist/boarding.html`, { waitUntil: 'domcontentloaded' });
  const boardingGlobals = await page.evaluate(() => ({
    QRCode: typeof window.QRCode,
    jsQR: typeof window.jsQR,
    hasFavicon: Boolean(document.head.querySelector('link[rel="icon"]')),
    hasManifest: Boolean(document.head.querySelector('link[rel="manifest"]')),
  }));
  expect(boardingGlobals.QRCode).toBe('function');
  expect(boardingGlobals.jsQR).toBe('function');
  expect(boardingGlobals.hasFavicon).toBe(true);
  expect(boardingGlobals.hasManifest).toBe(true);

  // Switch to passenger session to check eticket.html (QRCode + html2canvas)
  await page.evaluate((exp) => {
    localStorage.setItem('session', JSON.stringify({
      user_id: 'usr_pax', role: 'passenger', full_name: 'Pax', token: 'mock', expires_at: exp,
    }));
  }, FAR_FUTURE);

  await page.goto(`${BASE}/passenger/eticket.html`, { waitUntil: 'domcontentloaded' });
  const eticketGlobals = await page.evaluate(() => ({
    QRCode: typeof window.QRCode,
    html2canvas: typeof window.html2canvas,
  }));
  expect(eticketGlobals.QRCode).toBe('function');
  expect(eticketGlobals.html2canvas).toBe('function');

  expect(blockedCdnRequests).toEqual([]);
});
