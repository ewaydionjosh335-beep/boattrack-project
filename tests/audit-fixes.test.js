const { test, expect } = require('@playwright/test');

// Regression tests for the cross-module audit fixes:
// sync merge, past-date approval, boarding fare, duplicate booking, SOS
// notifications, PHT bucketing, refunds, bookings review-day filter,
// boarding deep link, and owner/operator notification pages.

const BASE = 'http://127.0.0.1:5500';
const FIXED_NOW = new Date('2026-12-04T18:00:00Z'); // 2026-12-05 02:00 PHT
const TODAY = '2026-12-05';
const YESTERDAY = '2026-12-04';
const TOMORROW = '2026-12-06';
const FAR_FUTURE = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

test.use({ timezoneId: 'UTC' });

const ADMIN = { id: 'usr_admin_t', full_name: 'Admin Test', role: 'administrator', status: 'Active' };
const MANAGER = { id: 'usr_mgr_t', full_name: 'Manager Test', role: 'port_manager', status: 'Active' };
const RECEPTIONIST = { id: 'usr_rec_t', full_name: 'Recep Test', role: 'receptionist', status: 'Active' };
const PASSENGER = { id: 'usr_pax_t', full_name: 'Passenger Test', role: 'passenger', status: 'Active' };
const OWNER = { id: 'usr_own_t', full_name: 'Owner Test', role: 'boat_owner', status: 'Active' };
const OPERATOR = { id: 'usr_op_t', full_name: 'Operator Test', role: 'boat_operator', status: 'Active' };

const BOAT = {
  id: 'b1', name: 'M/B Test One', owner_id: 'usr_other', operator_id: 'usr_other',
  boat_type: 'Normal', registration_status: 'Verified', passenger_capacity: 40,
  cargo_capacity: 500, max_load_kg: 3000, boat_status: 'Active', created_at: FIXED_NOW.toISOString(),
};
const TERMINALS = [
  { id: 'term_1', name: 'Port Origin', location: 'A' },
  { id: 'term_2', name: 'Port Destination', location: 'B' },
];
const ROUTES = [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 }];

function baseState(user) {
  return {
    users: [
      user,
      { id: 'usr_other', full_name: 'Other User', role: 'boat_owner', status: 'Active' },
    ],
    session: {
      user_id: user.id,
      role: user.role,
      full_name: user.full_name,
      token: 'mock_token',
      expires_at: FAR_FUTURE,
    },
    passengers: [],
    boats: [],
    boat_documents: [],
    terminals: [],
    routes: [],
    trips: [],
    manifests: [],
    payments: [],
    bookings: [],
    etickets: [],
    gps_logs: [],
    alerts: [],
    settings: { discount_rate_senior: 20, discount_rate_pwd: 20, discount_rate_student: 20, cargo_rate_per_kg: 2 },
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
    seeded: true,
  };
}

async function seedAndGoto(page, path, state) {
  await page.clock.install({ time: FIXED_NOW });
  await page.route('**/api/state', (route) => route.abort());
  await page.context().addInitScript((d) => {
    if (localStorage.getItem('__test_seeded')) return;
    for (const [k, v] of Object.entries(d)) {
      localStorage.setItem(k, JSON.stringify(v));
    }
    localStorage.setItem('__test_seeded', '1');
  }, state);

  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(900);
}

// --- 1. server sync: per-record merge ---------------------------------------
function memoryServer(initial = {}) {
  const store = { ...initial };
  const handler = async (route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(store) });
    }
    if (req.method() === 'PUT') {
      const body = req.postDataJSON();
      store[body.key] = body.value;
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    }
    return route.abort();
  };
  return { store, handler };
}

async function openDevice(browser, handler) {
  const context = await browser.newContext({ timezoneId: 'UTC' });
  await context.addInitScript((exp) => {
    if (!localStorage.getItem('session')) {
      localStorage.setItem('session', JSON.stringify({
        user_id: 'usr_admin_t',
        role: 'administrator',
        full_name: 'Admin Test',
        token: 'mock_token',
        expires_at: exp,
      }));
    }
  }, FAR_FUTURE);
  await context.route('**/api/state', handler);
  const page = await context.newPage();
  await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(700);
  return { context, page };
}

