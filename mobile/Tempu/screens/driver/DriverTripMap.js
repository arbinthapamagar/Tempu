// In-app route for the driver's live trip: the road to the pickup (before the
// trip starts) or to the drop-off (after), the next turn, time and distance,
// and the full turn-by-turn list. The route is fetched again as the driver
// moves, so "next turn" always counts from where they are now.
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { userApi } from '../../api/user.api';
import MapLayers, { useMapLayer } from '../../components/MapLayers';
import { colors, radius, shadow } from '../../theme';
import { fonts } from '../../theme/type';
import { metersBetween, toLatLng } from '../../utils/geo';

const REFETCH_AFTER_M = 60;     // moved this far since the last route → reroute
const MIN_REFETCH_MS = 12000;   // but not more often than this

// Google / OSRM maneuver -> arrow icon.
export function maneuverIcon(m = '') {
  const s = String(m || '');
  if (s.includes('uturn')) return s.includes('right') ? 'arrow-u-right-top' : 'arrow-u-left-top';
  if (s.includes('roundabout') || s.includes('rotary')) return s.includes('left') ? 'rotate-left' : 'rotate-right';
  if (s.includes('sharp-left')) return 'arrow-bottom-left';
  if (s.includes('sharp-right')) return 'arrow-bottom-right';
  if (s.includes('slight-left') || s.includes('keep-left') || s.includes('fork-left') || s.includes('ramp-left')) return 'arrow-top-left';
  if (s.includes('slight-right') || s.includes('keep-right') || s.includes('fork-right') || s.includes('ramp-right')) return 'arrow-top-right';
  if (s.includes('left')) return 'arrow-left-top';
  if (s.includes('right')) return 'arrow-right-top';
  if (s.includes('arrive')) return 'flag-checkered';
  return 'arrow-up';
}

const toLL = (p) => (p ? { latitude: p.lat, longitude: p.lng } : null);

