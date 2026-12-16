const { test, expect } = require('@playwright/test');

const BASE = 'http://127.0.0.1:5500';
const UTC_NIGHT_PHT_DEC5 = new Date('2026-12-04T18:00:00Z'); // 2026-12-05 02:00 PHT
const FAR_FUTURE = new Date(UTC_NIGHT_PHT_DEC5.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString();

function createSession(user) {
  return {
    user_id: user.id,
    role: user.role,
    full_name: user.full_name,
    token: 'test_token_' + user.id,
    expires_at: FAR_FUTURE,
  };
}

function emptyState(user, extraUsers = []) {
  return {
    users: [user, ...extraUsers],
    session: createSession(user),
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
    settings: {
      discount_rate_senior: 20,
      discount_rate_pwd: 20,
      discount_rate_student: 20,
      cargo_rate_per_kg: 2,
    },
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
    payment_gateway: [],
    seeded: true,
  };
}

async function seedPage(page, path, state, fixedTime = null) {
  if (fixedTime) {
    await page.clock.install({ time: fixedTime });
  }
  await page.route('**/api/state', (route) => route.abort());
  await page.context().addInitScript((d) => {
    if (localStorage.getItem('__test_seeded')) return;
    localStorage.clear();
    for (const [k, v] of Object.entries(d)) {
      localStorage.setItem(k, JSON.stringify(v));
    }
    localStorage.setItem('__test_seeded', '1');
  }, state);
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
}

test.describe('UTC browser PHT date tests', () => {
  test.use({ timezoneId: 'UTC' });

  test('Medium 11a: admin/common.js uiLocalDateStr and api.js ticket/eticket generators use PHT consistently', async ({ page }) => {
    const admin = { id: 'usr_admin', full_name: 'Admin User', role: 'administrator', status: 'Active' };
    await seedPage(page, '/admin/dashboard.html', emptyState(admin), UTC_NIGHT_PHT_DEC5);

    const res = await page.evaluate(async () => {
      const { uiLocalDateStr } = await import('/admin/common.js');
      const { api } = await import('/js/api.js');
      const rem = await api.remittances.create({ boat_id: 'boat_1', total_amount: 100 });
      return {
        commonNaiveEvening: uiLocalDateStr('2026-12-05T20:00:00'),
        ticketNo: api.generateTicketNo(),
        eticketNo: api.generateEticketNo(),
        remittanceDate: rem.date,
      };
    });

    expect(res.commonNaiveEvening).toBe('2026-12-05');
    expect(res.ticketNo).toMatch(/^BT-20261205-/);
    expect(res.eticketNo).toMatch(/^ET-20261205-/);
    expect(res.remittanceDate).toBe('2026-12-05');
  });

  test('Medium 11b: boarding & booking-review bucket UTC ISO departure timestamps into PHT day', async ({ page }) => {
    const rec = { id: 'usr_rec', full_name: 'Rec User', role: 'receptionist', status: 'Active' };
    const state = emptyState(rec);
    state.passengers = [{ id: 'psg_1', full_name: 'Juan Dela Cruz', contact_number: '09171234567' }];
    state.boats = [{ id: 'boat_1', name: 'M/B PHT Sync', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 30, max_load_kg: 3000 }];
    state.terminals = [
      { id: 'term_1', name: 'Binangonan', location: 'Rizal' },
      { id: 'term_2', name: 'Talim', location: 'Island' },
    ];
    state.routes = [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 }];
    // 2026-12-04T18:30:00Z == 2026-12-05 02:30 PHT
    state.trips = [{
      id: 'trp_utc_pht',
      boat_id: 'boat_1',
      route_id: 'rte_1',
      departure_time: '2026-12-04T18:30:00Z',
      trip_status: 'Scheduled',
      required_passengers: 5,
    }];
    state.bookings = [{
      id: 'bok_1',
      passenger_id: 'psg_1',
      trip_id: 'trp_utc_pht',
      booking_type: 'Passenger',
      passenger_count: 1,
      status: 'Reviewing',
      amount_due: 85,
      created_at: '2026-12-04T18:00:00Z',
    }];

    await seedPage(page, '/receptionist/boarding.html?passenger_id=psg_1', state, UTC_NIGHT_PHT_DEC5);
    await expect(page.locator('#toStep2Btn')).toBeEnabled();
    await page.locator('#toStep2Btn').click();
    await page.locator('#step2Content button:has-text("Next")').click();
    await expect(page.locator('#tripAssignmentSelect')).toContainText('M/B PHT Sync');

    await page.goto(`${BASE}/receptionist/booking-review.html`, { waitUntil: 'domcontentloaded' });
    await page.locator('#dateFilter').fill('2026-12-05');
    await expect(page.locator('#bookingsBody')).toContainText('Juan Dela Cruz');
  });

  test('Medium 11c: passenger/my-trips filters from/to dates using PHT date strings', async ({ page }) => {
    const paxUser = { id: 'usr_psg1', full_name: 'Maria Clara', role: 'passenger', status: 'Active' };
    const state = emptyState(paxUser);
    state.passengers = [{ id: 'psg_1', user_id: paxUser.id, full_name: paxUser.full_name, weight_kg: 60 }];
    state.boats = [{ id: 'boat_1', name: 'M/B Island Dawn', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 30, max_load_kg: 3000 }];
    state.terminals = [
      { id: 'term_1', name: 'Binangonan', location: 'Rizal' },
      { id: 'term_2', name: 'Talim', location: 'Island' },
    ];
    state.routes = [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 }];
    // 2026-12-05T02:00:00 PHT stored as UTC ISO 2026-12-04T18:00:00Z
    state.trips = [{
      id: 'trp_dawn',
      boat_id: 'boat_1',
      route_id: 'rte_1',
      departure_time: '2026-12-04T18:00:00Z',
      trip_status: 'Scheduled',
    }];
    state.manifests = [{
      id: 'man_1',
      trip_id: 'trp_dawn',
      passenger_id: 'psg_1',
      ticket_no: 'BT-1',
      fare: 85,
      discount_type: 'Adult',
      baggage_weight_kg: 0,
    }];

    await seedPage(page, '/passenger/my-trips.html', state, UTC_NIGHT_PHT_DEC5);
    await page.locator('#filterFrom').fill('2026-12-05');
    await page.locator('#filterTo').fill('2026-12-05');
    await page.locator('#filterBtn').click();

    await expect(page.locator('#tripsTableBody')).toContainText('M/B Island Dawn');
  });
});

