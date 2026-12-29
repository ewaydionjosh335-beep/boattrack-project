const { test, expect } = require('@playwright/test');

const BASE = 'http://127.0.0.1:5500';
const FAR_FUTURE = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
const FUTURE_DEP = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
const NOW_ISO = new Date().toISOString();

// Minimal valid 1x1 PNG buffer for receipt upload tests
const TINY_PNG_BUF = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

const USERS = [
  { id: 'usr_admin', full_name: 'Administrator', email: 'admin@boat.test', username: 'admin', role: 'administrator', status: 'Active' },
  { id: 'usr_rec', full_name: 'Carla Bautista', email: 'rec@boat.test', username: 'reception', role: 'receptionist', status: 'Active' },
  { id: 'usr_pax', full_name: 'Juan Dela Cruz', email: 'juandc@boat.test', username: 'juandc', contact: '09185541029', role: 'passenger', status: 'Active' },
];

function makeSession(userId) {
  const u = USERS.find((x) => x.id === userId);
  return { user_id: userId, role: u.role, full_name: u.full_name, token: 'mock_tok', expires_at: FAR_FUTURE };
}

function makeState(userId, overrides = {}) {
  return {
    users: USERS,
    session: userId ? makeSession(userId) : null,
    passengers: [{ id: 'psg_1', user_id: 'usr_pax', full_name: 'Juan Dela Cruz', weight_kg: 65 }],
    boats: [
      { id: 'b1', name: 'M/B Laguna Star', boat_type: 'Normal', passenger_capacity: 30, cargo_capacity: 500, max_load_kg: 2500, registration_status: 'Verified', boat_status: 'Active' },
    ],
    boat_documents: [],
    terminals: [
      { id: 'term_1', name: 'Binangonan Port', location: 'Binangonan', coast_guard_personnel: 'PO1 Cruz', lat: 14.4619, lng: 121.1914 },
      { id: 'term_2', name: 'Talim Bubukal', location: 'Talim', coast_guard_personnel: 'PO2 Reyes', lat: 14.3633, lng: 121.2198 },
    ],
    routes: [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 50 }],
    trips: [
      { id: 'trp_1', boat_id: 'b1', route_id: 'rte_1', departure_time: FUTURE_DEP, eta: FUTURE_DEP, trip_status: 'Scheduled', required_passengers: 10 },
    ],
    manifests: [],
    bookings: [
      { id: 'bk_1', trip_id: 'trp_1', passenger_id: 'psg_1', booking_type: 'Passenger', passenger_count: 3, amount_due: 150, status: 'Approved', created_at: NOW_ISO },
    ],
    payments: [],
    etickets: [],
    gps_logs: [],
    alerts: [],
    settings: { discount_rate_senior: 20, discount_rate_pwd: 20, discount_rate_student: 20, cargo_rate_per_kg: 2, gcash_account_name: 'BOATTRACK BINANGONAN PORT', gcash_account_number: '0917-845-2210' },
    crew_applications: [],
    crew_members: [],
    crew_attendance: [],
    remittances: [],
    notifications: [],
    inspections: [],
    weather_records: [],
    risk_scans: [],
    departure_approvals: [],
    audit_logs: [],
    password_reset_requests: [],
    seeded: true,
    ...overrides,
  };
}

async function isolateBackend(page) {
  await page.route('**/api/state', (route) => route.abort());
  await page.route('**/api/auth/forgot-password', (route) => route.abort());
  await page.route('**/api/auth/admin-reset-password', (route) => route.abort());
}

