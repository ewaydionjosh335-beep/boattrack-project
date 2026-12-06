const { test, expect } = require('@playwright/test');

// Cross-module flow audit: every write must land in the collection the next
// role reads from, stamped with the correct owner. Drives the real api layer
// (js/api.js) end-to-end through the browser, isolated from the shared server.

const BASE = 'http://127.0.0.1:5500';
const FIXED_NOW = new Date('2026-12-04T18:00:00Z');
const FAR_FUTURE = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
const TOMORROW = '2026-12-06';

test.use({ timezoneId: 'UTC' });

const USERS = [
  { id: 'usr_admin', full_name: 'Admin', role: 'administrator', status: 'Active' },
  { id: 'usr_mgr', full_name: 'Manager', role: 'port_manager', status: 'Active' },
  { id: 'usr_rec', full_name: 'Receptionist', role: 'receptionist', status: 'Active' },
  { id: 'usr_owner', full_name: 'Owner', role: 'boat_owner', status: 'Active' },
  { id: 'usr_op', full_name: 'Operator', role: 'boat_operator', status: 'Active' },
  { id: 'usr_crew', full_name: 'Crew', role: 'crew', status: 'Active' },
  { id: 'usr_pax', full_name: 'Passenger', role: 'passenger', status: 'Active' },
];

function session(userId) {
  const u = USERS.find(x => x.id === userId);
  return { user_id: userId, role: u.role, full_name: u.full_name, token: 'mock', expires_at: FAR_FUTURE };
}

