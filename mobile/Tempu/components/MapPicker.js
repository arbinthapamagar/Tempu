import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MapView, { PROVIDER_GOOGLE } from 'react-native-maps';
import { colors, radius, shadow, spacing, STATUS_TOP_PAD, type } from '../theme';
import {
  confirm as hapticDrop,
  pick as hapticPick,
  success as hapticSuccess,
} from './haptics';
import Button from './ui/Button';
import MapLayers, { useMapLayer } from './MapLayers';
import { fonts } from '../theme/type';
import { metersBetween } from '../utils/geo';
import { placeNameFor } from '../utils/placeCoords';

const DEFAULT_REGION = {
  latitude: 27.7172,
  longitude: 85.324,
  latitudeDelta: 0.04,
  longitudeDelta: 0.04,
};
const ZOOMED = { latitudeDelta: 0.01, longitudeDelta: 0.01 };

/**
 * Full-screen address picker. Shows a Google map with a centred pin; the
 * pin's coordinates are reverse-geocoded and passed back via `onConfirm`.
 *
 * Used by both the home search "Set on map" action and the saved-address
 * editor inside the Account screen.
 *
 * initialCoords {lat,lng}: open on that spot instead of the GPS fix.
 * nearCoords {lat,lng}: warn when the pin is within 50 m of it (the pickup).
 */
