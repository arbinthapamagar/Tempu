import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { Dimensions, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { userApi } from '../../api/user.api';
import MapLayers, { useMapLayer } from '../../components/MapLayers';
import { colors, radius, shadow } from '../../theme';
import { KATHMANDU } from './constants';
import { fonts } from '../../theme/type';

const ZOOMED = { latitudeDelta: 0.01, longitudeDelta: 0.01 };
// Leaves room for the bottom sheet + the floating search pill so the route
// isn't hidden behind them.
// The ride sheet covers up to ~70% of the screen, so keep the route in the
// strip above it (a fixed 280 px left it hidden behind the sheet).
const edgePadding = () => ({
  top: 80,
  right: 50,
  bottom: Math.round(Dimensions.get('window').height * 0.7) + 20,
  left: 50,
});

// App coords are {lat,lng}; react-native-maps wants {latitude,longitude}.
const toLatLng = (c) => (c ? { latitude: c.lat, longitude: c.lng } : null);

/**
 * The ride map. On 'home' it just tracks the user. Once a pickup + destination
 * exist it draws both markers, the driving route (via the backend directions
 * proxy → Google/OSRM) and an ETA · distance pill — the inDrive-style view.
 */
export default function Map({ step, pickupCoords, destCoords, driverCoords }) {
  const mapRef = useRef(null);
  const layer = useMapLayer();
  const [coords, setCoords] = useState(null); // live user location
  const [route, setRoute] = useState([]);
  const [routeMeta, setRouteMeta] = useState(null); // { distanceText, durationText }

  const pickup = toLatLng(pickupCoords) || coords;
  const dropoff = toLatLng(destCoords);
  const driver = toLatLng(driverCoords);
  const showDriver = (step === 'bidding' || step === 'active') && !!driver;

  // Track the user's live location; center on them until a destination is set.
  useEffect(() => {
    let sub;
    let cancelled = false;
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted' || cancelled) return;
        const first = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (cancelled) return;
        const c = { latitude: first.coords.latitude, longitude: first.coords.longitude };
        setCoords(c);
        if (!destCoords) mapRef.current?.animateToRegion({ ...c, ...ZOOMED }, 800);
        const s = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, distanceInterval: 10, timeInterval: 4000 },
          (loc) => setCoords({ latitude: loc.coords.latitude, longitude: loc.coords.longitude }),
        );
        // Unmounted while the watcher was starting — don't leak it.
        if (cancelled) s.remove();
        else sub = s;
      } catch {
        // location services off — map just won't follow the user
      }
    })();
    return () => {
      cancelled = true;
      sub?.remove?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch + draw the route whenever we have both ends.
  useEffect(() => {
    if (!pickupCoords || !destCoords) {
      setRoute([]);
      setRouteMeta(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await userApi.geoDirections(pickupCoords, destCoords);
        const line = res?.data?.polyline || [];
        if (cancelled) return;
        setRoute(line);
        setRouteMeta({
          distanceText: res?.data?.distanceText,
          durationText: res?.data?.durationText,
        });
        // Frame the whole route (fall back to the two endpoints if empty).
        const pts = line.length ? line : [toLatLng(pickupCoords), toLatLng(destCoords)];
        setTimeout(() => mapRef.current?.fitToCoordinates(pts, { edgePadding: edgePadding(), animated: true }), 60);
      } catch {
        if (cancelled) return;
        setRoute([]);
        setRouteMeta(null);
        // No route line, but still frame pickup + dropoff.
        const pts = [toLatLng(pickupCoords), toLatLng(destCoords)].filter(Boolean);
        if (pts.length === 2) {
          setTimeout(() => mapRef.current?.fitToCoordinates(pts, { edgePadding: edgePadding(), animated: true }), 60);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [pickupCoords, destCoords]);

  const recenter = () => {
    const target = coords || pickup;
    if (target) mapRef.current?.animateToRegion({ ...target, ...ZOOMED }, 500);
  };

  return (
    <View style={styles.wrap}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
        initialRegion={KATHMANDU}
        showsUserLocation
        showsMyLocationButton={false}
        showsCompass={false}
        toolbarEnabled={false}
        mapType={layer.mapType}
        showsTraffic={layer.showsTraffic}
      >
        {route.length > 1 && (
          <Polyline coordinates={route} strokeColor={colors.primary} strokeWidth={4} />
        )}

        {pickup && (
          <Marker coordinate={pickup} title="Pickup" anchor={{ x: 0.5, y: 0.5 }}>
            <View style={styles.originDot}>
              <View style={styles.originDotInner} />
            </View>
          </Marker>
        )}

        {dropoff && <Marker coordinate={dropoff} title="Drop-off" pinColor={colors.text} />}

        {showDriver && (
          <Marker coordinate={driver} title="Driver" anchor={{ x: 0.5, y: 0.5 }}>
            <View style={styles.carPin}>
              <Ionicons name="car" size={16} color="#ffffff" />
            </View>
          </Marker>
        )}
      </MapView>

      {/* inDrive-style trip pill */}
      {routeMeta?.durationText && (
        <View style={styles.tripPill}>
          <Ionicons name="time-outline" size={15} color={colors.text} />
          <Text style={styles.tripPillText}>{routeMeta.durationText}</Text>
          {routeMeta.distanceText ? (
            <>
              <View style={styles.tripDot} />
              <Text style={styles.tripPillMuted}>{routeMeta.distanceText}</Text>
            </>
          ) : null}
        </View>
      )}

      <MapLayers style={styles.layers} />

      {/* On web the map is a Google Maps iframe with its own controls in this
          corner; a camera button can't move it, so only native shows one. */}
      {Platform.OS !== 'web' && (
        <Pressable style={styles.recenter} onPress={recenter} hitSlop={6}>
          <Ionicons name="locate" size={18} color={colors.text} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, overflow: 'hidden' },
  originDot: {
    width: 20, height: 20, borderRadius: 10,
    backgroundColor: 'rgba(22,163,74,0.25)',
    alignItems: 'center', justifyContent: 'center',
  },
  originDotInner: {
    width: 12, height: 12, borderRadius: 6,
    backgroundColor: colors.success,
    borderWidth: 2, borderColor: '#ffffff',
  },
  carPin: {
    width: 30, height: 30, borderRadius: 15,
    backgroundColor: colors.surfaceDark,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: '#ffffff',
    ...shadow.fab,
  },
  tripPill: {
    position: 'absolute',
    top: 14,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    ...shadow.fab,
  },
  tripPillText: { fontSize: 14, fontFamily: fonts.bodyBold, color: colors.text },
  tripPillMuted: { fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.textMuted },
  tripDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: colors.textMuted },
  layers: { top: 14, right: 12 },
  recenter: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.fab,
  },
});
