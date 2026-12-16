const { test, expect } = require('@playwright/test');

const BASE = 'http://127.0.0.1:5500';
const FAR_FUTURE = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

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

async function seedPage(page, path, state) {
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

test('Critical 1: Admin can verify an owner-submitted boat when registration_type is chosen in modal', async ({ page }) => {
  const admin = { id: 'usr_admin', full_name: 'Admin User', role: 'administrator', status: 'Active' };
  const owner = { id: 'usr_owner1', full_name: 'Owner One', role: 'boat_owner', status: 'Active' };
  const operator = { id: 'usr_oper1', full_name: 'Oper One', role: 'boat_operator', status: 'Active' };
  const state = emptyState(admin, [owner, operator]);
  state.boats = [{
    id: 'boat_pending',
    name: 'M/B Owner Draft',
    owner_id: owner.id,
    operator_id: null,
    boat_type: 'Outrigger',
    registration_status: 'Pending',
    registration_type: null,
    passenger_capacity: 30,
    cargo_capacity: 300,
    max_load_kg: 2500,
    boat_status: 'Inactive',
    created_at: new Date().toISOString(),
  }];
  state.boat_documents = [{
    id: 'doc_1',
    boat_id: 'boat_pending',
    doc_type: 'MARINA Certificate',
    file_name: 'marina.pdf',
    uploaded_at: new Date().toISOString(),
  }];

  await seedPage(page, '/admin/boat-verification.html', state);

  const reviewBtn = page.locator('button[data-action="verify"][data-id="boat_pending"]');
  await expect(reviewBtn).toBeVisible();
  await reviewBtn.click();

  await expect(page.locator('#verifyModal')).toBeVisible();
  await page.locator('#assignOperator').selectOption(operator.id);
  await page.locator('input[name="regType"][value="Franchised"]').check();
  await page.locator('#verifyBtn').click();

  // Wait for modal to close after verification succeeds
  await expect(page.locator('#verifyModal')).toBeHidden({ timeout: 5000 });

  const verifiedBoat = await page.evaluate(() => {
    const boats = JSON.parse(localStorage.getItem('boats') || '[]');
    return boats.find((b) => b.id === 'boat_pending');
  });
  expect(verifiedBoat.registration_status).toBe('Verified');
  expect(verifiedBoat.registration_type).toBe('Franchised');
  expect(verifiedBoat.operator_id).toBe(operator.id);
});

test('Critical 2: Receptionist Step 3 can select the only scheduled trip today and proceed to Step 4', async ({ page }) => {
  const rec = { id: 'usr_rec', full_name: 'Rec User', role: 'receptionist', status: 'Active' };
  const state = emptyState(rec);
  const phtToday = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

  state.passengers = [{ id: 'psg_1', full_name: 'Juan Dela Cruz', contact_number: '09171234567' }];
  state.boats = [{
    id: 'boat_1',
    name: 'M/B Solo Today',
    boat_type: 'Normal',
    registration_status: 'Verified',
    boat_status: 'Active',
    passenger_capacity: 40,
    max_load_kg: 3000,
  }];
  state.terminals = [
    { id: 'term_1', name: 'Binangonan', location: 'Rizal' },
    { id: 'term_2', name: 'Talim', location: 'Island' },
  ];
  state.routes = [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 }];
  state.trips = [{
    id: 'trp_solo',
    boat_id: 'boat_1',
    route_id: 'rte_1',
    departure_time: `${phtToday}T09:00:00`,
    trip_status: 'Scheduled',
    required_passengers: 5,
  }];

  await seedPage(page, '/receptionist/boarding.html?passenger_id=psg_1', state);

  await expect(page.locator('#toStep2Btn')).toBeEnabled();
  await page.locator('#toStep2Btn').click();
  await page.locator('#step2Content button:has-text("Next")').click();

  await expect(page.locator('#step3Content')).toBeVisible();
  // With a single scheduled trip today, Step 3 must not trap the receptionist on an
  // un-selectable single option: it should have a placeholder or auto-select trp_solo cleanly.
  const optionCount = await page.locator('#tripAssignmentSelect option').count();
  expect(optionCount).toBeGreaterThan(1);
  await expect(page.locator('#toStep4Btn')).toBeEnabled();
  await page.locator('#tripAssignmentSelect').selectOption('trp_solo');

  await expect(page.locator('#tripInfoBox')).toBeVisible();
  await expect(page.locator('#toStep4Btn')).toBeEnabled();

  // Selecting the empty placeholder resets tripInfoBox and disables Step 4
  await page.locator('#tripAssignmentSelect').selectOption('');
  await expect(page.locator('#tripInfoBox')).toBeHidden();
  await expect(page.locator('#toStep4Btn')).toBeDisabled();
});

