// Background trip watch for drivers.
//
// While a trip is live the driver is usually in Google Maps, so Tempu is in
// the background. This task keeps receiving location there (Android shows a
// "trip in progress" notification while it runs), pushes it to the backend,
// and marks Arrived / auto-starts the trip using utils/tripWatch rules.
//
// It must be defined at module load (imported from index.js) so Android can
// run it even after the JS app was torn down.

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Alert, Platform } from 'react-native';
import { tokenStore } from '../api/tokenStore';
import { tripApi } from '../api/trip.api';
import { userApi } from '../api/user.api';
import { emptyMemory, evaluateFix } from '../utils/tripWatch';

export const TRIP_WATCH_TASK = 'tempu-trip-watch';
const SNAPSHOT_KEY = 'tempu_trip_watch';

const NOTE = {
  title: 'Tempu: trip in progress',
  toPickup: 'Heading to the rider. Tempu marks you arrived at the pickup.',
  arrived: 'You have arrived. The trip starts when you drive off with the rider.',
  remind: 'Did the rider get in? Open Tempu and tap Start trip.',
  started: 'Trip started. Drive safely.',
  dropoff: "You're at the drop-off. Open Tempu to complete the trip.",
};

// Listeners in the open app (useDriverFlow) get each action immediately.
const listeners = new Set();
export function onTripWatchEvent(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit(event) {
  listeners.forEach((fn) => {
    try { fn(event); } catch {}
  });
}

// Snapshot = the live trip's essentials + the rule memory, persisted so a
// restarted background task carries on where it left off.
async function readSnapshot() {
  try {
    const raw = await AsyncStorage.getItem(SNAPSHOT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
async function writeSnapshot(snap) {
  await AsyncStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snap)).catch(() => {});
}

function tripEssentials(trip) {
  return {
    _id: trip._id,
    status: trip.status,
    arrivedAt: trip.arrivedAt || null,
    vehicleType: trip.vehicleType,
    pickup: trip.pickup,
    dropoff: trip.dropoff,
  };
}

function noteFor(trip) {
  if (trip.status === 'started') return NOTE.started;
  return trip.arrivedAt ? NOTE.arrived : NOTE.toPickup;
}

async function updateNotice(body) {
  // Re-starting updates the foreground-service notification text in place.
  await startUpdates(body).catch(() => {});
}

function startUpdates(body) {
  return Location.startLocationUpdatesAsync(TRIP_WATCH_TASK, {
    accuracy: Location.Accuracy.High,
    distanceInterval: 15,
    timeInterval: 5000,
    pausesUpdatesAutomatically: false,
    activityType: Location.ActivityType.AutomotiveNavigation,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: NOTE.title,
      notificationBody: body,
      notificationColor: '#0F5C3A',
      killServiceOnDestroy: false,
    },
  });
}

/**
 * Run one fix through the rules and act on the result. Shared by the
 * background task and the foreground watch in useDriverFlow.
 */
export async function handleTripFix(fix) {
  const snap = await readSnapshot();
  if (!snap?.trip) return null;
  const { action, memory } = evaluateFix(snap.trip, fix, snap.memory);
  snap.memory = memory;

  if (!tokenStore.get().accessToken) await tokenStore.load().catch(() => {});

  try {
    if (action === 'arrive') {
      const res = await tripApi.markArrived(snap.trip._id);
      snap.trip = { ...snap.trip, ...tripEssentials({ ...snap.trip, ...res.data }) };
      await updateNotice(NOTE.arrived);
    } else if (action === 'start') {
      const res = await tripApi.updateStatus(snap.trip._id, 'started', 'auto');
      snap.trip = { ...snap.trip, ...tripEssentials({ ...snap.trip, ...res.data }) };
      await updateNotice(NOTE.started);
    } else if (action === 'remindStart') {
      await updateNotice(NOTE.remind);
    } else if (action === 'nearDropoff') {
      await updateNotice(NOTE.dropoff);
    }
  } catch {
    // Server refused or offline: let the rule fire again on a later fix.
    if (action) snap.memory = { ...memory, fired: { ...memory.fired, [action]: false } };
  }

  await writeSnapshot(snap);
  if (action) emit({ action, trip: snap.trip });
  return action;
}

async function onLocations({ data, error }) {
  if (error || !data?.locations?.length) return;
  const loc = data.locations[data.locations.length - 1];
  const fix = {
    lat: loc.coords.latitude,
    lng: loc.coords.longitude,
    accuracy: loc.coords.accuracy,
    time: loc.timestamp,
  };
  if (!tokenStore.get().accessToken) await tokenStore.load().catch(() => {});
  userApi.updateDriverLocation(fix).catch(() => {});
  await handleTripFix(fix);
}

// Background location tasks exist only in the native app.
if (Platform.OS !== 'web') {
  TaskManager.defineTask(TRIP_WATCH_TASK, onLocations);
}

// Asked once, right before the system "Allow all the time" prompt, so the
// driver knows why Tempu wants it.
function explainBackground() {
  return new Promise((resolve) => {
    Alert.alert(
      'Keep tracking while you navigate',
      'While you follow Google Maps, Tempu marks you arrived at the pickup and starts the trip when you drive off with the rider. On the next screen choose "Allow all the time". Tracking stops when the trip ends.',
      [
        { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Continue', onPress: () => resolve(true) },
      ],
      { cancelable: false }
    );
  });
}

/**
 * Start (or refresh) watching a live trip. Returns 'background' when the
 * background task runs, 'foreground' when only the open app can watch
 * (permission denied / web), so callers know what to expect.
 */
export async function startTripWatch(trip) {
  const prev = await readSnapshot();
  const sameTrip = prev?.trip?._id === trip._id;
  await writeSnapshot({
    trip: tripEssentials(trip),
    memory: sameTrip ? prev.memory : emptyMemory(),
  });
  if (Platform.OS === 'web') return 'foreground';

  try {
    const fg = await Location.getForegroundPermissionsAsync();
    if (fg.status !== 'granted') return 'foreground';
    let bg = await Location.getBackgroundPermissionsAsync();
    if (bg.status !== 'granted' && bg.canAskAgain && (await explainBackground())) {
      bg = await Location.requestBackgroundPermissionsAsync();
    }
    if (bg.status !== 'granted') return 'foreground';
    await startUpdates(noteFor(trip));
    return 'background';
  } catch {
    return 'foreground';
  }
}

// Keep the snapshot in step with server-side changes (driver tapped a button,
// or polling saw a new status) without resetting the rule memory.
export async function syncTripWatch(trip) {
  const snap = await readSnapshot();
  if (!snap?.trip || snap.trip._id !== trip._id) return;
  const changed = snap.trip.status !== trip.status || !!snap.trip.arrivedAt !== !!trip.arrivedAt;
  snap.trip = tripEssentials(trip);
  await writeSnapshot(snap);
  if (changed && Platform.OS !== 'web') {
    const running = await Location.hasStartedLocationUpdatesAsync(TRIP_WATCH_TASK).catch(() => false);
    if (running) await updateNotice(noteFor(trip));
  }
}

export async function stopTripWatch() {
  await AsyncStorage.removeItem(SNAPSHOT_KEY).catch(() => {});
  if (Platform.OS === 'web') return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(TRIP_WATCH_TASK)) {
      await Location.stopLocationUpdatesAsync(TRIP_WATCH_TASK);
    }
  } catch {}
}