test('sync keeps both devices edits when they change different records', async ({ browser }) => {
  const { store, handler } = memoryServer({
    seeded: JSON.stringify(true),
    bookings: JSON.stringify([
      { id: 'bok_a', status: 'Reviewing', note: 'v1' },
      { id: 'bok_b', status: 'Reviewing', note: 'v1' },
    ]),
  });
  const d1 = await openDevice(browser, handler);
  const d2 = await openDevice(browser, handler);

  await expect.poll(async () => d1.page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    return (api._get('bookings') || []).length;
  })).toBe(2);

  await Promise.all([
    d1.page.evaluate(async () => {
      const { api } = await import('/js/api.js');
      const list = api._get('bookings');
      list[0].note = 'edited-device-1';
      api._set('bookings', list);
    }),
    d2.page.evaluate(async () => {
      const { api } = await import('/js/api.js');
      const list = api._get('bookings');
      list[1].note = 'edited-device-2';
      api._set('bookings', list);
    }),
  ]);

  await expect.poll(() => {
    const list = JSON.parse(store.bookings || '[]');
    return list.map(b => b.note).join(',');
  }, { timeout: 6000 }).toBe('edited-device-1,edited-device-2');

  await d1.context.close();
  await d2.context.close();
});

test('sync does not resurrect a record deleted by another device', async ({ browser }) => {
  const { store, handler } = memoryServer({
    seeded: JSON.stringify(true),
    bookings: JSON.stringify([
      { id: 'bok_a', status: 'Reviewing', note: 'v1' },
      { id: 'bok_b', status: 'Reviewing', note: 'v1' },
    ]),
  });
  const d1 = await openDevice(browser, handler);
  const d2 = await openDevice(browser, handler);

  await expect.poll(async () => d2.page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    return (api._get('bookings') || []).length;
  })).toBe(2);

  // Device 1 deletes B and the deletion reaches the server.
  await d1.page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    api._set('bookings', api._get('bookings').filter(b => b.id !== 'bok_b'));
  });
  await expect.poll(() => JSON.parse(store.bookings || '[]').map(b => b.id).join(','))
    .toBe('bok_a');

  // Device 2 still has the old copy of B but edits A; B must stay deleted.
  await d2.page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const list = api._get('bookings');
    list[0].note = 'edited-after-delete';
    api._set('bookings', list);
  });
  await expect.poll(() => {
    const list = JSON.parse(store.bookings || '[]');
    return list.map(b => `${b.id}:${b.note}`).join(',');
  }, { timeout: 6000 }).toBe('bok_a:edited-after-delete');

  await d1.context.close();
  await d2.context.close();
});

// --- 3. past-date departure approval must stay view-only ---------------------
function approvalState() {
  const state = baseState(MANAGER);
  state.boats = [BOAT];
  state.terminals = TERMINALS;
  state.routes = ROUTES;
  state.trips = [
    { id: 'trp_past', boat_id: 'b1', route_id: 'rte_1', departure_time: `${YESTERDAY}T06:30:00`, trip_status: 'Scheduled', required_passengers: 10 },
    { id: 'trp_today', boat_id: 'b1', route_id: 'rte_1', departure_time: `${TODAY}T06:30:00`, trip_status: 'Scheduled', required_passengers: 10 },
  ];
  return state;
}

test('past-trip deep link cannot open the approval modal', async ({ page }) => {
  await seedAndGoto(page, '/manager/departure-approval.html?trip=trp_past', approvalState());
  await expect(page.locator('#approvalModal')).toBeHidden();
});

test("today's trip deep link still opens the approval modal", async ({ page }) => {
  await seedAndGoto(page, '/manager/departure-approval.html?trip=trp_today', approvalState());
  await expect(page.locator('#approvalModal')).toBeVisible();
  await expect(page.locator('#recordApprovalBtn')).toBeEnabled();
});

// --- 4 + 11. boarding: unpaid booking must pay, deep link fills the select --
function boardingState({ paid = false } = {}) {
  const state = baseState(RECEPTIONIST);
  state.passengers = [{ id: 'psg_1', full_name: 'Rider One', weight_kg: 60 }];
  state.boats = [BOAT];
  state.terminals = TERMINALS;
  state.routes = ROUTES;
  state.trips = [
    { id: 'trp_1', boat_id: 'b1', route_id: 'rte_1', departure_time: `${TODAY}T06:30:00`, trip_status: 'Scheduled', required_passengers: 10 },
  ];
  state.bookings = [
    { id: 'bok_1', passenger_id: 'psg_1', trip_id: 'trp_1', booking_type: 'Passenger', passenger_count: 1, status: paid ? 'Paid' : 'Approved', amount_due: 85, created_at: FIXED_NOW.toISOString() },
  ];
  state.payments = paid
    ? [{ id: 'pay_1', booking_id: 'bok_1', method: 'GCash', amount: 85, status: 'Paid', created_at: FIXED_NOW.toISOString() }]
    : [];
  return state;
}

async function boardToPaymentStep(page) {
  await page.locator('#toStep2Btn').click();
  await page.getByRole('button', { name: /Next: Boat Assignment/ }).click();
  await page.locator('#tripAssignmentSelect').selectOption('trp_1');
  await expect(page.locator('#toStep4Btn')).toBeEnabled();
  await page.locator('#toStep4Btn').click();
  await page.getByRole('button', { name: /Next: Payment/ }).click();
}

