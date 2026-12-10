// Trip lifecycle rules, kept free of DB access so they can be unit tested.

// Driver-driven status changes. Completion and cancellation have their own
// handlers; this is only the forward path a driver walks.
export const TRIP_TRANSITIONS = {
    accepted: ['arriving'],
    arriving: ['started'],
    started: ['completed'],
};

export function canTransition(from, to) {
    return !!TRIP_TRANSITIONS[from]?.includes(to);
}

// Who started the trip: the driver tapping "Start trip", or the app noticing
// the driver left the pickup with the rider (auto-start).
export const START_SOURCES = ['driver', 'auto'];

export function startSource(source) {
    return source === 'auto' ? 'auto' : 'driver';
}

/**
 * What "driver has arrived at pickup" does to a trip.
 *   ok          - the trip is in a state where arriving makes sense
 *   already     - arrivedAt was set before; nothing to change (idempotent)
 *   setArriving - the driver skipped "on the way", so move accepted -> arriving
 */
export function arrivalChange(trip) {
    if (!trip || !['accepted', 'arriving'].includes(trip.status)) {
        return { ok: false, already: false, setArriving: false };
    }
    if (trip.arrivedAt) return { ok: true, already: true, setArriving: false };
    return { ok: true, already: false, setArriving: trip.status === 'accepted' };
}
