import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { bidApi, tripApi } from '../../api/trip.api';
import { userApi } from '../../api/user.api';
import { openGoogleMaps } from '../../utils/openNavigation';
import { toLatLng } from '../../utils/geo';
import { atDropoff } from '../../utils/tripWatch';
import {
  handleTripFix,
  onTripWatchEvent,
  startTripWatch,
  stopTripWatch,
  syncTripWatch,
} from '../../tasks/tripWatchTask';

// Trip statuses that mean "this driver currently has a live job"
const ACTIVE_TRIP_STATUSES = ['accepted', 'arriving', 'started'];

// The driver's steps. "On the way" is set automatically when a trip becomes
// active, so the button goes: I've arrived -> Start trip -> Complete trip.
export function tripStep(trip) {
  if (!trip) return null;
  if (trip.status === 'started') return 'onTrip';
  if (trip.status === 'completed') return 'done';
  return trip.arrivedAt ? 'arrived' : 'toPickup';
}

export const ACTION_LABEL = {
  toPickup: "I've arrived",
  arrived: 'Start trip',
  onTrip: 'Complete trip',
};

// Where "Navigate" should take the driver right now.
export function navTarget(trip) {
  if (!trip) return null;
  return trip.status === 'started' ? toLatLng(trip.dropoff) : toLatLng(trip.pickup);
}

/**
 * Drives the entire driver workspace:
 *  - online/offline (with GPS push to the backend)
 *  - polling nearby ride requests while online & idle
 *  - placing bids
 *  - detecting an accepted bid and driving that trip to completion
 */
