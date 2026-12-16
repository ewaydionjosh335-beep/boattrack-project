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

const PROFILE_CASES = [
  { path: '/manager/profile.html', role: 'port_manager', id: 'usr_mgr' },
  { path: '/receptionist/profile.html', role: 'receptionist', id: 'usr_rec' },
  { path: '/crew/profile.html', role: 'crew', id: 'usr_crew1' },
  { path: '/passenger/profile.html', role: 'passenger', id: 'usr_psg1' },
];

for (const c of PROFILE_CASES) {
  test(`High 1: ${c.path} catches password validation errors inside try/catch and shows toast`, async ({ page }) => {
    const user = { id: c.id, full_name: 'Test User', role: c.role, status: 'Active', contact_number: '09171234567' };
    const state = emptyState(user);
    if (c.role === 'crew') {
      state.crew_members = [{ id: 'crew_1', user_id: c.id, full_name: user.full_name, boat_id: 'boat_1', role_title: 'Deckhand', status: 'Active' }];
    }
    if (c.role === 'passenger') {
      state.passengers = [{ id: 'psg_1', user_id: c.id, full_name: user.full_name, contact_number: '09171234567', weight_kg: 65 }];
    }

    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await seedPage(page, c.path, state);

    await page.locator('#currentPassInput').fill('OldPass123');
    await page.locator('#newPassInput').fill('NewPass123');
    await page.locator('#confirmPassInput').fill('Mismatch123');
    await page.locator('#passwordForm button[type="submit"]').click();

    await expect(page.locator('.toast-container')).toContainText('New passwords do not match.', { timeout: 2500 });
    expect(pageErrors).toEqual([]);
  });
}

test('High 2: Passenger dashboard enables SOS for boarded Departed trip in past departure window and sets Passenger metadata', async ({ page }) => {
  const paxUser = { id: 'usr_psg1', full_name: 'Maria Clara', role: 'passenger', status: 'Active' };
  const state = emptyState(paxUser);
  const pastDeparture = new Date(Date.now() - 60 * 60 * 1000).toISOString().slice(0, 19);

  state.passengers = [{ id: 'psg_1', user_id: paxUser.id, full_name: paxUser.full_name, contact_number: '09171234567', weight_kg: 60 }];
  state.boats = [{ id: 'boat_1', name: 'M/B Ocean', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 40, max_load_kg: 3000 }];
  state.terminals = [
    { id: 'term_1', name: 'Binangonan', location: 'Rizal' },
    { id: 'term_2', name: 'Talim', location: 'Island' },
  ];
  state.routes = [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 }];
  state.trips = [{
    id: 'trp_dep',
    boat_id: 'boat_1',
    route_id: 'rte_1',
    departure_time: pastDeparture,
    trip_status: 'Departed',
    required_passengers: 5,
  }];
  state.manifests = [{
    id: 'man_1',
    trip_id: 'trp_dep',
    passenger_id: 'psg_1',
    ticket_no: 'TKT-100',
    discount_type: 'Adult',
    fare: 85,
    baggage_weight_kg: 0,
    created_at: pastDeparture,
  }];

  await seedPage(page, '/passenger/dashboard.html', state);

  const sosBtn = page.locator('#sosBtn');
  await expect(sosBtn).toBeEnabled();
  await sosBtn.click();
  await expect(page.locator('#confirmModal')).toBeVisible();
  await page.locator('#confirmModal').click();

  await expect.poll(async () => {
    return page.evaluate(() => JSON.parse(localStorage.getItem('alerts') || '[]').length);
  }).toBe(1);

  const alert = await page.evaluate(() => JSON.parse(localStorage.getItem('alerts') || '[]')[0]);
  expect(alert.trip_id).toBe('trp_dep');
  expect(alert.boat_id).toBe('boat_1');
  expect(alert.sent_by_user_id).toBe('usr_psg1');
  expect(alert.sender_role).toBe('Passenger');
});