test('Medium 12: Walk-in boarding respects boat > route > global discount_rates overrides', async ({ page }) => {
  const rec = { id: 'usr_rec', full_name: 'Rec User', role: 'receptionist', status: 'Active' };
  const state = emptyState(rec);
  const phtToday = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

  state.passengers = [{ id: 'psg_1', full_name: 'Senior Pax', contact_number: '09171234567', weight_kg: 60 }];
  state.boats = [{
    id: 'boat_1',
    name: 'M/B Promo Boat',
    boat_type: 'Normal',
    registration_status: 'Verified',
    boat_status: 'Active',
    passenger_capacity: 30,
    max_load_kg: 3000,
    discount_rates: { senior: 50 },
  }];
  state.terminals = [
    { id: 'term_1', name: 'Binangonan', location: 'Rizal' },
    { id: 'term_2', name: 'Talim', location: 'Island' },
  ];
  state.routes = [{
    id: 'rte_1',
    origin_terminal_id: 'term_1',
    destination_terminal_id: 'term_2',
    fare: 100,
    discount_rates: { senior: 30, student: 25 },
  }];
  state.trips = [{
    id: 'trp_1',
    boat_id: 'boat_1',
    route_id: 'rte_1',
    departure_time: `${phtToday}T15:00:00`,
    trip_status: 'Scheduled',
    required_passengers: 5,
  }];

  await seedPage(page, '/receptionist/boarding.html?passenger_id=psg_1', state);

  await expect(page.locator('#toStep2Btn')).toBeEnabled();
  await page.locator('#toStep2Btn').click();

  await page.locator('#passengerTypeSelect').selectOption('Senior Citizen');
  await page.locator('#idVerifiedCheckbox').check();
  await page.locator('#step2Content button:has-text("Next")').click();

  await expect(page.locator('#toStep4Btn')).toBeEnabled();
  await page.locator('#toStep4Btn').click();
  await page.locator('#step4Content button:has-text("Next")').click();

  await expect(page.locator('#summaryDiscountLabel')).toHaveText('50%');
  await expect(page.locator('#summaryTotalFare')).toHaveText('₱50.00');
});

