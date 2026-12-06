// Runtime page sweep: load every module page as its role and capture JS errors.
const { chromium } = require('playwright');

const BASE = 'http://127.0.0.1:5500';
const FAR_FUTURE = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

const ROLES = {
  administrator: { dir: '/admin', user: 'usr_admin' },
  port_manager: { dir: '/manager', user: 'usr_mgr' },
  receptionist: { dir: '/receptionist', user: 'usr_rec' },
  boat_owner: { dir: '/owner', user: 'usr_owner1' },
  boat_operator: { dir: '/operator', user: 'usr_oper1' },
  crew: { dir: '/crew', user: 'usr_crew1' },
  passenger: { dir: '/passenger', user: 'usr_psg1' },
};

const PAGES = {
  administrator: ['dashboard', 'accounts', 'boat-verification', 'crew-verification', 'bookings', 'manifests', 'routes-fares', 'terminals', 'sos-alerts', 'dev-tools'],
  port_manager: ['dashboard', 'trip-schedule', 'departure-approval', 'monitoring', 'payments', 'risk-assessment', 'weather', 'profile'],
  receptionist: ['dashboard', 'boarding', 'booking-review', 'manifests', 'register-guest', 'remittance', 'profile'],
  boat_owner: ['dashboard', 'my-boats', 'register-boat', 'boat-details?id=boat_1', 'crew-list', 'notifications', 'profile'],
  boat_operator: ['dashboard', 'my-boats', 'crew-list', 'crew-applications', 'crew-attendance', 'trips', 'notifications', 'profile'],
  crew: ['dashboard', 'my-trips', 'passenger-list', 'inspections', 'sos', 'profile'],
  passenger: ['dashboard', 'schedules', 'book-trip', 'my-bookings', 'my-trips', 'eticket', 'my-qr', 'notifications', 'payment', 'sos', 'profile'],
};

async function main() {
  const browser = await chromium.launch();
  const report = [];
  for (const [role, info] of Object.entries(ROLES)) {
    const context = await browser.newContext();
    const page = await context.newPage();
    // Seed fully through the app's own path, then impersonate the role.
    await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(1200);
    await page.evaluate(({ user, role, expires }) => {
      const u = (JSON.parse(localStorage.getItem('users') || '[]')).find(x => x.id === user);
      localStorage.setItem('session', JSON.stringify({
        token: 'sweep_token', user_id: user, role, full_name: u ? u.full_name : role, expires_at: expires,
      }));
    }, { user: info.user, role, expires: FAR_FUTURE });

    for (const pg of PAGES[role]) {
      const issues = [];
      page.on('pageerror', e => issues.push('PAGEERROR: ' + e.message));
      page.on('console', m => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) issues.push('CONSOLE: ' + m.text().slice(0, 200)); });
      const url = `${BASE}${info.dir}/${pg}`;
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForTimeout(800);
        const finalUrl = page.url();
        if (!finalUrl.startsWith(`${BASE}${info.dir}/`)) {
          issues.push(`REDIRECTED to ${finalUrl.replace(BASE, '')}`);
        }
      } catch (e) {
        issues.push('GOTO: ' + e.message.split('\n')[0]);
      }
      if (issues.length) report.push({ role, page: pg, issues });
      await page.removeAllListeners('pageerror');
      await page.removeAllListeners('console');
    }
    await context.close();
  }
  await browser.close();

  console.log(`=== RUNTIME PAGE SWEEP: ${report.length} pages with issues ===`);
  for (const r of report) {
    console.log(`\n[${r.role}] ${r.page}`);
    r.issues.forEach(i => console.log('  ' + i));
  }
  if (!report.length) console.log('No JS errors on any module page.');
}
main().catch(e => { console.error(e); process.exit(1); });