test('High 3: Passenger schedules populates Destination filter from routes/terminals and filters trips', async ({ page }) => {
  const paxUser = { id: 'usr_psg1', full_name: 'Maria Clara', role: 'passenger', status: 'Active' };
  const state = emptyState(paxUser);
  const phtToday = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

  state.terminals = [
    { id: 'term_orig', name: 'Binangonan', location: 'Rizal' },
    { id: 'term_talim', name: 'Talim Island', location: 'Talim' },
    { id: 'term_cardona', name: 'Cardona', location: 'Rizal' },
  ];
  state.routes = [
    { id: 'rte_talim', origin_terminal_id: 'term_orig', destination_terminal_id: 'term_talim', fare: 85 },
    { id: 'rte_cardona', origin_terminal_id: 'term_orig', destination_terminal_id: 'term_cardona', fare: 110 },
  ];
  state.boats = [
    { id: 'boat_t', name: 'M/B Talim Express', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 40, max_load_kg: 3000 },
    { id: 'boat_c', name: 'M/B Cardona Express', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 40, max_load_kg: 3000 },
  ];
  state.trips = [
    { id: 'trp_t', boat_id: 'boat_t', route_id: 'rte_talim', departure_time: `${phtToday}T10:00:00`, trip_status: 'Scheduled' },
    { id: 'trp_c', boat_id: 'boat_c', route_id: 'rte_cardona', departure_time: `${phtToday}T11:00:00`, trip_status: 'Scheduled' },
  ];

  await seedPage(page, '/passenger/schedules.html', state);

  await expect(page.locator('#tripsTableBody')).toContainText('M/B Talim Express');
  await expect(page.locator('#destFilter option')).toHaveCount(3);

  await page.locator('#destFilter').selectOption('term_cardona');
  await expect(page.locator('#tripsTableBody')).toContainText('M/B Cardona Express');
  await expect(page.locator('#tripsTableBody')).not.toContainText('M/B Talim Express');
});

test('High 4: Crew passenger list preserves user-selected trip across 5s sync refreshes', async ({ page }) => {
  await page.clock.install({ time: new Date() });
  const crewUser = { id: 'usr_crew1', full_name: 'Crew One', role: 'crew', status: 'Active' };
  const state = emptyState(crewUser);
  const phtToday = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

  state.boats = [{ id: 'boat_1', name: 'M/B Crew Vessel', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 40, max_load_kg: 3000 }];
  state.crew_members = [{ id: 'crew_1', user_id: crewUser.id, full_name: crewUser.full_name, boat_id: 'boat_1', role_title: 'Deckhand', status: 'Active' }];
  state.terminals = [
    { id: 'term_1', name: 'Binangonan', location: 'Rizal' },
    { id: 'term_2', name: 'Talim', location: 'Island' },
  ];
  state.routes = [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 }];
  state.trips = [
    { id: 'trp_1', boat_id: 'boat_1', route_id: 'rte_1', departure_time: `${phtToday}T09:00:00`, trip_status: 'Scheduled' },
    { id: 'trp_2', boat_id: 'boat_1', route_id: 'rte_1', departure_time: `${phtToday}T14:00:00`, trip_status: 'Scheduled' },
  ];
  state.passengers = [
    { id: 'psg_1', full_name: 'Morning Passenger', weight_kg: 60 },
    { id: 'psg_2', full_name: 'Afternoon Passenger', weight_kg: 70 },
  ];
  state.manifests = [
    { id: 'man_1', trip_id: 'trp_1', passenger_id: 'psg_1', ticket_no: 'TKT-M1', discount_type: 'None', fare: 85, baggage_weight_kg: 0 },
    { id: 'man_2', trip_id: 'trp_2', passenger_id: 'psg_2', ticket_no: 'TKT-A2', discount_type: 'None', fare: 85, baggage_weight_kg: 0 },
  ];

  await seedPage(page, '/crew/passenger-list.html', state);

  await expect(page.locator('#tripSelect')).toHaveValue('trp_1');
  await expect(page.locator('#manifestTableBody')).toContainText('Morning Passenger');

  await page.locator('#tripSelect').selectOption('trp_2');
  await expect(page.locator('#manifestTableBody')).toContainText('Afternoon Passenger');

  // Trigger the 5-second setupSync refresh
  await page.clock.runFor(6000);

  await expect(page.locator('#tripSelect')).toHaveValue('trp_2');
  await expect(page.locator('#manifestTableBody')).toContainText('Afternoon Passenger');
});

