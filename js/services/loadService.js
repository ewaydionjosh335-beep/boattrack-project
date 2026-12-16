// js/services/loadService.js
// Single source of truth for trip load totals so every role reports the same weight.
// Cargo counts once a booking is Approved: approval clears it for loading, whether or
// not its payment has been recorded yet. Payment status must not hide physical weight.

export const DEFAULT_PASSENGER_WEIGHT_KG = 65;

export const loadService = {
  approvedCargo(bookings, tripId) {
    return (bookings || []).filter(b =>
      b.trip_id === tripId && (b.status === 'Approved' || b.status === 'Paid') && b.booking_type === 'Cargo');
  },

  // Booked passengers for a trip. Manifest entries are authoritative; confirmed
  // bookings ('Approved' or 'Paid') contribute only their remaining unboarded
  // seats (paxCount - manifestedCount) so boarding 1 person from a multi-pax
  // group never frees the remaining paid seats, and unapproved 'Reviewing'
  // requests do not lock out capacity. Cargo bookings carry no passenger.
  bookedPax(manifests, bookings, tripId) {
    const tripManifests = (manifests || []).filter(m => m.trip_id === tripId);
    const manifestedByBooking = new Map();
    for (const m of tripManifests) {
      if (m.booking_id) {
        manifestedByBooking.set(m.booking_id, (manifestedByBooking.get(m.booking_id) || 0) + 1);
      }
    }
    const extraBooked = (bookings || [])
      .filter(b => b.trip_id === tripId
        && (b.status === 'Approved' || b.status === 'Paid')
        && b.booking_type !== 'Cargo')
      .reduce((sum, b) => {
        const paxCount = Math.max(1, parseInt(b.passenger_count, 10) || 1);
        const alreadyManifested = manifestedByBooking.get(b.id) || 0;
        return sum + Math.max(0, paxCount - alreadyManifested);
      }, 0);
    return tripManifests.length + extraBooked;
  },

  computeTripLoad({ manifests = [], passengers = [], bookings = [], tripId, defaultPassengerWeightKg = DEFAULT_PASSENGER_WEIGHT_KG }) {
    const tripManifests = (manifests || []).filter(m => m.trip_id === tripId);
    const fallbackWeight = Number(defaultPassengerWeightKg) || DEFAULT_PASSENGER_WEIGHT_KG;

    let passengerWeightKg = 0;
    let baggageWeightKg = 0;
    tripManifests.forEach(m => {
      const psg = (passengers || []).find(p => p.id === m.passenger_id);
      const w = Number(psg?.weight_kg);
      passengerWeightKg += (Number.isFinite(w) && w > 0) ? w : fallbackWeight;
      const bag = Number(m.baggage_weight_kg);
      baggageWeightKg += (Number.isFinite(bag) && bag > 0) ? bag : 0;
    });

    const cargoBookings = loadService.approvedCargo(bookings, tripId);
    const cargoWeightKg = cargoBookings.reduce((sum, b) => {
      const cw = Number(b.cargo_weight_kg);
      return sum + ((Number.isFinite(cw) && cw > 0) ? cw : 0);
    }, 0);

    return {
      manifests: tripManifests,
      cargo_bookings: cargoBookings,
      passenger_count: tripManifests.length,
      passenger_weight_kg: passengerWeightKg,
      baggage_weight_kg: baggageWeightKg,
      cargo_weight_kg: cargoWeightKg,
      total_load_kg: passengerWeightKg + baggageWeightKg + cargoWeightKg
    };
  }
};
