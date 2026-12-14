import { notify } from '../../utils/notify';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { bidApi, tripApi } from '../../api/trip.api';
import { userApi } from '../../api/user.api';

// The backend widens the driver search for 3 minutes (config/dispatch.js).
const BIDDING_WINDOW_S = 180;

const VEHICLE_TYPES = [
  { id: 'tuktuk', name: 'Tempu', note: 'Up to 3 passengers', baseFare: 80, eta: 3 },
  { id: 'scooter', name: 'Scooter', note: 'Quick & affordable', baseFare: 60, eta: 4 },
  { id: 'tuktuk_delivery', name: 'Delivery', note: 'Package delivery', baseFare: 100, eta: 4 },
];

export { VEHICLE_TYPES };

async function resolveCurrentPosition() {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') return null;
  const me = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.Balanced,
  });
  const res = await Location.reverseGeocodeAsync({
    latitude: me.coords.latitude,
    longitude: me.coords.longitude,
  });
  const first = res?.[0];
  const address = first
    ? [first.name, first.street, first.district, first.city]
        .filter(Boolean)
        .slice(0, 2)
        .join(', ')
    : null;
  return {
    address,
    coords: { lat: me.coords.latitude, lng: me.coords.longitude },
  };
}

export default function useRideFlow() {
  const [step, setStep] = useState('home');
  const [pickup, setPickup] = useState('');
  const [destination, setDestination] = useState('');
  const [pickupCoords, setPickupCoords] = useState(null);
  const [destCoords, setDestCoords] = useState(null);
  const [vehicleId, setVehicleId] = useState('tuktuk');
  const [offeredPrice, setOfferedPrice] = useState('');
  const [payment, setPayment] = useState('cash');
  const [acceptedBid, setAcceptedBid] = useState(null);
  const [tripStatus, setTripStatus] = useState('arriving');
  const [locating, setLocating] = useState(true);
  const [standardFare, setStandardFare] = useState(null); // bid floor from Pricing Control

  // Trip + bidding state
  const [tripId, setTripId] = useState(null);
  const [bids, setBids] = useState([]);
  const [creatingTrip, setCreatingTrip] = useState(false);
  const [tripError, setTripError] = useState('');
  const [biddingTimedOut, setBiddingTimedOut] = useState(false);
  // Seconds left in the bidding window — less than the full window when a
  // trip is resumed after the app was closed.
  const [biddingSeconds, setBiddingSeconds] = useState(BIDDING_WINDOW_S);
  const restoredRef = useRef(false); // a resumed trip wins over the GPS prefill
  const pollRef = useRef(null);
  const timeoutRef = useRef(null);
  const tripStatusPollRef = useRef(null);
  // Live trip (populated driver with phone + currentLocation) from the status
  // poll — the accepted-bid snapshot carries neither.
  const [activeTrip, setActiveTrip] = useState(null);
  // Bid acceptance in flight: the 3-min expiry must not cancel underneath it.
  const acceptingRef = useRef(false);
  const expiredDuringAcceptRef = useRef(false);
  const expireRef = useRef(null);

  // Coordinates belong to the address they were picked with. Changing the
  // address text (typing, a saved place) drops them so a trip is never
  // created with one place's name and another place's coordinates; the
  // request then geocodes the new text instead.
  const pickupRef = useRef('');
  const destRef = useRef('');
  const setPickupText = useCallback((text) => {
    if (text !== pickupRef.current) setPickupCoords(null);
    pickupRef.current = text;
    setPickup(text);
  }, []);
  const setDestinationText = useCallback((text) => {
    if (text !== destRef.current) setDestCoords(null);
    destRef.current = text;
    setDestination(text);
  }, []);

  // Pre-fill pickup from GPS on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const pos = await resolveCurrentPosition();
        if (!cancelled && pos && !restoredRef.current) {
          pickupRef.current = pos.address || '';
          setPickup(pos.address || '');
          setPickupCoords(pos.coords);
        }
      } catch {
        // permission denied or offline - leave empty
      } finally {
        if (!cancelled) setLocating(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Standard fare for every vehicle on this route, so each ride card shows its
  // real price (not a fixed number) and the selected one is the bid floor.
  const [fares, setFares] = useState({});
  const [fareError, setFareError] = useState('');
  const [surge, setSurge] = useState(1); // demand-zone multiplier at the pickup
  // Why fares are higher now: { night, weather, demand, demandTier, combined }
  const [fareMultipliers, setFareMultipliers] = useState(null);
  const [routeKm, setRouteKm] = useState(null); // pickup to drop-off (A to B)
  useEffect(() => {
    if (step !== 'options' || !pickupCoords || !destCoords) {
      setFares({});
      setFareError('');
      setSurge(1);
      setFareMultipliers(null);
      // Keep the A-to-B km while bidding: the bids sheet shows Rs/km with it.
      if (step !== 'bidding') setRouteKm(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(VEHICLE_TYPES.map(async (v) => {
        try {
          const res = await userApi.getFareQuote({
            vehicleType: v.id,
            lat1: pickupCoords.lat, lng1: pickupCoords.lng,
            lat2: destCoords.lat, lng2: destCoords.lng,
          });
          if (res.data?.surge) setSurge(res.data.surge);
          if (res.data?.multipliers && !cancelled) setFareMultipliers(res.data.multipliers);
          if (res.data?.distanceKm) setRouteKm(res.data.distanceKm);
          return [v.id, res.data?.standardFare ?? null, null];
        } catch (err) {
          return [v.id, null, err?.message || null]; // server still enforces on create
        }
      }));
      if (cancelled) return;
      setFares(Object.fromEntries(entries.filter(([, f]) => f != null).map(([id, f]) => [id, f])));
      // e.g. "Pickup and drop-off are 1712 km apart..." - show it on the sheet.
      setFareError(entries.every(([, f]) => f == null) ? entries.find(([, , e]) => e)?.[2] || '' : '');
    })();
    return () => { cancelled = true; };
  }, [step, pickupCoords, destCoords]);

  useEffect(() => {
    setStandardFare(fares[vehicleId] ?? null);
  }, [fares, vehicleId]);

  // Poll bids while in bidding step
  useEffect(() => {
    if (step !== 'bidding' || !tripId) return;

    setBiddingTimedOut(false);

    const poll = async () => {
      try {
        const res = await bidApi.getForTrip(tripId);
        setBids(res.data || []);
      } catch {
        // network glitch - keep showing existing bids
      }
    };

    poll(); // immediate first fetch
    pollRef.current = setInterval(poll, 3000);

    // The backend widens the driver search ring once per minute over 3 tiers
    // (see config/dispatch.js). After the final tier (~3 min) with no bid, the
    // request is exhausted: stop polling, cancel the trip server-side, and stay
    // on the bidding step so BiddingSheet shows "No drivers found" (its own
    // countdown hits 0 at the same time). The rider taps back to try again.
    const expire = () => {
      clearInterval(pollRef.current);
      setBiddingTimedOut(true);
      if (tripId) tripApi.cancel(tripId).catch(() => {});
      setTripId(null);
      setBids([]);
    };
    expireRef.current = expire;
    timeoutRef.current = setTimeout(() => {
      // An accept is in flight: let it finish; acceptBid expires on failure.
      if (acceptingRef.current) {
        expiredDuringAcceptRef.current = true;
        return;
      }
      expire();
    }, biddingSeconds * 1000);

    return () => {
      clearInterval(pollRef.current);
      clearTimeout(timeoutRef.current);
      pollRef.current = null;
      timeoutRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, tripId]);

  // Resume the rider's trip after the app was closed mid-booking or mid-ride.
  // Without this the trip kept running server-side, invisible and
  // uncancellable, and every new booking was refused as "already active".
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let t;
      try {
        t = (await userApi.getActiveTrip())?.data;
      } catch {
        return; // offline — nothing to resume yet
      }
      if (cancelled || !t?._id) return;

      const toLatLng = (loc) => {
        const c = loc?.coordinates;
        return Array.isArray(c) && c.length === 2 ? { lat: c[1], lng: c[0] } : null;
      };

      if (t.status === 'pending') {
        const ageS = (Date.now() - new Date(t.createdAt).getTime()) / 1000;
        const left = Math.floor(BIDDING_WINDOW_S - ageS);
        if (left < 5) {
          // The search window is over; close it so the rider can book again.
          tripApi.cancel(t._id).catch(() => {});
          return;
        }
        setBiddingSeconds(left);
      }

      restoredRef.current = true;
      pickupRef.current = t.pickup?.address || '';
      destRef.current = t.dropoff?.address || '';
      setPickup(pickupRef.current);
      setDestination(destRef.current);
      setPickupCoords(toLatLng(t.pickup?.location));
      setDestCoords(toLatLng(t.dropoff?.location));
      if (t.vehicleType) setVehicleId(t.vehicleType);
      if (t.offeredPrice != null) setOfferedPrice(String(t.offeredPrice));
      if (t.paymentMethod) setPayment(t.paymentMethod);
      setTripId(t._id);

      if (t.status === 'pending') {
        setStep('bidding');
      } else {
        // Accepted / arriving / started: rebuild the accepted-bid view from
        // the trip (it carries the populated driver and the agreed fare).
        setActiveTrip(t);
        setAcceptedBid({ _id: t.acceptedBidId || `trip-${t._id}`, amount: t.finalPrice ?? t.offeredPrice, driverId: t.driverId });
        setTripStatus(t.status);
        setStep('active');
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (step === 'bidding') {
      setAcceptedBid(null);
      setBids([]);
    }
  }, [step]);

  // Poll trip status every 5s while on active trip
  useEffect(() => {
    if (step !== 'active' || !tripId) return;

    const poll = async () => {
      try {
        const res = await tripApi.getById(tripId);
        if (res.data) setActiveTrip(res.data);
        const status = res.data?.status;
        if (status) setTripStatus(status);
        if (status === 'cancelled') {
          clearInterval(tripStatusPollRef.current);
          reset();
          if (res.data?.cancelledBy === 'driver') {
            notify('Your driver cancelled', 'Sorry about that. Please request the ride again. Other drivers nearby can bid.');
          }
        } else if (status === 'completed') {
          clearInterval(tripStatusPollRef.current);
          // Stay on 'active' step so user sees completed state and can rate
        }
      } catch {}
    };

    poll();
    tripStatusPollRef.current = setInterval(poll, 5000);
    return () => clearInterval(tripStatusPollRef.current);
  }, [step, tripId]);

  const reset = useCallback(() => {
    setStep('home');
    destRef.current = '';
    setDestination('');
    setDestCoords(null);
    setVehicleId('tuktuk');
    setOfferedPrice('');
    setAcceptedBid(null);
    setTripStatus('arriving');
    setTripId(null);
    setActiveTrip(null);
    setBids([]);
    setTripError('');
    setBiddingTimedOut(false);
    clearInterval(pollRef.current);
    clearTimeout(timeoutRef.current);
    clearInterval(tripStatusPollRef.current);
  }, []);

  const goBack = useCallback(() => {
    if (step === 'search') setStep('home');
    else if (step === 'map-pick') setStep('search');
    else if (step === 'options') setStep('search');
    else if (step === 'bidding') {
      // Cancel trip if exists
      if (tripId) tripApi.cancel(tripId).catch(() => {});
      setTripId(null);
      setBids([]);
      setStep('options');
    } else if (step === 'active') reset();
  }, [step, tripId, reset]);

  // Rider cancels an accepted / arriving trip. Must reach the server, or the
  // driver keeps heading to the pickup and the rider's next booking is
  // rejected as "already have an active trip". Throws so the UI can tell.
  // Returns the cancellation standing after this cancel (or null).
  const cancelActive = useCallback(async () => {
    let standing = null;
    if (tripId) standing = (await tripApi.cancel(tripId))?.data?.standing || null;
    reset();
    return standing;
  }, [tripId, reset]);

  const requestRide = useCallback(async () => {
    if (!destination.trim()) return;
    const price = Number(offeredPrice);
    // The server checks the fare floor (standard fare); short rides can be
    // under Rs 50 now, so don't silently drop them here.
    if (!price || price <= 0) return;

    setTripError('');
    setCreatingTrip(true);

    try {
      let pCoords = pickupCoords;
      let dCoords = destCoords;

      if (!pCoords && pickup) {
        const r = await Location.geocodeAsync(pickup);
        if (r?.[0]) pCoords = { lat: r[0].latitude, lng: r[0].longitude };
      }
      if (!dCoords && destination) {
        const r = await Location.geocodeAsync(destination);
        if (r?.[0]) dCoords = { lat: r[0].latitude, lng: r[0].longitude };
      }

      if (!pCoords || !dCoords) {
        setTripError('Could not determine location. Use the map pin to set pickup and destination.');
        setCreatingTrip(false);
        return;
      }

      const res = await tripApi.create({
        pickup: {
          address: pickup,
          location: { type: 'Point', coordinates: [pCoords.lng, pCoords.lat] },
        },
        dropoff: {
          address: destination,
          location: { type: 'Point', coordinates: [dCoords.lng, dCoords.lat] },
        },
        vehicleType: vehicleId,
        offeredPrice: price,
        paymentMethod: payment,
      });

      setBiddingSeconds(BIDDING_WINDOW_S);
      setTripId(res.data._id);
      setStep('bidding');
    } catch (err) {
      setTripError(err.message || 'Failed to create trip. Please try again.');
    } finally {
      setCreatingTrip(false);
    }
  }, [destination, offeredPrice, pickup, pickupCoords, destCoords, vehicleId, payment]);

  const acceptBid = useCallback(async (bid) => {
    if (acceptingRef.current) return; // double tap
    acceptingRef.current = true;
    expiredDuringAcceptRef.current = false;
    try {
      await bidApi.accept(bid._id);
      clearTimeout(timeoutRef.current);
      clearInterval(pollRef.current);
      setAcceptedBid(bid);
      setStep('active');
      setTripStatus('accepted');
    } catch (err) {
      setTripError(err.message || 'Failed to accept bid.');
      if (expiredDuringAcceptRef.current) expireRef.current?.();
    } finally {
      acceptingRef.current = false;
      expiredDuringAcceptRef.current = false;
    }
  }, []);

  return {
    step,
    setStep,
    pickup,
    setPickup: setPickupText,
    pickupCoords,
    setPickupCoords,
    destination,
    setDestination: setDestinationText,
    destCoords,
    setDestCoords,
    vehicleId,
    setVehicleId,
    offeredPrice,
    setOfferedPrice,
    payment,
    setPayment,
    acceptedBid,
    activeTrip,
    tripStatus,
    setTripStatus,
    locating,
    standardFare,
    fares,
    fareError,
    surge,
    fareMultipliers,
    routeKm,
    tripId,
    bids,
    creatingTrip,
    tripError,
    biddingTimedOut,
    biddingSeconds,
    goBack,
    reset,
    cancelActive,
    requestRide,
    acceptBid,
  };
}