test('Medium 13: passenger/my-trips displays waived manifest fare without falling back to ₱100.00', async ({ page }) => {
  const paxUser = { id: 'usr_psg1', full_name: 'Maria Clara', role: 'passenger', status: 'Active' };
  const state = emptyState(paxUser);
  const phtToday = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

  state.passengers = [{ id: 'psg_1', user_id: paxUser.id, full_name: paxUser.full_name, weight_kg: 60 }];
  state.boats = [{ id: 'boat_1', name: 'M/B Waived', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 30, max_load_kg: 3000 }];
  state.terminals = [
    { id: 'term_1', name: 'Binangonan', location: 'Rizal' },
    { id: 'term_2', name: 'Talim', location: 'Island' },
  ];
  state.routes = [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 }];
  state.trips = [
    { id: 'trp_1', boat_id: 'boat_1', route_id: 'rte_1', departure_time: `${phtToday}T09:00:00`, trip_status: 'Arrived' },
    { id: 'trp_2', boat_id: 'boat_1', route_id: 'rte_1', departure_time: `${phtToday}T10:00:00`, trip_status: 'Arrived' },
  ];
  state.bookings = [{ id: 'bok_paid', passenger_id: 'psg_1', trip_id: 'trp_1', booking_type: 'Passenger', passenger_count: 1, status: 'Paid', amount_due: 85 }];
  state.manifests = [
    { id: 'man_linked', trip_id: 'trp_1', booking_id: 'bok_paid', passenger_id: 'psg_1', ticket_no: 'BT-LINK', fare: 0, discount_type: 'Adult', baggage_weight_kg: 0 },
    { id: 'man_free', trip_id: 'trp_2', passenger_id: 'psg_1', ticket_no: 'BT-ZERO', fare: 0, discount_type: 'Adult', baggage_weight_kg: 0 },
  ];

  await seedPage(page, '/passenger/my-trips.html', state);

  await expect(page.locator('#tripsTableBody')).not.toContainText('₱100.00');
  await expect(page.locator('#tripsTableBody')).toContainText('₱85.00');
  await expect(page.locator('#tripsTableBody')).toContainText('₱0.00');
});

test('Medium 14: passenger/my-bookings shows both E-Ticket and Cancel for paid bookings before departure (until manifested)', async ({ page }) => {
  const paxUser = { id: 'usr_psg1', full_name: 'Maria Clara', role: 'passenger', status: 'Active' };
  const state = emptyState(paxUser);
  const futureDep = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 19);

  state.passengers = [{ id: 'psg_1', user_id: paxUser.id, full_name: paxUser.full_name, weight_kg: 60 }];
  state.boats = [{ id: 'boat_1', name: 'M/B Sail', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 30, max_load_kg: 3000 }];
  state.trips = [{ id: 'trp_1', boat_id: 'boat_1', route_id: 'rte_1', departure_time: futureDep, trip_status: 'Scheduled' }];
  state.bookings = [
    { id: 'bok_app_paid', passenger_id: 'psg_1', trip_id: 'trp_1', booking_type: 'Passenger', passenger_count: 1, status: 'Approved', amount_due: 85 },
    { id: 'bok_paid', passenger_id: 'psg_1', trip_id: 'trp_1', booking_type: 'Passenger', passenger_count: 1, status: 'Paid', amount_due: 85 },
  ];
  state.payments = [
    { id: 'pay_1', booking_id: 'bok_app_paid', status: 'Paid', amount: 85 },
    { id: 'pay_2', booking_id: 'bok_paid', status: 'Paid', amount: 85 },
  ];

  await seedPage(page, '/passenger/my-bookings.html', state);

  const row1 = page.locator('#bookingsTableBody tr', { hasText: 'bok_app_paid' });
  await expect(row1.locator('a:has-text("E-Ticket")')).toBeVisible();
  await expect(row1.locator('button:has-text("Cancel")')).toBeVisible();

  const row2 = page.locator('#bookingsTableBody tr', { hasText: 'bok_paid' });
  await expect(row2.locator('a:has-text("E-Ticket")')).toBeVisible();
  await expect(row2.locator('button:has-text("Cancel")')).toBeVisible();
});

const PASSENGER_ORPHAN_PAGES = [
  '/passenger/my-bookings.html',
  '/passenger/my-trips.html',
  '/passenger/payment.html?booking_id=bok_1',
  '/passenger/eticket.html?booking_id=bok_1',
  '/passenger/sos.html',
  '/passenger/book-trip.html',
];

for (const pPath of PASSENGER_ORPHAN_PAGES) {
  test(`Medium 15: ${pPath} handles missing passenger profile gracefully without TypeError`, async ({ page }) => {
    const paxUser = { id: 'usr_orphan', full_name: 'Orphan User', role: 'passenger', status: 'Active' };
    const state = emptyState(paxUser);
    state.passengers = []; // Missing passenger profile
    state.terminals = [
      { id: 'term_1', name: 'Binangonan', location: 'Rizal' },
      { id: 'term_2', name: 'Talim', location: 'Island' },
    ];
    state.routes = [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 }];
    state.boats = [{ id: 'boat_1', name: 'M/B Sail', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 30, max_load_kg: 3000 }];
    state.trips = [{ id: 'trp_1', boat_id: 'boat_1', route_id: 'rte_1', departure_time: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), trip_status: 'Scheduled' }];
    state.bookings = [{ id: 'bok_1', passenger_id: 'psg_other', trip_id: 'trp_1', status: 'Approved', amount_due: 85 }];

    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await seedPage(page, pPath, state);
    await page.waitForTimeout(300);

    if (pPath === '/passenger/book-trip.html') {
      await page.locator('#bookForm button[type="submit"]').evaluate((btn) => btn.form.requestSubmit ? btn.form.requestSubmit() : btn.click());
      await page.waitForTimeout(200);
    }

    expect(pageErrors).toEqual([]);
  });
}

