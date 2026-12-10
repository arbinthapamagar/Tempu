// Decides, from one GPS fix, whether the driver has arrived at the pickup,
// has left with the rider (auto-start), or is at the drop-off.
//
// Pure: no React Native imports, so the background location task and the
// foreground screen run exactly the same rules.

import { metersBetween, toLatLng } from './geo';

export const WATCH = {
  MAX_ACCURACY_M: 50,      // ignore fixes vaguer than this
  ARRIVE_RADIUS_M: 80,     // "at the pickup"
  ARRIVE_FIXES: 2,         // consecutive fixes inside the radius
  WAIT_RADIUS_M: 150,      // "waiting near the pickup"
  WAIT_MIN_MS: 45 * 1000,  // waited this long = rider could have got in
  LEFT_PICKUP_M: 250,      // now this far from the pickup
  TOWARD_DROP_M: 150,      // and this much closer to the drop-off
  DROPOFF_RADIUS_M: 100,   // "at the drop-off"
};

export function emptyMemory() {
  return {
    insideCount: 0,          // consecutive fixes within ARRIVE_RADIUS_M
    nearSince: null,         // ms timestamp first seen within WAIT_RADIUS_M
    waitedAtPickup: false,   // stayed near the pickup for WAIT_MIN_MS
    dropDistAtPickup: null,  // distance to drop-off while at the pickup
    fired: {},               // { arrive, start, remindStart, nearDropoff } - once each
  };
}

/**
 * trip    { status, arrivedAt, pickup, dropoff } as the API returns it
 * fix     { lat, lng, accuracy, time }
 * memory  previous memory (or emptyMemory())
 * returns { action: 'arrive' | 'start' | 'remindStart' | 'nearDropoff' | null, memory }
 */
export function evaluateFix(trip, fix, memory = emptyMemory()) {
  const m = { ...emptyMemory(), ...memory, fired: { ...(memory?.fired || {}) } };
  const none = { action: null, memory: m };
  if (!trip || !fix) return none;
  if (fix.accuracy != null && fix.accuracy > WATCH.MAX_ACCURACY_M) return none;

  const here = { lat: fix.lat, lng: fix.lng };
  const pickup = toLatLng(trip.pickup);
  const dropoff = toLatLng(trip.dropoff);
  const now = fix.time ?? Date.now();
  const toPickup = metersBetween(here, pickup);
  const toDrop = metersBetween(here, dropoff);

  const beforeStart = trip.status === 'accepted' || trip.status === 'arriving';

  if (beforeStart && pickup) {
    // Track waiting near the pickup (also the fallback for a missed "arrive").
    if (toPickup <= WATCH.WAIT_RADIUS_M) {
      if (m.nearSince == null) m.nearSince = now;
      if (now - m.nearSince >= WATCH.WAIT_MIN_MS) m.waitedAtPickup = true;
      if (Number.isFinite(toDrop)) m.dropDistAtPickup = toDrop;
    } else {
      m.nearSince = null;
    }

    // Arrive: inside the pickup radius on consecutive fixes.
    m.insideCount = toPickup <= WATCH.ARRIVE_RADIUS_M ? m.insideCount + 1 : 0;
    if (!trip.arrivedAt && !m.fired.arrive && m.insideCount >= WATCH.ARRIVE_FIXES) {
      m.fired.arrive = true;
      return { action: 'arrive', memory: m };
    }

    // Left the pickup and clearly heading to the drop-off?
    const headingToDrop =
      m.dropDistAtPickup != null &&
      toPickup >= WATCH.LEFT_PICKUP_M &&
      m.dropDistAtPickup - toDrop >= WATCH.TOWARD_DROP_M;

    // Auto-start only after the driver actually waited at the pickup long
    // enough for the rider to get in. Driving past it never starts a trip.
    if (headingToDrop && m.waitedAtPickup && !m.fired.start) {
      m.fired.start = true;
      return { action: 'start', memory: m };
    }
    // Arrived but left quickly: maybe the rider got in fast, maybe not.
    // Don't guess - remind the driver to start the trip.
    if (headingToDrop && !m.waitedAtPickup && trip.arrivedAt && !m.fired.remindStart) {
      m.fired.remindStart = true;
      return { action: 'remindStart', memory: m };
    }
    return none;
  }

  if (trip.status === 'started' && dropoff) {
    if (!m.fired.nearDropoff && toDrop <= WATCH.DROPOFF_RADIUS_M) {
      m.fired.nearDropoff = true;
      return { action: 'nearDropoff', memory: m };
    }
  }
  return none;
}

// Is the driver at the drop-off right now? (For highlighting "Complete trip".)
export function atDropoff(trip, here) {
  return metersBetween(here, toLatLng(trip?.dropoff)) <= WATCH.DROPOFF_RADIUS_M;
}
