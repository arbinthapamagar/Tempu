// Today's ride for a plan: where the driver is, stops before pickup, ETAs,
// picked up / dropped, and the day's timeline. Polls while on screen.
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import { userApi } from '../../api/user.api';
import { colors, radius, spacing, type } from '../../theme';
import { timeLabel } from './TimePicker';

const POLL_MS = 15000;

const ok = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);
const toLL = (p) => ({ latitude: p.lat, longitude: p.lng });
const shortPlace = (address, fallback) => String(address || fallback).split(',')[0].trim();
const mins = (n) => `about ${Math.max(1, Math.round(n))} min`;

// "07:52" in Nepal time.
function clock(value) {
  if (!value) return null;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kathmandu', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(new Date(value));
  } catch {
    return null;
  }
}

// Going: home -> place. Return: place -> home.
const dropPlace = (live, leg) => (leg === 'return' ? live.pickup?.address : live.dropoff?.address);

function statusOf(live, name) {
  const cur = live.current;
  if (!cur) return null;
  const trip = live.trip;
  const place = shortPlace(dropPlace(live, cur.leg), cur.leg === 'return' ? 'home' : 'the drop-off');
  if (cur.state === 'waiting') {
    if (!live.driver) return { icon: 'time-outline', text: 'Finding your driver for today' };
    if (!trip) return { icon: 'time-outline', text: `Ride at ${timeLabel(cur.time)}` };
    const eta = trip.pickupEtaMin != null ? ` · ${mins(trip.pickupEtaMin)}` : '';
    if (!trip.stopsBeforePickup) return { icon: 'navigate', text: `Driver is next to pick up ${name}${eta}` };
    const n = trip.stopsBeforePickup;
    return { icon: 'navigate', text: `Driver on the way · ${n} stop${n === 1 ? '' : 's'} before ${name}${eta}` };
  }
  if (cur.state === 'picked') {
    const eta = trip?.dropoffEtaMin != null ? ` in ${mins(trip.dropoffEtaMin)}` : '';
    return { icon: 'car', text: `${name} is in the Tempu · reaches ${place}${eta}` };
  }
  if (cur.state === 'dropped') {
    const at = clock(cur.droppedAt);
    return { icon: 'checkmark-circle', color: colors.success, text: `Reached ${place}${at ? ` at ${at}` : ''}` };
  }
  if (cur.state === 'skipped') {
    const all = (live.legs || []).every((l) => l.state === 'skipped');
    return { icon: 'close-circle-outline', color: colors.textMuted, text: all ? 'No ride today (skipped)' : 'Return ride skipped today' };
  }
  if (cur.state === 'no_show') return { icon: 'alert-circle-outline', color: colors.warn, text: 'Ride missed today' };
  return null;
}

const STATE_TEXT = { waiting: null, picked: 'in the Tempu', skipped: 'skipped', no_show: 'missed' };

function legLine(l) {
  const picked = clock(l.pickedAt);
  const dropped = clock(l.droppedAt);
  if (picked || dropped) return [picked && `picked ${picked}`, dropped && `dropped ${dropped}`].filter(Boolean).join(', ');
  return STATE_TEXT[l.state] || null;
}