test('Minor 16a: manager/payments supports Refunded status filter and styled badge', async ({ page }) => {
  const mgr = { id: 'usr_mgr', full_name: 'Manager User', role: 'port_manager', status: 'Active' };
  const state = emptyState(mgr);
  const phtToday = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

  state.passengers = [{ id: 'psg_1', full_name: 'Refunded Pax' }];
  state.boats = [{ id: 'boat_1', name: 'M/B Refund Boat' }];
  state.trips = [{ id: 'trp_1', boat_id: 'boat_1', departure_time: `${phtToday}T09:00:00`, trip_status: 'Scheduled' }];
  state.bookings = [{ id: 'bok_1', passenger_id: 'psg_1', trip_id: 'trp_1', booking_type: 'Passenger', status: 'Cancelled', amount_due: 85 }];
  state.payments = [{ id: 'pay_ref', booking_id: 'bok_1', method: 'GCash', amount: 85, status: 'Refunded', reference_no: 'REF-99', created_at: `${phtToday}T09:05:00+08:00` }];

  await seedPage(page, '/manager/payments.html', state);

  await expect(page.locator('#statusFilter option[value="Refunded"]')).toHaveCount(1);
  await page.locator('#statusFilter').selectOption('Refunded');
  const badge = page.locator('#paymentsTableBody .badge', { hasText: 'Refunded' });
  await expect(badge).toBeVisible();
  await expect(badge).not.toHaveClass(/badge-pending/);
});

test('Minor 16b: admin/manifests does not leak document listeners across date changes', async ({ page }) => {
  const admin = { id: 'usr_admin', full_name: 'Admin User', role: 'administrator', status: 'Active' };
  const state = emptyState(admin);
  const phtToday = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  state.boats = [{ id: 'boat_1', name: 'M/B Alpha', registration_status: 'Verified', boat_status: 'Active' }];
  state.trips = [{ id: 'trp_1', boat_id: 'boat_1', route_id: 'rte_1', departure_time: `${phtToday}T10:00:00`, trip_status: 'Scheduled' }];

  await page.addInitScript(() => {
    window.__docListenerAdds = 0;
    const orig = Document.prototype.addEventListener;
    Document.prototype.addEventListener = function (type, ...rest) {
      if (type === 'click' || type === 'keydown') window.__docListenerAdds++;
      return orig.call(this, type, ...rest);
    };
  });

  await seedPage(page, '/admin/manifests.html', state);
  const initialCount = await page.evaluate(() => window.__docListenerAdds);

  await page.locator('#manifestDateFilter').fill('2026-12-01');
  await page.waitForTimeout(100);
  await page.locator('#manifestDateFilter').fill(phtToday);
  await page.waitForTimeout(100);
  const afterCount = await page.evaluate(() => window.__docListenerAdds);

  expect(afterCount).toBe(initialCount);
});

test('Minor 16c: crew/inspections catches inspection creation errors cleanly with toast instead of uncaught rejection', async ({ page }) => {
  const crewUser = { id: 'usr_crew1', full_name: 'Crew One', role: 'crew', status: 'Active' };
  const state = emptyState(crewUser);
  const phtToday = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

  state.boats = [{ id: 'boat_1', name: 'M/B Crew Vessel', registration_status: 'Verified', boat_status: 'Active' }];
  state.crew_members = [{ id: 'crew_1', user_id: crewUser.id, full_name: crewUser.full_name, boat_id: 'boat_1', role_title: 'Deckhand', status: 'Active' }];
  state.trips = [{ id: 'trp_1', boat_id: 'boat_1', route_id: 'rte_1', departure_time: `${phtToday}T09:00:00`, trip_status: 'Scheduled' }];

  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await seedPage(page, '/crew/inspections.html', state);
  await expect(page.locator('#preInspForm')).toBeVisible();

  // Force quota error on inspections write so api.inspections.create throws
  await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, ...rest) {
      if (k === 'inspections') throw new Error('Simulated storage failure');
      return orig.call(this, k, ...rest);
    };
  });

  await page.locator('#preInspForm button[type="submit"]').click();
  await expect(page.locator('.toast-container')).toContainText('Simulated storage failure', { timeout: 3000 });
  expect(pageErrors).toEqual([]);
});

