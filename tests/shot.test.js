const { test } = require('@playwright/test');

const BASE = 'http://127.0.0.1:5500';

function seedData(userId) {
  const TODAY = '2026-11-30';
  const session = { user_id: userId, role: 'passenger', full_name: 'Marco Alcantara', token: 'mock', expires_at: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString() };
  return {
    users: [{ id: userId, full_name: 'Marco Alcantara', email: 'm@x.local', username: 'm', role: 'passenger', status: 'Active', password_hash: 'x', password_salt: 'x', password: null }],
    passengers: [{ id: 'psg_paid', user_id: userId, full_name: 'Marco Alcantara', weight_kg: 72, qr_code: '{}' }],
    session,
    terminals: [{ id: 't1', name: 'Binangonan Main Port' }, { id: 't2', name: 'Talim Bubukal' }],
    routes: [{ id: 'r1', origin_terminal_id: 't1', destination_terminal_id: 't2', fare: 85 }],
    boats: [{ id: 'b1', name: 'M/B Test', boat_type: 'Normal', passenger_capacity: 45 }],
    trips: [{ id: 'tr1', boat_id: 'b1', route_id: 'r1', departure_time: `${TODAY}T06:30:00`, trip_status: 'Departed', held_reason: null }],
    bookings: [{ id: 'bok', passenger_id: 'psg_paid', trip_id: 'tr1', booking_type: 'Passenger', passenger_count: 1, status: 'Approved', amount_due: 85, cargo_weight_kg: 3, discount_type: 'Adult' }],
    payments: [{ id: 'pay', booking_id: 'bok', status: 'Paid', reference_no: 'REF1' }],
    etickets: [{ id: 'etk', booking_id: 'bok', ticket_no: 'ET-1', passenger_name: 'Marco Alcantara', gcash_ref: 'REF1' }],
    settings: { cargo_rate_per_kg: 2 },
  };
}

test('eticket screenshots', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded' });
  await page.evaluate((d) => {
    for (const [k, v] of Object.entries(d)) { if (k === 'session') continue; localStorage.setItem(k, JSON.stringify(v)); }
    localStorage.setItem('session', JSON.stringify(d.session));
  }, seedData('usr_psg_paid'));
  await page.goto(`${BASE}/passenger/eticket.html?booking_id=bok`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'test-results/eticket-desktop.png', fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'test-results/eticket-390.png', fullPage: true });

  // Also confirm where portal-main actually sits in the DOM.
  const dom = await page.evaluate(() => {
    const pm = document.querySelector('.portal-main');
    const am = document.querySelector('.admin-main');
    const hdr = document.querySelector('.admin-header');
    return {
      portalParent: pm ? pm.parentElement.className : null,
      adminMainChildren: am ? Array.from(am.children).map(c => c.tagName + '.' + (c.className || '').split(' ')[0]) : null,
      headerChildren: hdr ? Array.from(hdr.children).map(c => c.tagName + '.' + (c.className || '').split(' ')[0]).slice(0, 8) : null,
    };
  });
  console.log('DOM:', JSON.stringify(dom, null, 2));
});