function LiveMap({ live }) {
  const mapRef = useRef(null);
  const loc = live.driver?.location;
  const points = [loc, live.pickup, live.dropoff].filter(ok);
  const key = points.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join('|');

  useEffect(() => {
    if (points.length < 2) return undefined;
    const t = setTimeout(() => mapRef.current?.fitToCoordinates(points.map(toLL), {
      edgePadding: { top: 40, right: 40, bottom: 40, left: 40 }, animated: false,
    }), 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!points.length) return null;
  const first = points[0];
  return (
    <View style={styles.mapBox}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
        initialRegion={{ latitude: first.lat, longitude: first.lng, latitudeDelta: 0.04, longitudeDelta: 0.04 }}
        scrollEnabled={false}
        zoomEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        showsCompass={false}
      >
        {ok(live.pickup) && (
          <Marker coordinate={toLL(live.pickup)} title="Pickup" anchor={{ x: 0.5, y: 0.5 }}>
            <View style={[styles.pin, { backgroundColor: colors.success }]} />
          </Marker>
        )}
        {ok(live.dropoff) && (
          <Marker coordinate={toLL(live.dropoff)} title="Drop-off" anchor={{ x: 0.5, y: 0.5 }}>
            <View style={[styles.pin, { backgroundColor: colors.text }]} />
          </Marker>
        )}
        {ok(loc) && (
          <Marker coordinate={toLL(loc)} title={live.driver?.name || 'Driver'} anchor={{ x: 0.5, y: 0.5 }}>
            <View style={styles.driverPin}>
              <Ionicons name="car" size={14} color="#fff" />
            </View>
          </Marker>
        )}
      </MapView>
      {!ok(loc) ? (
        <View style={styles.mapNote}>
          <Text style={styles.mapNoteText}>Location shows when the driver starts the ride</Text>
        </View>
      ) : null}
    </View>
  );
}

export default function LiveRide({ sub }) {
  const [live, setLive] = useState(null);
  const name = sub.riderName || sub.childName || 'you';

  const load = useCallback(async () => {
    try {
      const res = await userApi.getSubscriptionLive(sub._id);
      setLive(res.data || null);
    } catch {
      // keep the last view
    }
  }, [sub._id]);

  // Poll while mounted and the app is in front.
  useEffect(() => {
    let timer = null;
    const start = () => { if (!timer) { load(); timer = setInterval(load, POLL_MS); } };
    const stop = () => { clearInterval(timer); timer = null; };
    start();
    const s = AppState.addEventListener('change', (st) => (st === 'active' ? start() : stop()));
    return () => { stop(); s.remove(); };
  }, [load]);

  if (!live?.rideToday) return null;
  const status = statusOf(live, name);
  const cur = live.current;
  const moving = cur && (cur.state === 'waiting' || cur.state === 'picked');
  const phone = live.driver?.phone;
  const others = live.trip?.sharedWith || 0;

  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <View style={styles.liveDot} />
        <Text style={styles.eyebrow}>Live ride</Text>
        {live.driver ? (
          <Text style={styles.driver} numberOfLines={1}>
            {[live.driver.name, live.driver.vehiclePlate].filter(Boolean).join(' · ')}
            {live.driver.cover ? ' (cover)' : ''}
          </Text>
        ) : null}
      </View>

      {status ? (
        <View style={styles.statusRow}>
          <Ionicons name={status.icon} size={20} color={status.color || colors.primary} />
          <Text style={styles.status}>{status.text}</Text>
        </View>
      ) : null}
      {moving && others > 0 ? (
        <Text style={styles.small}>Shared with {others} other rider{others === 1 ? '' : 's'}</Text>
      ) : null}

      {moving && live.driver ? <LiveMap live={live} /> : null}

      {(live.legs || []).length ? (
        <View style={styles.timeline}>
          {live.legs.map((l) => {
            const line = legLine(l);
            const done = l.state === 'dropped';
            return (
              <View key={l.leg} style={styles.legRow}>
                <Ionicons
                  name={done ? 'checkmark-circle' : l.state === 'picked' ? 'ellipse' : 'ellipse-outline'}
                  size={14}
                  color={done ? colors.success : l.state === 'picked' ? colors.primary : colors.textFaint}
                />
                <Text style={styles.legText}>
                  <Text style={styles.legName}>{l.leg === 'return' ? 'Return' : 'Going'} {l.time || '--:--'}</Text>
                  {line ? ` (${line})` : ''}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {phone && moving ? (
        <Pressable style={styles.callBtn} onPress={() => Linking.openURL(`tel:${phone}`).catch(() => {})}>
          <Ionicons name="call" size={16} color="#fff" />
          <Text style={styles.callText}>Call driver</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.background, padding: spacing.md, gap: spacing.sm,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  eyebrow: { ...type.eyebrow, color: colors.text },
  driver: { ...type.caption, color: colors.textMuted, flex: 1, textAlign: 'right' },
  statusRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  status: { ...type.bodyBold, color: colors.text, flex: 1 },
  small: { ...type.caption, color: colors.textMuted },
  mapBox: { height: 170, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surfaceMuted },
  mapNote: {
    position: 'absolute', left: spacing.sm, right: spacing.sm, bottom: spacing.sm,
    backgroundColor: colors.surface, borderRadius: radius.md, paddingVertical: 6, paddingHorizontal: spacing.sm,
  },
  mapNoteText: { ...type.caption, color: colors.textMuted, textAlign: 'center' },
  pin: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: '#fff' },
  driverPin: {
    width: 28, height: 28, borderRadius: 14, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff',
  },
  timeline: { gap: 6, paddingTop: spacing.xs },
  legRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  legText: { ...type.small, color: colors.textMuted, flex: 1 },
  legName: { ...type.small, fontFamily: type.bodyBold.fontFamily, color: colors.text },
  callBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    paddingVertical: spacing.sm + 2, borderRadius: radius.lg, backgroundColor: colors.success,
  },
  callText: { ...type.bodyBold, color: '#fff' },
});