export default function useDriverFlow(initialOnline = false) {
  const [online, setOnline] = useState(initialOnline);
  const [togglingOnline, setTogglingOnline] = useState(false);
  const [coords, setCoords] = useState(null);

  const [nearbyTrips, setNearbyTrips] = useState([]);
  const [loadingTrips, setLoadingTrips] = useState(false);
  const [bidTripIds, setBidTripIds] = useState([]); // trips I've already bid on
  const [error, setError] = useState('');
  // Top-up balance and Tempu fee settings: { topupBalance, feePercent, minBalance }
  const [feeInfo, setFeeInfo] = useState(null);

  const [activeTripId, setActiveTripId] = useState(null);
  const [activeTrip, setActiveTrip] = useState(null);
  const [advancing, setAdvancing] = useState(false);
  // Latest trip-watch action ('arrive' | 'start' | 'remindStart' | 'nearDropoff')
  // for the screen to show a banner; 'background' | 'foreground' tracking mode.
  const [watchEvent, setWatchEvent] = useState(null);
  const [watchMode, setWatchMode] = useState(null);

  const coordsRef = useRef(null);
  const watchRef = useRef(null);
  const activeTripIdRef = useRef(null);
  activeTripIdRef.current = activeTripId;
  // Google Maps is opened once per leg (to pickup, then to drop-off).
  const navOpenedRef = useRef({});

  // Location: acquire + watch + push to backend while online
  useEffect(() => {
    if (!online) {
      watchRef.current?.remove?.();
      watchRef.current = null;
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (cancelled) return;
        if (status !== 'granted') {
          setError('Location permission is required to go online.');
          return;
        }
        const first = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (cancelled) return;
        const c = { lat: first.coords.latitude, lng: first.coords.longitude };
        coordsRef.current = c;
        setCoords(c);
        userApi.updateDriverLocation(c).catch(() => {});

        const sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, distanceInterval: 30, timeInterval: 8000 },
          (loc) => {
            const next = { lat: loc.coords.latitude, lng: loc.coords.longitude };
            coordsRef.current = next;
            setCoords(next);
            userApi.updateDriverLocation(next).catch(() => {});
            // During a live trip the same arrive/start rules run here too, so
            // the screen reacts at once even without background permission.
            if (activeTripIdRef.current) {
              handleTripFix({ ...next, accuracy: loc.coords.accuracy, time: loc.timestamp }).catch(() => {});
            }
          }
        );
        // Went offline / unmounted while the watcher was starting: cleanup
        // already ran, so stop it here or it keeps pushing location.
        if (cancelled) {
          sub.remove();
          return;
        }
        watchRef.current = sub;
      } catch {
        if (!cancelled) setError('Could not get your location. Turn on location services.');
      }
    })();
    return () => {
      cancelled = true;
      watchRef.current?.remove?.();
      watchRef.current = null;
    };
  }, [online]);

  const refreshFee = useCallback(async () => {
    try {
      const r = await userApi.getMyEarnings();
      if (r?.data) {
        setFeeInfo({
          topupBalance: Number(r.data.topupBalance || 0),
          feePercent: r.data.feePercent,
          minBalance: r.data.minBalance,
        });
      }
    } catch {
      // keep last known
    }
  }, []);

  // Load on start, after each trip, and every 30 s while online.
  useEffect(() => {
    refreshFee();
    if (!online) return undefined;
    const id = setInterval(refreshFee, 30000);
    return () => clearInterval(id);
  }, [refreshFee, online, activeTripId]);

  // Manual refresh (pull-to-refresh) of the nearby-trips list.
  const refreshNearby = useCallback(async () => {
    refreshFee();
    const c = coordsRef.current;
    if (!c) return;
    setLoadingTrips(true);
    try {
      const res = await userApi.getNearbyTrips({ longitude: c.lng, latitude: c.lat });
      setNearbyTrips(res.data || []);
      setError('');
    } catch (err) {
      setError(err.message || '');
    } finally {
      setLoadingTrips(false);
    }
  }, []);

  // Poll nearby trips while online and not already driving
  useEffect(() => {
    if (!online || activeTripId) {
      setNearbyTrips([]);
      return;
    }
    let stop = false;
    const poll = async () => {
      const c = coordsRef.current;
      try {
        if (!c) return; // no GPS fix yet; finally still clears the spinner
        const res = await userApi.getNearbyTrips({ longitude: c.lng, latitude: c.lat });
        if (!stop) {
          setNearbyTrips(res.data || []);
          setError('');
        }
      } catch (err) {
        if (!stop) setError(err.message || '');
      } finally {
        if (!stop) setLoadingTrips(false);
      }
    };
    setLoadingTrips(true);
    poll();
    const id = setInterval(poll, 5000);
    return () => {
      stop = true;
      clearInterval(id);
    };
    // Only restart when the first GPS fix arrives, not on every fix (that
    // rebuilt the interval and flashed the spinner each time).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, activeTripId, !!coords]);

  // Detect an accepted bid → promote it to the active trip
  useEffect(() => {
    if (activeTripId) return;
    let stop = false;
    const check = async () => {
      try {
        const res = await bidApi.getMyBids({ status: 'accepted', limit: 5 });
        const bids = res.data?.bids || [];
        const live = bids.find((b) => ACTIVE_TRIP_STATUSES.includes(b.tripId?.status));
        if (!stop && live?.tripId?._id) setActiveTripId(live.tripId._id);
      } catch {
        // ignore - try again next tick
      }
    };
    check();
    const id = setInterval(check, 5000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [activeTripId]);

  // Drive the active trip: poll its status until terminal
  useEffect(() => {
    if (!activeTripId) {
      setActiveTrip(null);
      return;
    }
    let stop = false;
    const poll = async () => {
      try {
        const res = await tripApi.getById(activeTripId);
        if (stop) return;
        setActiveTrip(res.data);
        if (res.data?.status === 'cancelled') {
          setActiveTripId(null);
        }
      } catch {
        // keep last known state on transient errors
      }
    };
    poll();
    const id = setInterval(poll, 4000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [activeTripId]);

  const toggleOnline = useCallback(async (val) => {
    setTogglingOnline(true);
    setError('');
    try {
      if (val) await userApi.goOnline();
      else await userApi.goOffline();
      setOnline(val);
    } catch (err) {
      setError(err.message || 'Could not update status.');
      refreshFee();
      throw err;
    } finally {
      setTogglingOnline(false);
    }
  }, [refreshFee]);

  const placeBid = useCallback(async (tripId, amount, message) => {
    try {
      await bidApi.create({ tripId, amount: Number(amount), message });
    } catch (err) {
      refreshFee();
      throw err;
    }
    setBidTripIds((prev) => (prev.includes(tripId) ? prev : [...prev, tripId]));
  }, [refreshFee]);

  // The PUT responses aren't populated: merge so rider name / phone stay.
  const mergeTrip = useCallback((data) => {
    if (!data) return;
    setActiveTrip((prev) => ({
      ...prev,
      ...data,
      userId: prev?.userId && typeof prev.userId === 'object' ? prev.userId : data.userId,
    }));
  }, []);

  const navigate = useCallback((trip = activeTrip) => {
    const to = navTarget(trip);
    if (to) openGoogleMaps({ to, vehicle: trip.vehicleType });
  }, [activeTrip]);

  // A trip just became live: mark "on the way", start watching location,
  // and open Google Maps to the pickup.
  useEffect(() => {
    if (!activeTrip?._id) return;
    const id = activeTrip._id;
    if (activeTrip.status === 'accepted') {
      tripApi.updateStatus(id, 'arriving').then((r) => mergeTrip(r.data)).catch(() => {});
    }
    if (['accepted', 'arriving', 'started'].includes(activeTrip.status)) {
      startTripWatch(activeTrip).then(setWatchMode).catch(() => setWatchMode('foreground'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTrip?._id]);

  // Open Google Maps once for each leg: to the pickup, then to the drop-off.
  useEffect(() => {
    if (!activeTrip?._id) return;
    const leg = activeTrip.status === 'started' ? 'dropoff'
      : ['accepted', 'arriving'].includes(activeTrip.status) && !activeTrip.arrivedAt ? 'pickup'
      : null;
    if (!leg) return;
    const key = `${activeTrip._id}:${leg}`;
    if (navOpenedRef.current[key]) return;
    navOpenedRef.current[key] = true;
    navigate(activeTrip);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTrip?._id, activeTrip?.status, !!activeTrip?.arrivedAt]);

  // Keep the watcher's copy of the trip current; stop it when the trip ends.
  useEffect(() => {
    if (!activeTrip) return;
    if (['completed', 'cancelled'].includes(activeTrip.status)) {
      stopTripWatch();
    } else {
      syncTripWatch(activeTrip);
    }
  }, [activeTrip]);

  // No live trip when the app opens: stop any watcher left from a crash.
  useEffect(() => {
    if (!activeTripId) stopTripWatch();
  }, [activeTripId]);

  // Actions taken by the watcher (background or foreground) show up at once.
  useEffect(() => onTripWatchEvent(({ action, trip }) => {
    if (trip?._id !== activeTripIdRef.current) return;
    setWatchEvent(action);
    if (action === 'arrive' || action === 'start') mergeTrip(trip);
  }), [mergeTrip]);

  // Coming back from Google Maps: refresh the trip right away.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const id = activeTripIdRef.current;
      if (state !== 'active' || !id) return;
      tripApi.getById(id).then((r) => r.data && setActiveTrip(r.data)).catch(() => {});
    });
    return () => sub.remove();
  }, []);

  const advanceTrip = useCallback(async () => {
    if (!activeTrip) return;
    const step = tripStep(activeTrip);
    if (!ACTION_LABEL[step]) return;
    setAdvancing(true);
    try {
      const res = step === 'toPickup'
        ? await tripApi.markArrived(activeTrip._id)
        : await tripApi.updateStatus(activeTrip._id, step === 'arrived' ? 'started' : 'completed');
      mergeTrip(res.data);
      setWatchEvent(null);
    } catch (err) {
      setError(err.message || 'Could not update trip.');
      throw err;
    } finally {
      setAdvancing(false);
    }
  }, [activeTrip]);

  const finishActiveTrip = useCallback(() => {
    stopTripWatch();
    setActiveTripId(null);
    setActiveTrip(null);
    setBidTripIds([]);
    setWatchEvent(null);
    setWatchMode(null);
  }, []);

  // Driver backs out before the trip starts. Returns the cancellation standing
  // ({recent, limit, blocked, blockedUntil}) so the screen can explain it.
  const cancelActiveTrip = useCallback(async (reason) => {
    if (!activeTrip) return null;
    const res = await tripApi.driverCancel(activeTrip._id, reason);
    finishActiveTrip();
    const standing = res?.data?.standing || null;
    if (standing?.blocked) setOnline(false);
    return standing;
  }, [activeTrip, finishActiveTrip]);

  return {
    cancelActiveTrip,
    online,
    togglingOnline,
    toggleOnline,
    coords,
    refreshNearby,
    nearbyTrips,
    loadingTrips,
    bidTripIds,
    error,
    feeInfo,
    refreshFee,
    placeBid,
    activeTrip,
    advancing,
    advanceTrip,
    finishActiveTrip,
    navigate,
    watchEvent,
    watchMode,
    atDropoff: !!activeTrip && activeTrip.status === 'started' && atDropoff(activeTrip, coords),
  };
}