test('boarding deep link selects the passenger in the dropdown', async ({ page }) => {
  await seedAndGoto(page, '/receptionist/boarding.html?passenger_id=psg_1', boardingState());
  await expect(page.locator('#passengerSelect')).toHaveValue('psg_1');
  await expect(page.locator('#selectedPassengerCard')).toBeVisible();
});

test('approved but unpaid booking goes through payment instead of being waived', async ({ page }) => {
  await seedAndGoto(page, '/receptionist/boarding.html?passenger_id=psg_1', boardingState());
  await boardToPaymentStep(page);
  await expect(page.locator('#paymentSection')).toBeVisible();
  await expect(page.locator('#privateBookingNotice')).toBeHidden();
  await expect(page.locator('#summaryTotalFare')).toHaveText('₱85.00');
});

test('paid booking still gets the waiver', async ({ page }) => {
  await seedAndGoto(page, '/receptionist/boarding.html?passenger_id=psg_1', boardingState({ paid: true }));
  await boardToPaymentStep(page);
  await expect(page.locator('#privateBookingNotice')).toBeVisible();
  await expect(page.locator('#privateBookingNotice')).toContainText('Payment is waived');
  await expect(page.locator('#paymentSection')).toBeHidden();
});

// --- 5. duplicate booking guard covers Paid --------------------------------
test('duplicate booking guard treats Paid as an open booking', async ({ page }) => {
  const state = baseState(PASSENGER);
  state.boats = [BOAT];
  state.terminals = TERMINALS;
  state.routes = ROUTES;
  state.trips = [
    { id: 'trp_future', boat_id: 'b1', route_id: 'rte_1', departure_time: `${TOMORROW}T06:30:00`, trip_status: 'Scheduled', required_passengers: 10 },
  ];
  state.bookings = [
    { id: 'bok_paid', passenger_id: 'psg_1', trip_id: 'trp_future', booking_type: 'Passenger', status: 'Paid', passenger_count: 1, amount_due: 85 },
  ];
  await seedAndGoto(page, '/login.html', state);

  const result = await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    try {
      await api.bookings.create({ passenger_id: 'psg_1', trip_id: 'trp_future', booking_type: 'Passenger' });
      return 'created';
    } catch (err) {
      return err.message;
    }
  });
  expect(result).toContain('open booking');
});

// --- 6. SOS / notifications -------------------------------------------------
function sosState() {
  const state = baseState(PASSENGER);
  state.passengers = [{ id: 'psg_1', full_name: 'Rider One', user_id: PASSENGER.id, weight_kg: 60 }];
  state.boats = [BOAT];
  state.terminals = TERMINALS;
  state.routes = ROUTES;
  state.trips = [
    { id: 'trp_dep', boat_id: 'b1', route_id: 'rte_1', departure_time: `${TODAY}T05:00:00`, trip_status: 'Departed', required_passengers: 10 },
  ];
  state.manifests = [
    { id: 'man_1', trip_id: 'trp_dep', passenger_id: 'psg_1', ticket_no: 'T1', fare: 85, baggage_weight_kg: 0 },
  ];
  return state;
}

test('passenger SOS creates the alert without an admin-only broadcast', async ({ page }) => {
  await seedAndGoto(page, '/passenger/sos.html', sosState());
  await page.locator('#sosActionBtn').click();
  await page.locator('#confirmModal').click();
  await page.waitForTimeout(500);

  const data = await page.evaluate(() => ({
    alerts: JSON.parse(localStorage.getItem('alerts') || '[]'),
    notifications: JSON.parse(localStorage.getItem('notifications') || '[]'),
  }));
  expect(data.alerts.filter(a => a.status === 'Open')).toHaveLength(1);
  expect(data.notifications.filter(n => (n.link || '').includes('/admin/'))).toHaveLength(0);
});

test('passenger notifications ignore broadcasts aimed at staff pages', async ({ page }) => {
  const state = baseState(PASSENGER);
  state.notifications = [
    { id: 'n_own', user_id: PASSENGER.id, type: 'Trip', message: 'Own notice visible', is_read: false, created_at: FIXED_NOW.toISOString() },
    { id: 'n_broadcast', user_id: null, type: 'SOS', message: 'Staff-only broadcast', link: '/admin/sos-alerts.html', is_read: false, created_at: FIXED_NOW.toISOString() },
  ];
  await seedAndGoto(page, '/passenger/notifications.html', state);
  await expect(page.getByText('Own notice visible')).toBeVisible();
  await expect(page.getByText('Staff-only broadcast')).toHaveCount(0);
});