test('Critical 3: Cargo bookings do not consume passenger seats in bookings.create, loadService, or booking-review', async ({ page }) => {
  const rec = { id: 'usr_rec', full_name: 'Rec User', role: 'receptionist', status: 'Active' };
  const state = emptyState(rec);
  const phtFuture = new Date(Date.now() + (8 + 2) * 60 * 60 * 1000).toISOString().slice(0, 19);

  state.passengers = [
    { id: 'psg_1', full_name: 'Pax One', contact_number: '09170000001' },
    { id: 'psg_2', full_name: 'Pax Two', contact_number: '09170000002' },
    { id: 'psg_3', full_name: 'Cargo Sender', contact_number: '09170000003' },
  ];
  state.boats = [{
    id: 'boat_1',
    name: 'M/B Small Pax',
    boat_type: 'Normal',
    registration_status: 'Verified',
    boat_status: 'Active',
    passenger_capacity: 2,
    max_load_kg: 3000,
  }];
  state.terminals = [
    { id: 'term_1', name: 'Binangonan', location: 'Rizal' },
    { id: 'term_2', name: 'Talim', location: 'Island' },
  ];
  state.routes = [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 }];
  state.trips = [{
    id: 'trp_1',
    boat_id: 'boat_1',
    route_id: 'rte_1',
    departure_time: phtFuture,
    trip_status: 'Scheduled',
    required_passengers: 2,
  }];
  // Boat is at full passenger capacity (2 / 2 seats taken by pax booking)
  state.bookings = [
    {
      id: 'bok_pax_full',
      passenger_id: 'psg_1',
      trip_id: 'trp_1',
      booking_type: 'Passenger',
      passenger_count: 2,
      cargo_weight_kg: 0,
      status: 'Approved',
      amount_due: 170,
      created_at: new Date().toISOString(),
    },
    {
      id: 'bok_cargo_review',
      passenger_id: 'psg_3',
      trip_id: 'trp_1',
      booking_type: 'Cargo',
      passenger_count: 0,
      cargo_weight_kg: 50,
      status: 'Reviewing',
      amount_due: 100,
      created_at: new Date().toISOString(),
    },
  ];

  await seedPage(page, '/receptionist/booking-review.html', state);

  // 1) api.bookings.create for Cargo must force passenger_count to 0 even if omitted/passed as 1
  // 2) loadService.bookedPax must ignore any legacy passenger_count > 0 on Cargo bookings
  const apiResults = await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const { loadService } = await import('/js/services/loadService.js');
    const createdCargo = await api.bookings.create({
      passenger_id: 'psg_2',
      trip_id: 'trp_1',
      booking_type: 'Cargo',
      passenger_count: 1,
      cargo_weight_kg: 25,
      discount_type: 'Adult',
    });
    const bookedWithLegacyCargo = loadService.bookedPax([], [
      { id: 'b_p', trip_id: 'trp_1', booking_type: 'Passenger', passenger_count: 2, status: 'Approved' },
      { id: 'b_c_legacy', trip_id: 'trp_1', booking_type: 'Cargo', passenger_count: 1, status: 'Approved' },
    ], 'trp_1');
    return {
      createdCargoPax: createdCargo.passenger_count,
      bookedWithLegacyCargo,
    };
  });
  expect(apiResults.createdCargoPax).toBe(0);
  expect(apiResults.bookedWithLegacyCargo).toBe(2);

  // 3) Receptionist can approve a Cargo booking even when passenger seats are full (2/2)
  const cargoBtn = page.locator('.review-btn[data-booking-id="bok_cargo_review"]');
  await expect(cargoBtn).toBeVisible();
  await cargoBtn.click();

  await expect(page.locator('#bookingDrawer')).toBeVisible();
  await expect(page.locator('#approveBtn')).toBeEnabled();
  await page.locator('#approveBtn').click();

  await expect.poll(async () => {
    return page.evaluate(() => {
      const bookings = JSON.parse(localStorage.getItem('bookings') || '[]');
      return bookings.find((b) => b.id === 'bok_cargo_review')?.status;
    });
  }).toBe('Approved');
});