test('GCash receipt upload -> Receptionist verification -> Official E-Ticket issued', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await isolateBackend(page);

  await page.addInitScript((s) => {
    if (!sessionStorage.getItem('__gcash_seeded')) {
      localStorage.clear();
      for (const [k, v] of Object.entries(s)) {
        if (v !== null) localStorage.setItem(k, JSON.stringify(v));
      }
      sessionStorage.setItem('__gcash_seeded', '1');
    }
  }, makeState('usr_pax'));

  // 1. Passenger opens payment page, enters Ref No. and uploads GCash screenshot
  await page.goto(`${BASE}/passenger/payment.html?booking_id=bk_1`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#portAccountNumber')).toHaveText('0917-845-2210');
  await expect(page.locator('#qrAmountDue')).toHaveText('₱150.00');

  await page.fill('#gcashRefNo', '4029 8812 34912');
  await page.setInputFiles('#receiptFileInput', {
    name: 'gcash_receipt.png',
    mimeType: 'image/png',
    buffer: TINY_PNG_BUF,
  });
  await expect(page.locator('#receiptPreviewArea')).toBeVisible();
  await page.locator('#submitProofBtn').click();

  await expect(page.locator('#pendingProofPanel')).toBeVisible();
  await expect(page.locator('#pendingProofDetails')).toContainText('4029881234912');

  // 2. Passenger My Bookings shows Verify GCash + View Proof
  await page.goto(`${BASE}/passenger/my-bookings.html`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#bookingsTableBody')).toContainText('Verify GCash');
  await expect(page.locator('#bookingsTableBody')).toContainText('View Proof');

  // 3. Switch to Receptionist -> Booking Review -> PendingPayment filter -> Verify & Issue E-Ticket
  await page.evaluate((recSess) => {
    localStorage.setItem('session', JSON.stringify(recSess));
  }, makeSession('usr_rec'));

  await page.goto(`${BASE}/receptionist/booking-review.html`, { waitUntil: 'domcontentloaded' });
  await page.selectOption('#statusFilter', 'PendingPayment');
  await expect(page.locator('#bookingsBody')).toContainText('Juan Dela Cruz');
  await expect(page.locator('#bookingsBody')).toContainText('4029881234912');

  await page.locator('#bookingsBody .review-btn').first().click();
  await expect(page.locator('#gcashProofSection')).toBeVisible();
  await expect(page.locator('#gcashProofSection img.gcash-receipt-img')).toBeVisible();

  // Fix #2: Full-size receipt opens in-page lightbox modal (never blocked data: URL tab)
  await page.locator('#openReceiptTextBtn').click();
  await expect(page.locator('#receiptLightboxModal')).toBeVisible();
  await expect(page.locator('#receiptLightboxImg')).toBeVisible();
  await page.locator('#closeReceiptLightboxBtn').click();
  await expect(page.locator('#receiptLightboxModal')).toBeHidden();

  await page.locator('#verifyProofBtn').click();
  await expect(page.locator('#drawerBackdrop')).toBeHidden();

  const stored = await page.evaluate(() => ({
    bookings: JSON.parse(localStorage.getItem('bookings') || '[]'),
    payments: JSON.parse(localStorage.getItem('payments') || '[]'),
    etickets: JSON.parse(localStorage.getItem('etickets') || '[]'),
    audit_logs: JSON.parse(localStorage.getItem('audit_logs') || '[]'),
  }));
  expect(stored.bookings[0].status).toBe('Paid');
  expect(stored.payments[0].status).toBe('Paid');
  expect(stored.etickets.length).toBe(1);
  expect(stored.etickets[0].gcash_ref).toBe('4029881234912');
  expect(stored.audit_logs.some((l) => l.action === 'VERIFY_PAYMENT')).toBe(true);
  expect(errors).toEqual([]);
});

test('Forgot Password request flows to Admin Accounts queue and issues temporary password', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await isolateBackend(page);

  await page.addInitScript((s) => {
    if (!sessionStorage.getItem('__forgot_seeded')) {
      localStorage.clear();
      for (const [k, v] of Object.entries(s)) {
        if (v !== null) localStorage.setItem(k, JSON.stringify(v));
      }
      sessionStorage.setItem('__forgot_seeded', '1');
    }
  }, makeState(null));

  // 1. User submits Forgot Password request on login.html
  await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded' });
  await page.locator('#openForgotPassBtn').click();
  await expect(page.locator('#forgotPasswordModal')).toBeVisible();
  await page.fill('#forgotIdentifier', 'juandc@boat.test');
  await page.fill('#forgotNote', '0918-554-1029 — Lost old password');
  await page.locator('#submitForgotBtn').click();

  await expect(page.locator('#forgotSuccess')).toBeVisible();
  await expect(page.locator('#forgotSuccess')).toContainText('Port Administrator');

  // 2. Admin opens Accounts -> sees pending reset request -> clicks Issue Temp Password
  await page.evaluate((adminSess) => {
    localStorage.setItem('session', JSON.stringify(adminSess));
  }, makeSession('usr_admin'));

  await page.goto(`${BASE}/admin/accounts.html`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#resetRequestsCard')).toBeVisible();
  await expect(page.locator('#resetRequestsBody')).toContainText('Juan Dela Cruz');
  await expect(page.locator('#resetRequestsBody')).toContainText('Lost old password');

  await page.locator('#resetRequestsBody button[data-reset-action="issue"]').first().click();
  await expect(page.locator('#issuedTempPassBanner')).toBeVisible();
  const tempCode = (await page.locator('#issuedTempCode').textContent()).trim();
  expect(tempCode).toMatch(/^BT-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

  const stored = await page.evaluate(() => ({
    users: JSON.parse(localStorage.getItem('users') || '[]'),
    reqs: JSON.parse(localStorage.getItem('password_reset_requests') || '[]'),
    audit_logs: JSON.parse(localStorage.getItem('audit_logs') || '[]'),
  }));
  const pax = stored.users.find((u) => u.id === 'usr_pax');
  expect(pax.must_change_password).toBe(true);
  expect(stored.reqs[0].status).toBe('Completed');
  expect(stored.audit_logs.some((l) => l.action === 'PASSWORD_RESET_ISSUED')).toBe(true);
  expect(errors).toEqual([]);
});