test('owner and operator portals expose their notifications', async ({ browser }) => {
  const ownerState = baseState(OWNER);
  ownerState.notifications = [
    { id: 'n_owner', user_id: OWNER.id, type: 'Boat', message: 'Your boat was verified', link: '/owner/my-boats.html', is_read: false, created_at: FIXED_NOW.toISOString() },
  ];
  const opState = baseState(OPERATOR);
  opState.notifications = [
    { id: 'n_op', user_id: OPERATOR.id, type: 'Trip', message: 'Trip placed on hold', link: '/operator/trips.html', is_read: false, created_at: FIXED_NOW.toISOString() },
  ];

  const ownerContext = await browser.newContext({ timezoneId: 'UTC' });
  const ownerPage = await ownerContext.newPage();
  await seedAndGoto(ownerPage, '/owner/notifications.html', ownerState);
  await expect(ownerPage.getByText('Your boat was verified')).toBeVisible();
  await expect(ownerPage.locator('.sidebar-menu a[data-page="notifications"]')).toHaveCount(1);

  const opContext = await browser.newContext({ timezoneId: 'UTC' });
  const opPage = await opContext.newPage();
  await seedAndGoto(opPage, '/operator/notifications.html', opState);
  await expect(opPage.getByText('Trip placed on hold')).toBeVisible();
  await expect(opPage.locator('.sidebar-menu a[data-page="notifications"]')).toHaveCount(1);

  await ownerContext.close();
  await opContext.close();
});

// --- 7. PHT bucketing for naive timestamps ----------------------------------
test('localDateStr treats naive departure times as PHT on non-PHT devices', async ({ page }) => {
  await page.clock.install({ time: FIXED_NOW });
  await page.route('**/api/state', (route) => route.abort());
  await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded', timeout: 30000 });

  const result = await page.evaluate(async () => {
    const { ui } = await import('/js/ui.js');
    return {
      late: ui.localDateStr('2026-12-05T16:30:00'),
      lastMinute: ui.localDateStr('2026-12-05T23:59:00'),
      midnight: ui.localDateStr('2026-12-05T00:00:00'),
      utc: ui.localDateStr('2026-12-04T18:00:00Z'),
    };
  });
  expect(result.late).toBe('2026-12-05');
  expect(result.lastMinute).toBe('2026-12-05');
  expect(result.midnight).toBe('2026-12-05');
  expect(result.utc).toBe('2026-12-05');
});

// --- 9. cancelling a paid booking refunds its payment ------------------------
test('cancelling an effectively paid booking marks the payment refunded', async ({ page }) => {
  const state = baseState(PASSENGER);
  state.bookings = [
    { id: 'bok_1', passenger_id: 'psg_1', trip_id: 'trp_1', booking_type: 'Passenger', status: 'Approved', passenger_count: 1, amount_due: 85 },
  ];
  state.payments = [
    { id: 'pay_1', booking_id: 'bok_1', method: 'GCash', amount: 85, status: 'Paid', created_at: FIXED_NOW.toISOString() },
  ];
  await seedAndGoto(page, '/login.html', state);

  const result = await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    await api.bookings.updateStatus('bok_1', 'Cancelled');
    const payments = api._get('payments') || [];
    const booking = (api._get('bookings') || []).find(b => b.id === 'bok_1');
    return { paymentStatus: payments[0].status, bookingStatus: booking.status, amount: payments[0].amount };
  });
  expect(result.bookingStatus).toBe('Cancelled');
  expect(result.paymentStatus).toBe('Refunded');
  expect(result.amount).toBe(85);
});

// --- 10. admin bookings groups by review day --------------------------------
test('bookings approved today stay visible even when created earlier', async ({ page }) => {
  const state = baseState(ADMIN);
  state.passengers = [{ id: 'psg_1', full_name: 'Ana Cruz' }];
  state.bookings = [
    { id: 'bok_reviewed_today', passenger_id: 'psg_1', trip_id: 'trp_x', booking_type: 'Passenger', passenger_count: 1, status: 'Approved', amount_due: 85, created_at: '2026-11-01T02:00:00Z', reviewed_at: `${TODAY}T03:00:00Z` },
    { id: 'bok_created_yesterday', passenger_id: 'psg_1', trip_id: 'trp_x', booking_type: 'Passenger', passenger_count: 1, status: 'Approved', amount_due: 85, created_at: `${YESTERDAY}T08:00:00` },
  ];
  await seedAndGoto(page, '/admin/bookings.html', state);

  const dateFilter = page.locator('#dateFilter');
  await expect(dateFilter).toHaveValue(TODAY);
  const rows = page.locator('#bookingsTableBody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('bok_reviewed_today');

  await dateFilter.fill(YESTERDAY);
  await dateFilter.dispatchEvent('change');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('bok_created_yesterday');
});