test('Critical 4: Admin dev-tools Seed cancels cleanly, seeds without ReferenceError, and Wipe syncs cleared data to /api/state', async ({ page }) => {
  const admin = { id: 'usr_admin', full_name: 'Admin User', role: 'administrator', status: 'Active' };
  const state = emptyState(admin);
  state.boats = [{ id: 'boat_old', name: 'Old Boat' }];
  state.trips = [{ id: 'trp_old', boat_id: 'boat_old' }];
  state.bookings = [{ id: 'bok_old', trip_id: 'trp_old' }];

  // In-memory /api/state mock matching server.mjs JSON-string-per-key format
  const serverState = {};
  for (const [k, v] of Object.entries(state)) {
    if (k !== 'session') serverState[k] = JSON.stringify(v);
  }
  await page.route('**/api/state', async (route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(serverState) });
    }
    if (req.method() === 'PUT') {
      const body = req.postDataJSON();
      if (body && typeof body.key === 'string' && typeof body.value === 'string') {
        serverState[body.key] = body.value;
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    }
    return route.continue();
  });

  await page.context().addInitScript((d) => {
    if (localStorage.getItem('__test_seeded')) return;
    localStorage.clear();
    for (const [k, v] of Object.entries(d)) {
      localStorage.setItem(k, JSON.stringify(v));
    }
    localStorage.setItem('__test_seeded', '1');
  }, state);

  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  await page.goto(`${BASE}/admin/dev-tools.html`, { waitUntil: 'domcontentloaded', timeout: 30000 });

  // 1) Cancelling Seed must leave button enabled with original label
  const seedBtn = page.locator('#seedAllRolesBtn');
  const origText = (await seedBtn.textContent()).trim();
  await seedBtn.click();
  await expect(page.locator('#cancelModal')).toBeVisible();
  await page.locator('#cancelModal').click();
  await expect(seedBtn).toBeEnabled();
  expect((await seedBtn.textContent()).trim()).toBe(origText);

  // 2) Confirming Seed must succeed without "seedDatabase is not defined"
  await seedBtn.click();
  await page.locator('#confirmModal').click();
  await expect.poll(() => JSON.parse(serverState.boats || '[]').length, { timeout: 5000 }).toBeGreaterThan(1);
  expect(pageErrors).toEqual([]);

  // Wait for reload triggered after seeding, then ensure admin session is active
  await page.waitForTimeout(1300);
  await page.evaluate((s) => localStorage.setItem('session', JSON.stringify(s)), state.session);
  await page.goto(`${BASE}/admin/dev-tools.html`, { waitUntil: 'domcontentloaded', timeout: 30000 });

  // 3) Wipe keeping accounts must clear operational collections in BOTH localStorage and serverState before redirect
  await page.locator('#wipeKeepAccBtn').click();
  await expect(page.locator('#confirmModal')).toBeVisible();
  await Promise.all([
    page.waitForURL('**/login.html', { timeout: 5000 }),
    page.locator('#confirmModal').click(),
  ]);

  expect(JSON.parse(serverState.boats || '[]')).toEqual([]);
  expect(JSON.parse(serverState.trips || '[]')).toEqual([]);
  expect(JSON.parse(serverState.bookings || '[]')).toEqual([]);
  expect(JSON.parse(serverState.users || '[]').length).toBeGreaterThan(0);
});

test('Critical 5: Receptionist manifests page exports trip_manifest.csv without TypeError', async ({ page }) => {
  const rec = { id: 'usr_rec', full_name: 'Rec User', role: 'receptionist', status: 'Active' };
  const state = emptyState(rec);
  const phtToday = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

  state.passengers = [{ id: 'psg_1', full_name: 'Maria Clara', contact_number: '09171234567' }];
  state.boats = [{ id: 'boat_1', name: 'M/B Manifest One', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 40, max_load_kg: 3000 }];
  state.terminals = [
    { id: 'term_1', name: 'Binangonan', location: 'Rizal' },
    { id: 'term_2', name: 'Talim', location: 'Island' },
  ];
  state.routes = [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 }];
  state.trips = [{
    id: 'trp_1',
    boat_id: 'boat_1',
    route_id: 'rte_1',
    departure_time: `${phtToday}T11:00:00`,
    trip_status: 'Scheduled',
    required_passengers: 5,
  }];
  state.manifests = [{
    id: 'man_1',
    trip_id: 'trp_1',
    passenger_id: 'psg_1',
    ticket_no: 'TKT-001',
    discount_type: 'Adult',
    fare: 85,
    baggage_weight_kg: 5,
    created_at: new Date().toISOString(),
  }];
  state.payments = [{
    id: 'pay_1',
    manifest_id: 'man_1',
    method: 'Cash',
    status: 'Paid',
    reference_no: 'CASH-1',
    amount: 85,
  }];

  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  await seedPage(page, '/receptionist/manifests.html', state);
  await page.locator('#tripSelect').selectOption('trp_1');
  await expect(page.locator('#exportCsvBtn')).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 5000 }),
    page.locator('#exportCsvBtn').click(),
  ]);

  expect(download.suggestedFilename()).toBe('trip_manifest.csv');
  expect(pageErrors).toEqual([]);
});