export default function DriverTripMap({ trip, coords, onTrip }) {
  const mapRef = useRef(null);
  const layer = useMapLayer();
  const target = toLatLng(onTrip ? trip.dropoff : trip.pickup);
  const pickup = toLatLng(trip.pickup);
  // Before the driver's GPS is known, route from the pickup once on the trip.
  const from = coords || (onTrip ? pickup : null);

  const [route, setRoute] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const last = useRef({ from: null, at: 0, key: '' });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!from || !target) return;
    const key = `${target.lat},${target.lng}`;
    const prev = last.current;
    const moved = prev.from ? metersBetween(prev.from, from) : Infinity;
    const sameTarget = prev.key === key;
    if (sameTarget && moved < REFETCH_AFTER_M) return;
    const wait = sameTarget ? MIN_REFETCH_MS - (Date.now() - prev.at) : 0;
    if (wait > 0) {
      // Moved, but too soon after the last lookup: try again when allowed.
      const t = setTimeout(() => setRetry((n) => n + 1), wait + 50);
      return () => clearTimeout(t);
    }
    last.current = { from, at: Date.now(), key };
    if (!sameTarget) setRoute(null);
    let cancelled = false;
    userApi.geoDirections(from, target)
      .then((res) => {
        if (cancelled || !res?.data) return;
        setRoute(res.data);
        // Keep the driver and the rest of the road in view.
        const pts = [toLL(from), toLL(target)];
        setTimeout(() => mapRef.current?.fitToCoordinates(pts, {
          edgePadding: { top: 110, right: 50, bottom: 60, left: 50 }, animated: true,
        }), 80);
      })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from?.lat, from?.lng, target?.lat, target?.lng, retry]);

  const steps = route?.steps || [];
  // steps[0] is the road you're on now; the next thing to do is steps[1],
  // reached after steps[0]'s distance.
  const next = steps.length > 1 ? steps[1] : steps[0];
  const nextIn = steps.length > 1 ? steps[0]?.distanceText : null;
  const label = onTrip ? 'drop-off' : 'pickup';
  const line = (route?.polyline || []).filter((p) => Number.isFinite(p.latitude));

  return (
    <View>
      <View style={styles.mapBox}>
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
          initialRegion={target ? { latitude: target.lat, longitude: target.lng, latitudeDelta: 0.02, longitudeDelta: 0.02 } : undefined}
          showsUserLocation={!coords}
          showsMyLocationButton={false}
          showsCompass={false}
          toolbarEnabled={false}
          mapType={layer.mapType}
          showsTraffic={layer.showsTraffic}
        >
          {line.length > 1 && (
            <>
              <Polyline coordinates={line} strokeColor="#ffffff" strokeWidth={8} />
              <Polyline coordinates={line} strokeColor={colors.primary} strokeWidth={5} />
            </>
          )}
          {coords && (
            <Marker coordinate={toLL(coords)} title="You" anchor={{ x: 0.5, y: 0.5 }}>
              <View style={styles.carPin}>
                <Ionicons name="navigate" size={15} color="#ffffff" />
              </View>
            </Marker>
          )}
          {target && (
            <Marker coordinate={toLL(target)} title={onTrip ? 'Drop-off' : 'Pickup'} anchor={{ x: 0.5, y: 1 }}>
              <View style={[styles.targetPin, onTrip && styles.targetPinDrop]}>
                <Text style={styles.targetPinText}>{onTrip ? 'Drop' : 'Pickup'}</Text>
              </View>
            </Marker>
          )}
        </MapView>

        {/* Next turn */}
        {next ? (
          <View style={styles.turnCard}>
            <View style={styles.turnIcon}>
              <MaterialCommunityIcons name={maneuverIcon(next.maneuver)} size={26} color="#ffffff" />
            </View>
            <View style={{ flex: 1 }}>
              {nextIn ? <Text style={styles.turnIn}>In {nextIn}</Text> : null}
              <Text style={styles.turnText} numberOfLines={2}>{next.text}</Text>
            </View>
          </View>
        ) : (
          <View style={styles.turnCard}>
            <Ionicons name="navigate-outline" size={20} color="#ffffff" />
            <Text style={[styles.turnText, { marginLeft: 8 }]}>
              {from ? 'Finding the best route…' : `Waiting for your location…`}
            </Text>
          </View>
        )}

        <MapLayers style={styles.layers} openUp />

        {route ? (
          <View style={styles.etaPill}>
            <Text style={styles.etaStrong}>{route.durationText}</Text>
            <View style={styles.etaDot} />
            <Text style={styles.etaMuted}>{route.distanceText} to {label}</Text>
          </View>
        ) : null}
      </View>

      {steps.length > 1 ? (
        <View style={styles.stepsCard}>
          <Pressable style={styles.stepsHead} onPress={() => setShowAll((s) => !s)}>
            <Ionicons name="list" size={17} color={colors.text} />
            <Text style={styles.stepsTitle}>All directions ({steps.length} steps)</Text>
            <Ionicons name={showAll ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
          </Pressable>
          {showAll && steps.map((st, i) => (
            <View key={i} style={styles.stepRow}>
              <MaterialCommunityIcons name={maneuverIcon(st.maneuver)} size={20} color={colors.text} />
              <Text style={styles.stepText}>{st.text}</Text>
              <Text style={styles.stepDist}>{st.distanceText}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  mapBox: {
    height: 300,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: colors.border,
    marginBottom: 12,
  },
  turnCard: {
    position: 'absolute', top: 10, left: 10, right: 10,
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 10, paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: colors.surfaceDark,
    ...shadow.fab,
  },
  turnIcon: {
    width: 40, height: 40, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  turnIn: { fontFamily: fonts.bodyBold, fontSize: 17, color: '#ffffff' },
  turnText: { fontFamily: fonts.bodySemibold, fontSize: 13, color: 'rgba(255,255,255,0.72)' },
  layers: { bottom: 52, right: 10 },
  etaPill: {
    position: 'absolute', bottom: 10, left: 10,
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 12, paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    ...shadow.fab,
  },
  etaStrong: { fontFamily: fonts.bodyBold, fontSize: 14, color: colors.primary },
  etaMuted: { fontFamily: fonts.bodySemibold, fontSize: 13, color: colors.textMuted },
  etaDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: colors.textMuted },
  carPin: {
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: '#1a73e8',
    borderWidth: 2, borderColor: '#ffffff',
    alignItems: 'center', justifyContent: 'center',
    ...shadow.fab,
  },
  targetPin: {
    paddingHorizontal: 8, paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: colors.primary,
    borderWidth: 2, borderColor: '#ffffff',
  },
  targetPinDrop: { backgroundColor: colors.surfaceDark },
  targetPinText: { fontFamily: fonts.bodyBold, fontSize: 11, color: '#ffffff' },
  stepsCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    paddingHorizontal: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  stepsHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  stepsTitle: { flex: 1, fontFamily: fonts.bodySemibold, fontSize: 13, color: colors.text },
  stepRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
  },
  stepText: { flex: 1, fontFamily: fonts.body, fontSize: 13, color: colors.text },
  stepDist: { fontFamily: fonts.bodySemibold, fontSize: 12, color: colors.textMuted },
});