export default function MapPicker({ visible, title = 'Drop-off', onCancel, onConfirm, initialCoords = null, nearCoords = null }) {
  const mapRef = useRef(null);
  const layer = useMapLayer();
  const [center, setCenter] = useState({
    latitude: DEFAULT_REGION.latitude,
    longitude: DEFAULT_REGION.longitude,
  });
  const [address, setAddress] = useState('Loading address…');
  const [resolving, setResolving] = useState(false);
  // Pin animation: lifts while the user drags, drops the instant they lift
  // their finger — independent of the address lookup (which runs in the
  // background) so the interaction always feels immediate, never "stuck".
  const pinLift = useRef(new Animated.Value(0)).current;
  const draggingRef = useRef(false);
  const userMovedRef = useRef(false); // user dragged the pin since the picker opened
  const programmaticRef = useRef(false); // true while a coded animateToRegion runs
  const geocodeTimer = useRef(null);

  const liftPin = () => {
    Animated.timing(pinLift, {
      toValue: -22,
      duration: 140,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  };
  const dropPin = () => {
    hapticDrop(); // a clear buzz the moment the pin lands
    Animated.spring(pinLift, {
      toValue: 0,
      damping: 9,
      stiffness: 220,
      mass: 0.6,
      useNativeDriver: true,
    }).start();
  };
  // Animate the map to a point without triggering the user-drag pin/haptic.
  const moveTo = (c) => {
    programmaticRef.current = true;
    mapRef.current?.animateToRegion({ ...c, ...ZOOMED }, 500);
  };

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    userMovedRef.current = false;
    // Changing an existing place: start on it, not on the GPS fix.
    if (initialCoords && Number.isFinite(initialCoords.lat) && Number.isFinite(initialCoords.lng)) {
      const c = { latitude: initialCoords.lat, longitude: initialCoords.lng };
      setCenter(c);
      setTimeout(() => moveTo(c), 300);
      return () => { cancelled = true; };
    }
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted' || cancelled) return;
        const me = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Highest,
        });
        // A slow GPS fix must not yank the pin away from where the user put
        // it, nor touch a picker that has already closed.
        if (cancelled || userMovedRef.current) return;
        const c = { latitude: me.coords.latitude, longitude: me.coords.longitude };
        setCenter(c);
        moveTo(c);
      } catch {
        // location services off / no fix — keep the default centre
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible]);

  // Exact place name for the pin, looked up once it has stopped moving.
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setResolving(true);
    clearTimeout(geocodeTimer.current);
    geocodeTimer.current = setTimeout(async () => {
      const name = await placeNameFor({ lat: center.latitude, lng: center.longitude });
      if (cancelled) return;
      setAddress(name || 'Selected location');
      setResolving(false);
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(geocodeTimer.current);
    };
  }, [center.latitude, center.longitude, visible]);

  // Straight distance from the pickup, when picking the drop-off.
  const nearM = nearCoords
    ? metersBetween(nearCoords, { lat: center.latitude, lng: center.longitude })
    : Infinity;
  const tooNear = nearM < 50;
  const [confirming, setConfirming] = useState(false);

  const confirm = async () => {
    hapticSuccess();
    let name = address;
    // Pin just moved: use its own name, not the previous spot's.
    if (resolving) {
      setConfirming(true);
      name = (await placeNameFor({ lat: center.latitude, lng: center.longitude })) || 'Selected location';
      setConfirming(false);
    }
    onConfirm({ address: name, coords: center });
  };

  const shadowScale = pinLift.interpolate({
    inputRange: [-22, 0],
    outputRange: [0.6, 1],
  });
  const shadowOpacity = pinLift.interpolate({
    inputRange: [-22, 0],
    outputRange: [0.15, 0.35],
  });

  const recenter = async () => {
    try {
      hapticPick();
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return;
      const me = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Highest,
      });
      const c = { latitude: me.coords.latitude, longitude: me.coords.longitude };
      setCenter(c);
      moveTo(c);
    } catch {
      // Permission denied or hardware unavailable - silently no-op.
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel}>
      <View style={styles.root}>
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
          initialRegion={DEFAULT_REGION}
          showsUserLocation
          showsMyLocationButton={false}
          showsCompass={false}
          toolbarEnabled={false}
          mapType={layer.mapType}
          showsTraffic={layer.showsTraffic}
          onRegionChange={() => {
            // Lift the pin the moment the user starts dragging (ignore the
            // programmatic recenters, and lift only once per drag).
            if (programmaticRef.current || draggingRef.current) return;
            draggingRef.current = true;
            userMovedRef.current = true;
            liftPin();
          }}
          onRegionChangeComplete={(r) => {
            setCenter({ latitude: r.latitude, longitude: r.longitude });
            if (programmaticRef.current) {
              programmaticRef.current = false;
              return;
            }
            // Drop + buzz the instant the finger lifts — don't wait on geocode.
            draggingRef.current = false;
            dropPin();
          }}
        />

        <View pointerEvents="none" style={styles.pinAnchor}>
          <Animated.View
            style={[
              styles.pinShadow,
              {
                opacity: shadowOpacity,
                transform: [{ scale: shadowScale }],
              },
            ]}
          />
          <Animated.View
            style={[styles.pinWrap, { transform: [{ translateY: pinLift }] }]}
          >
            <View style={styles.pinHead} />
            <View style={styles.pinNeedle} />
            <View style={styles.pinDot} />
          </Animated.View>
        </View>

        <Pressable style={styles.close} onPress={onCancel} hitSlop={6}>
          <Ionicons name="close" size={22} color={colors.text} />
        </Pressable>

        <MapLayers style={styles.layers} />

        <Pressable style={styles.recenter} onPress={recenter} hitSlop={6}>
          <Ionicons name="locate" size={20} color={colors.text} />
        </Pressable>

        <View style={styles.sheet}>
          <Text style={styles.kicker}>{title}</Text>
          <Text style={styles.address} numberOfLines={2}>
            {resolving ? 'Finding place name…' : address}
          </Text>

          {tooNear ? (
            <View style={styles.nearWarn}>
              <Ionicons name="warning" size={16} color={colors.danger} />
              <View style={{ flex: 1 }}>
                <Text style={styles.nearWarnTitle}>Pickup and destination are in the same place</Text>
                <Text style={styles.nearWarnText}>
                  This pin is only {Math.round(nearM)} m from your pickup. Are you sure it's the right location?
                </Text>
              </View>
            </View>
          ) : null}

          <Pressable style={styles.myLocBtn} onPress={recenter}>
            <Ionicons name="locate" size={16} color={colors.text} />
            <Text style={styles.myLocText}>Use my current location</Text>
          </Pressable>

          <Button
            label={confirming ? 'Finding place name…' : 'Confirm location'}
            disabled={confirming}
            onPress={confirm}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  pinAnchor: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: 32,
    height: 56,
    marginLeft: -16,
    marginTop: -56,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  pinWrap: {
    alignItems: 'center',
  },
  pinHead: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.primary,
    borderWidth: 3,
    borderColor: '#ffffff',
  },
  pinNeedle: {
    width: 2,
    height: 22,
    backgroundColor: colors.primary,
    marginTop: -2,
  },
  pinDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
    marginTop: -1,
  },
  pinShadow: {
    position: 'absolute',
    bottom: -4,
    width: 16,
    height: 4,
    borderRadius: 8,
    backgroundColor: colors.text,
  },
  close: {
    position: 'absolute',
    top: STATUS_TOP_PAD + 8,
    left: spacing.xl,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.fab,
  },
  layers: { top: STATUS_TOP_PAD + 8, right: spacing.xl },
  recenter: {
    position: 'absolute',
    bottom: 220,
    right: spacing.xl,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.fab,
  },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxl + 4,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    ...shadow.sheet,
  },
  kicker: { ...type.eyebrow, color: colors.textMuted, marginBottom: 6 },
  address: { ...type.h2, color: colors.text, marginBottom: spacing.md + 2 },
  myLocBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: spacing.md + 2,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md - 2,
  },
  nearWarn: {
    flexDirection: 'row',
    gap: 8,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.dangerSoft,
    marginBottom: spacing.md,
  },
  nearWarnTitle: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.danger },
  nearWarnText: { fontFamily: fonts.body, fontSize: 12, color: colors.danger, marginTop: 2 },
  myLocText: {
    color: colors.text,
    fontSize: 14,
    fontFamily: fonts.bodyBold,
  },
});