test('Minor 16d: untrusted names/remarks/messages are escaped cleanly across portals (no XSS execution)', async ({ page }) => {
  const xssPayload = '<img src=x onerror="window.__xssFired=(window.__xssFired||0)+1">';
  const rec = { id: 'usr_rec', full_name: 'Rec User', role: 'receptionist', status: 'Active' };
  const paxUser = { id: 'usr_psg1', full_name: xssPayload, role: 'passenger', status: 'Active' };
  const crewUser = { id: 'usr_crew1', full_name: xssPayload, role: 'crew', status: 'Active' };
  const phtToday = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const state = emptyState(rec, [paxUser, crewUser]);
  state.passengers = [{ id: 'psg_1', user_id: paxUser.id, full_name: xssPayload, weight_kg: 60 }];
  state.boats = [{ id: 'boat_1', name: `Boat ${xssPayload}`, boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 30, max_load_kg: 3000 }];
  state.crew_members = [{ id: 'crew_1', user_id: crewUser.id, full_name: xssPayload, boat_id: 'boat_1', role_title: 'Deckhand', status: 'Active' }];
  state.terminals = [
    { id: 'term_1', name: 'Binangonan', location: 'Rizal' },
    { id: 'term_2', name: 'Talim', location: 'Island' },
  ];
  state.routes = [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 }];
  state.trips = [{ id: 'trp_1', boat_id: 'boat_1', route_id: 'rte_1', departure_time: `${phtToday}T10:00:00`, trip_status: 'Departed' }];
  state.bookings = [{ id: 'bok_1', passenger_id: 'psg_1', trip_id: 'trp_1', booking_type: 'Passenger', passenger_count: 1, status: 'Rejected', review_remarks: xssPayload, amount_due: 85 }];
  state.manifests = [{ id: 'man_1', trip_id: 'trp_1', passenger_id: 'psg_1', ticket_no: `TKT-${xssPayload}`, fare: 85, discount_type: 'Adult', baggage_weight_kg: 0 }];
  state.notifications = [{ id: 'n_1', user_id: paxUser.id, type: 'Booking', message: xssPayload, is_read: false, created_at: new Date().toISOString() }];
  state.alerts = [{ id: 'al_1', trip_id: 'trp_1', boat_id: 'boat_1', sent_by_user_id: paxUser.id, sender_role: 'Passenger', message: xssPayload, status: 'Open', created_at: new Date().toISOString() }];
  state.inspections = [{ id: 'insp_1', trip_id: 'trp_1', boat_id: 'boat_1', inspection_type: 'Pre-departure', items: [], counted_passengers: 1, manifest_count: 1, overall: 'Passed', remarks: xssPayload, inspected_by: xssPayload, inspected_at: new Date().toISOString() }];

  const checkNoXss = async (label) => {
    const fired = await page.evaluate(() => Boolean(window.__xssFired));
    expect(fired, `XSS fired on ${label}`).toBe(false);
  };

  await seedPage(page, '/receptionist/booking-review.html', state);
  await page.waitForTimeout(200);
  await checkNoXss('/receptionist/booking-review.html');

  await page.goto(`${BASE}/receptionist/manifests.html`, { waitUntil: 'domcontentloaded' });
  await page.locator('#tripSelect').selectOption('trp_1');
  await page.waitForTimeout(200);
  await checkNoXss('/receptionist/manifests.html');

  await page.goto(`${BASE}/receptionist/boarding.html?passenger_id=psg_1`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(200);
  await checkNoXss('/receptionist/boarding.html');

  await page.evaluate((u) => {
    localStorage.setItem('session', JSON.stringify({ user_id: u.id, role: u.role, full_name: u.full_name, token: 't', expires_at: new Date(Date.now() + 86400000).toISOString() }));
  }, crewUser);
  await page.goto(`${BASE}/crew/inspections.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(200);
  await checkNoXss('/crew/inspections.html');

  await page.evaluate((u) => {
    localStorage.setItem('session', JSON.stringify({ user_id: u.id, role: u.role, full_name: u.full_name, token: 't', expires_at: new Date(Date.now() + 86400000).toISOString() }));
  }, paxUser);
  for (const p of ['/passenger/notifications.html', '/passenger/my-bookings.html', '/passenger/sos.html']) {
    await page.goto(`${BASE}${p}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(200);
    await checkNoXss(p);
  }
});