function baseState() {
  return {
    users: USERS,
    session: session('usr_admin'),
    passengers: [{ id: 'psg_1', user_id: 'usr_pax', full_name: 'Passenger', weight_kg: 60 }],
    boats: [],
    boat_documents: [],
    terminals: [
      { id: 'term_1', name: 'Binangonan', location: 'A' },
      { id: 'term_2', name: 'Talim', location: 'B' },
    ],
    routes: [{ id: 'rte_1', origin_terminal_id: 'term_1', destination_terminal_id: 'term_2', fare: 85 }],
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

async function seedAndRun(page, state, fn) {
  await page.clock.install({ time: FIXED_NOW });
  await page.route('**/api/state', (route) => route.abort());
  await page.context().addInitScript((d) => {
    if (localStorage.getItem('__test_seeded')) return;
    for (const [k, v] of Object.entries(d)) localStorage.setItem(k, JSON.stringify(v));
    localStorage.setItem('__test_seeded', '1');
  }, state);
  await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  return page.evaluate(fn);
}

// --- Flow 1: vessel onboarding (owner -> admin -> operator) ------------------
test('boat registered by owner lands Pending, is verified by admin, and reaches the operator list', async ({ page }) => {
  const result = await seedAndRun(page, baseState(), async () => {
    const { api } = await import('/js/api.js');
    const setSession = (userId) => {
      const u = api._get('users').find(x => x.id === userId);
      api._set('session', { user_id: userId, role: u.role, full_name: u.full_name, token: 'mock', expires_at: new Date(Date.now() + 86400e3).toISOString() });
    };

    // Owner registers a boat. Admin-controlled fields must be stamped off.
    setSession('usr_owner');
    const boat = await api.boats.create({
      name: 'M/B Flow Test', owner_id: 'usr_mgr', registration_status: 'Verified',
      operator_id: 'usr_admin', passenger_capacity: 20, max_load_kg: 1500,
    });

    // Admin verifies and assigns the operator.
    setSession('usr_admin');
    api._set('boat_documents', [{ id: 'd1', boat_id: boat.id }]);
    await api.boats.update(boat.id, { registration_type: 'Franchised' });
    const verified = await api.boats.verify(boat.id, { registration_status: 'Verified', operator_id: 'usr_op' });

    // Operator sees it in their own list only.
    setSession('usr_op');
    const operatorBoats = (await api.boats.list()).filter(b => b.operator_id === 'usr_op');

    return {
      pendingStatus: boat.registration_status,
      ownerStamped: boat.owner_id,
      operatorForcedOff: boat.operator_id,
      verifiedStatus: verified.registration_status,
      assignedOperator: verified.operator_id,
      operatorSeesBoat: operatorBoats.some(b => b.id === boat.id),
    };
  });
  expect(result.pendingStatus).toBe('Pending');
  expect(result.ownerStamped).toBe('usr_owner');
  expect(result.operatorForcedOff).toBe(null);
  expect(result.verifiedStatus).toBe('Verified');
  expect(result.assignedOperator).toBe('usr_op');
  expect(result.operatorSeesBoat).toBe(true);
});

// --- Flow 2: booking pipeline (manager -> passenger -> receptionist -> payment -> crew) ---
test('a scheduled trip flows to booking, review, payment, eticket, manifest, and crew visibility', async ({ page }) => {
  const result = await seedAndRun(page, baseState(), async () => {
    const { api } = await import('/js/api.js');
    const setSession = (userId) => {
      const u = api._get('users').find(x => x.id === userId);
      api._set('session', { user_id: userId, role: u.role, full_name: u.full_name, token: 'mock', expires_at: new Date(Date.now() + 86400e3).toISOString() });
    };

    // Manager schedules a trip on the verified boat.
    setSession('usr_mgr');
    api._set('boats', [{ id: 'boat_1', name: 'M/B Flow', owner_id: 'usr_owner', operator_id: 'usr_op', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 40, max_load_kg: 3000 }]);
    const trip = await api.trips.create({
      boat_id: 'boat_1', route_id: 'rte_1', departure_time: '2026-12-06T06:00:00', required_passengers: 10,
    });

    // Passenger books the trip.
    setSession('usr_pax');
    const booking = await api.bookings.create({ passenger_id: 'psg_1', trip_id: trip.id, booking_type: 'Passenger', passenger_count: 1 });

    // Receptionist approves: passenger gets a notification with the amount due.
    setSession('usr_rec');
    const approved = await api.bookings.updateReview(booking.id, { status: 'Approved' });

    // Passenger pays -> booking Paid + eticket issued (same path as payment.html).
    setSession('usr_pax');
    await api.payments.create({ booking_id: booking.id, boat_id: 'boat_1', method: 'GCash', amount: approved.amount_due, status: 'Paid' });
    await api.bookings.updateStatus(booking.id, 'Paid');
    const eticket = await api.etickets.create({ booking_id: booking.id, passenger_name: 'Passenger' });

    // Receptionist boards the paid booking -> manifest row for the trip.
    setSession('usr_rec');
    const manifest = await api.manifests.create({ trip_id: trip.id, passenger_id: 'psg_1', booking_id: booking.id });

    // Crew on that boat sees the manifest entry for the trip.
    setSession('usr_crew');
    api._set('crew_members', [{ id: 'cm_1', user_id: 'usr_crew', boat_id: 'boat_1', status: 'Active' }]);
    const member = await api.crewMembers.getByUser('usr_crew');
    const crewTrips = (await api.trips.list()).filter(t => t.boat_id === member.boat_id);
    const crewManifest = (await api.manifests.listByTrip(crewTrips.find(t => t.id === trip.id).id)).find(m => m.passenger_id === 'psg_1');

    const notif = (await api.notifications.list()).find(n => n.user_id === 'usr_pax' && n.type === 'Booking');

    return {
      tripStatus: trip.trip_status,
      bookingStatus: booking.status,
      bookingAmount: booking.amount_due,
      approvedStatus: approved.status,
      notifiedPassenger: !!notif,
      bookingAfterPayment: (await api.bookings.list()).find(b => b.id === booking.id).status,
      eticketIssued: !!eticket.ticket_no,
      manifestCreated: !!manifest.id,
      crewSeesPassenger: !!crewManifest,
    };
  });
  expect(result.tripStatus).toBe('Scheduled');
  expect(result.bookingStatus).toBe('Reviewing');
  expect(result.bookingAmount).toBe(85);
  expect(result.approvedStatus).toBe('Approved');
  expect(result.notifiedPassenger).toBe(true);
  expect(result.bookingAfterPayment).toBe('Paid');
  expect(result.eticketIssued).toBe(true);
  expect(result.manifestCreated).toBe(true);
  expect(result.crewSeesPassenger).toBe(true);
});

// --- Flow 3: walk-in boarding -> payment -> remittance -> manager visibility ---
test('walk-in payment links to its manifest and remittance, then reaches the manager', async ({ page }) => {
  const result = await seedAndRun(page, baseState(), async () => {
    const { api } = await import('/js/api.js');
    const setSession = (userId) => {
      const u = api._get('users').find(x => x.id === userId);
      api._set('session', { user_id: userId, role: u.role, full_name: u.full_name, token: 'mock', expires_at: new Date(Date.now() + 86400e3).toISOString() });
    };

    setSession('usr_mgr');
    api._set('boats', [{ id: 'boat_1', name: 'M/B Flow', owner_id: 'usr_owner', operator_id: 'usr_op', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 40, max_load_kg: 3000 }]);
    const trip = await api.trips.create({ boat_id: 'boat_1', route_id: 'rte_1', departure_time: '2026-12-06T06:00:00', required_passengers: 10 });

    // Receptionist registers a walk-in, boards them, collects cash.
    setSession('usr_rec');
    const manifest = await api.manifests.create({ trip_id: trip.id, passenger_id: null, is_walk_in: true, fare: 85 });
    const payment = await api.payments.create({ manifest_id: manifest.id, boat_id: 'boat_1', method: 'Cash', amount: 85, status: 'Paid' });
    const remittance = await api.remittances.create({ boat_id: 'boat_1', date: '2026-12-06', total_amount: 85, recorded_by: 'usr_rec' });
    await api.payments.update(payment.id, { remittance_id: remittance.id });

    // Manager sees the payment and its remittance link.
    setSession('usr_mgr');
    const managerPayment = (await api.payments.list()).find(p => p.id === payment.id);
    const managerRemittance = (await api.remittances.list()).find(r => r.id === remittance.id);

    return {
      manifestWalkIn: manifest.is_walk_in === true,
      paymentLinksManifest: managerPayment.manifest_id === manifest.id,
      paymentLinksRemittance: managerPayment.remittance_id === remittance.id,
      remittanceAmount: managerRemittance.total_amount,
      managerSeesPayment: !!managerPayment,
    };
  });
  expect(result.manifestWalkIn).toBe(true);
  expect(result.paymentLinksManifest).toBe(true);
  expect(result.paymentLinksRemittance).toBe(true);
  expect(result.remittanceAmount).toBe(85);
  expect(result.managerSeesPayment).toBe(true);
});

// --- Flow 4: SOS raised by passenger reaches admin with sender + boat context ---
test('passenger SOS routes to admin alerts with the boat context', async ({ page }) => {
  const result = await seedAndRun(page, baseState(), async () => {
    const { api } = await import('/js/api.js');
    const setSession = (userId) => {
      const u = api._get('users').find(x => x.id === userId);
      api._set('session', { user_id: userId, role: u.role, full_name: u.full_name, token: 'mock', expires_at: new Date(Date.now() + 86400e3).toISOString() });
    };

    setSession('usr_mgr');
    api._set('boats', [{ id: 'boat_1', name: 'M/B Flow', owner_id: 'usr_owner', operator_id: 'usr_op', registration_status: 'Verified', boat_status: 'Active', passenger_capacity: 40, max_load_kg: 3000 }]);
    const trip = await api.trips.create({ boat_id: 'boat_1', route_id: 'rte_1', departure_time: '2026-12-05T06:00:00', required_passengers: 10 });
    api._set('trips', [{ ...trip, trip_status: 'Departed', departed_at: '2026-12-05T06:00:00' }]);
    api._set('manifests', [{ id: 'mnf_1', trip_id: trip.id, passenger_id: 'psg_1' }]);

    setSession('usr_pax');
    const alert = await api.alerts.create({ trip_id: trip.id, boat_id: 'boat_1', message: 'Help', sent_by_user_id: 'usr_pax', sender_role: 'Passenger' });

    setSession('usr_admin');
    const acked = await api.alerts.acknowledge(alert.id, null);

    return { alertStatus: alert.status, alertBoat: alert.boat_id, sender: alert.sent_by_user_id, ackedBy: acked.acknowledged_by };
  });
  expect(result.alertStatus).toBe('Open');
  expect(result.alertBoat).toBe('boat_1');
  expect(result.sender).toBe('usr_pax');
  expect(result.ackedBy).toBe('usr_admin');
});