test('High 5a: Crew SOS keyboard hold opens exactly one confirmation dialog without double-triggering', async ({ page }) => {
  await page.clock.install({ time: new Date() });
  const crewUser = { id: 'usr_crew1', full_name: 'Crew One', role: 'crew', status: 'Active' };
  const state = emptyState(crewUser);
  const phtToday = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

  state.boats = [{ id: 'boat_1', name: 'M/B Crew Vessel', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 40, max_load_kg: 3000 }];
  state.crew_members = [{ id: 'crew_1', user_id: crewUser.id, full_name: crewUser.full_name, boat_id: 'boat_1', role_title: 'Deckhand', status: 'Active' }];
  state.terminals = [
    { id: 'term_1', name: 'Binangonan', location: 'Rizal' },
    { id: 'term_2', name: 'Talim', location: 'Island' },
  ];
  state.routes = [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 }];
  state.trips = [{ id: 'trp_1', boat_id: 'boat_1', route_id: 'rte_1', departure_time: `${phtToday}T09:00:00`, trip_status: 'Departed' }];

  await seedPage(page, '/crew/sos.html', state);

  const sosBtn = page.locator('#sosButton');
  await expect(sosBtn).toBeEnabled();
  await sosBtn.focus();
  await page.keyboard.down(' ');
  await page.clock.runFor(1600);
  await page.keyboard.up(' ');

  await expect(page.locator('.modal-backdrop')).toHaveCount(1);
});

test('High 5b: Passenger SOS 1.5s hold sends once without opening a second confirmation dialog on mouseup/click', async ({ page }) => {
  await page.clock.install({ time: new Date() });
  const paxUser = { id: 'usr_psg1', full_name: 'Maria Clara', role: 'passenger', status: 'Active' };
  const state = emptyState(paxUser);
  const pastDeparture = new Date(Date.now() - 30 * 60 * 1000).toISOString().slice(0, 19);

  state.passengers = [{ id: 'psg_1', user_id: paxUser.id, full_name: paxUser.full_name, contact_number: '09171234567', weight_kg: 60 }];
  state.boats = [{ id: 'boat_1', name: 'M/B Ocean', boat_type: 'Normal', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 40, max_load_kg: 3000 }];
  state.terminals = [
    { id: 'term_1', name: 'Binangonan', location: 'Rizal' },
    { id: 'term_2', name: 'Talim', location: 'Island' },
  ];
  state.routes = [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 }];
  state.trips = [{ id: 'trp_dep', boat_id: 'boat_1', route_id: 'rte_1', departure_time: pastDeparture, trip_status: 'Departed' }];
  state.manifests = [{ id: 'man_1', trip_id: 'trp_dep', passenger_id: 'psg_1', ticket_no: 'TKT-100', discount_type: 'Adult', fare: 85, baggage_weight_kg: 0 }];

  await seedPage(page, '/passenger/sos.html', state);

  const sosBtn = page.locator('#sosActionBtn');
  await expect(sosBtn).toBeVisible();

  // Short click opens confirmation modal cleanly; cancelling leaves 0 alerts
  await sosBtn.click();
  await expect(page.locator('.modal-backdrop')).toHaveCount(1);
  await page.locator('#cancelModal').click();
  await expect(page.locator('.modal-backdrop')).toHaveCount(0);

  // Hold >= 1.5s followed immediately by click on release must NOT open ui.confirm
  await page.evaluate(() => {
    const btn = document.getElementById('sosActionBtn');
    btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    setTimeout(() => {
      btn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }, 1500);
  });
  await page.clock.runFor(1550);

  await expect.poll(async () => {
    return page.evaluate(() => JSON.parse(localStorage.getItem('alerts') || '[]').length);
  }).toBe(1);
  await expect(page.locator('.modal-backdrop')).toHaveCount(0);
});
