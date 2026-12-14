import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { FlagIcon, PinIcon } from '../../components/Icons';
import { confirm as hapticConfirm, pick as hapticPick } from '../../components/haptics';
import { useAuth } from '../../context/AuthContext';
import { userApi } from '../../api/user.api';
import { savedPlaceCoords } from '../../utils/placeCoords';
import { colors, radius, spacing, type } from '../../theme';
import { fonts } from '../../theme/type';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import { KATHMANDU } from './constants';

const toMapPoint = (c) => (c && Number.isFinite(c.lat) && Number.isFinite(c.lng) ? { latitude: c.lat, longitude: c.lng } : null);

// Map strip on the search screen: your pickup plus a numbered pin for each
// place in the list, so you can see where results are before choosing.
function SearchMapPreview({ pickupCoords, places, onPickPlace }) {
  const mapRef = useRef(null);
  const pickup = toMapPoint(pickupCoords);
  const pins = places
    .map((p, i) => ({ place: p, n: i + 1, point: toMapPoint(p.coords) }))
    .filter((p) => p.point)
    .slice(0, 8);
  const key = pins.map((p) => `${p.point.latitude},${p.point.longitude}`).join('|');

  // Frame the pickup and every pinned result whenever the results change.
  useEffect(() => {
    const pts = [pickup, ...pins.map((p) => p.point)].filter(Boolean);
    if (!pts.length) return;
    const t = setTimeout(() => {
      if (pts.length === 1) mapRef.current?.animateToRegion({ ...pts[0], latitudeDelta: 0.02, longitudeDelta: 0.02 }, 400);
      else mapRef.current?.fitToCoordinates(pts, { edgePadding: { top: 40, right: 40, bottom: 40, left: 40 }, animated: true });
    }, 80);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, pickup?.latitude, pickup?.longitude]);

  return (
    <View style={styles.mapPreview}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
        initialRegion={pickup ? { ...pickup, latitudeDelta: 0.03, longitudeDelta: 0.03 } : KATHMANDU}
        showsUserLocation={!pickup}
        showsMyLocationButton={false}
        toolbarEnabled={false}
      >
        {pickup && (
          <Marker coordinate={pickup} title="Pickup" anchor={{ x: 0.5, y: 0.5 }}>
            <View style={styles.pickupDot}><View style={styles.pickupDotInner} /></View>
          </Marker>
        )}
        {pins.map((p) => (
          <Marker
            key={`${p.n}-${p.point.latitude}`}
            coordinate={p.point}
            title={p.place.title}
            anchor={{ x: 0.5, y: 1 }}
            onPress={() => onPickPlace(p.place)}
          >
            <View style={styles.resultPin}>
              <Text style={styles.resultPinText}>{p.n}</Text>
            </View>
          </Marker>
        ))}
      </MapView>
    </View>
  );
}

const SAVED_ICON = { home: 'home', work: 'briefcase' };

// Place search goes through our backend proxy, which uses Google when the admin
// has set a Maps API key and otherwise falls back to free OpenStreetMap. Results
// come back already normalised as { id, placeId, title, subtitle, coords }.
async function searchPlaces(query) {
  const res = await userApi.geoAutocomplete(query);
  return res?.data?.predictions || [];
}

export default function SearchSheet({
  pickup, setPickup, setPickupCoords, pickupCoords,
  destination, setDestination,
  onPick, onBack, onSubmit,
  onPickPickupOnMap, onPickDestOnMap,
  initialField = 'dest',
}) {
  const { user } = useAuth();
  const savedAddresses = user?.savedAddresses || [];
  const [activeField, setActiveField] = useState(initialField);
  const [places, setPlaces] = useState([]);
  const [searching, setSearching] = useState(false);
  const debounceRef = useRef(null);
  const pickupRef = useRef(null);
  const destRef = useRef(null);

  const query = activeField === 'pickup' ? pickup : destination;

  // Google results come without coordinates; look up the exact spot of the
  // top few (once per place) so they get pins on the map too.
  const coordCache = useRef({});
  const withCoords = (list) => list.map((p) => (p.coords || !p.placeId ? p : { ...p, coords: coordCache.current[p.placeId] || null }));

  useEffect(() => {
    clearTimeout(debounceRef.current);
    if (!query || query.length < 2) { setPlaces([]); setSearching(false); return; }
    setSearching(true);
    let stale = false;
    debounceRef.current = setTimeout(async () => {
      let list = [];
      try { list = (await searchPlaces(query)) || []; }
      catch { list = []; }
      if (stale) return;
      setPlaces(withCoords(list));
      setSearching(false);

      const missing = list.filter((p) => !p.coords && p.placeId && !coordCache.current[p.placeId]).slice(0, 5);
      if (!missing.length) return;
      await Promise.all(missing.map(async (p) => {
        try {
          const res = await userApi.geoPlace(p.placeId);
          if (res?.data?.coords) coordCache.current[p.placeId] = res.data.coords;
        } catch {}
      }));
      if (!stale) setPlaces(withCoords(list));
    }, 400);
    return () => { stale = true; clearTimeout(debounceRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const filteredSaved = useMemo(
    () => savedAddresses.filter(s =>
      !query ||
      s.address.toLowerCase().includes(query.toLowerCase()) ||
      s.label.toLowerCase().includes(query.toLowerCase())
    ),
    [query, savedAddresses],
  );

  const pickPlace = async (result) => {
    hapticPick();
    const address = result.subtitle ? `${result.title}, ${result.subtitle}` : result.title;
    // OSM predictions carry coords already; Google ones need a details lookup.
    let coords = result.coords;
    if (!coords && result.placeId) {
      try {
        const res = await userApi.geoPlace(result.placeId);
        coords = res?.data?.coords || null;
      } catch {
        coords = null;
      }
    }
    if (activeField === 'pickup') {
      setPickup(address, coords || undefined);
      setPlaces([]); setActiveField('dest');
      setTimeout(() => destRef.current?.focus(), 50);
    } else {
      onPick(address, coords || undefined);
    }
  };

  // Saved places carry their point; pass it on with the name.
  const pickSaved = (saved) => {
    hapticPick();
    const coords = savedPlaceCoords(saved) || undefined;
    if (activeField === 'pickup') {
      setPickup(saved.address, coords); setPlaces([]); setActiveField('dest');
      setTimeout(() => destRef.current?.focus(), 50);
    } else {
      onPick(saved.address, coords);
    }
  };

  return (
    <View style={styles.root}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.surface} />

      {/* Top bar with back button */}
      <View style={styles.topBar}>
        <Pressable onPress={onBack} style={styles.backBtn} hitSlop={8}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </Pressable>
        <Text style={styles.topTitle}>Search destination</Text>
      </View>

      <KeyboardAvoidingView
        style={styles.kav}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={0}
      >
        {/* Input fields */}
        <View style={styles.inputBlock}>
          <View style={styles.routeIcons}>
            <View style={styles.dotGreen} />
            <View style={styles.vline} />
            <View style={styles.dotGrey} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            {/* Pickup */}
            <View style={[styles.inputRow, activeField === 'pickup' && styles.inputRowActive]}>
              <TextInput
                ref={pickupRef}
                value={pickup}
                onChangeText={setPickup}
                onFocus={() => setActiveField('pickup')}
                placeholder="Pickup location"
                autoFocus={initialField === 'pickup'}
                placeholderTextColor={colors.textFaint}
                style={styles.textInput}
              />
              {pickup ? (
                <Pressable onPress={() => setPickup('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={17} color={colors.textFaint} />
                </Pressable>
              ) : null}
              <Pressable
                style={styles.pinBtn}
                onPress={() => { hapticConfirm(); onPickPickupOnMap?.(); }}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Set pickup on map"
              >
                <Ionicons name="location-outline" size={17} color={colors.text} />
              </Pressable>
            </View>

            <View style={styles.inputDivider} />

            {/* Destination */}
            <View style={[styles.inputRow, activeField === 'dest' && styles.inputRowActive]}>
              <TextInput
                ref={destRef}
                value={destination}
                onChangeText={setDestination}
                onFocus={() => setActiveField('dest')}
                placeholder="Where are you going?"
                placeholderTextColor={colors.textFaint}
                autoFocus={initialField !== 'pickup'}
                style={styles.textInput}
                returnKeyType="search"
                onSubmitEditing={onSubmit}
              />
              {destination ? (
                <Pressable onPress={() => setDestination('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={17} color={colors.textFaint} />
                </Pressable>
              ) : null}
              <Pressable
                style={styles.pinBtn}
                onPress={() => { hapticConfirm(); onPickDestOnMap?.(); }}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Set destination on map"
              >
                <Ionicons name="location-outline" size={17} color={colors.text} />
              </Pressable>
            </View>
          </View>
        </View>

        <SearchMapPreview pickupCoords={pickupCoords} places={places} onPickPlace={pickPlace} />

        {/* Results list - fills space between inputs and keyboard */}
        <ScrollView
          style={styles.results}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {searching && (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.loadingText}>Searching places in Kathmandu…</Text>
            </View>
          )}

          {filteredSaved.length > 0 && (
            <>
              <Text style={styles.sectionLabel}>Saved places</Text>
              {filteredSaved.map((s) => (
                <Pressable key={s.label} style={styles.row} onPress={() => pickSaved(s)}>
                  <View style={styles.rowIcon}>
                    <Ionicons name={SAVED_ICON[s.label] || 'location'} size={16} color={colors.text} />
                  </View>
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle}>{s.label.charAt(0).toUpperCase() + s.label.slice(1)}</Text>
                    <Text style={styles.rowSub} numberOfLines={1}>{s.address}</Text>
                  </View>
                </Pressable>
              ))}
            </>
          )}

          {places.length > 0 && (
            <>
              <Text style={styles.sectionLabel}>
                {query ? `Results for "${query}"` : 'Nearby places'}
              </Text>
              {places.map((r, i) => (
                <Pressable key={r.id} style={styles.row} onPress={() => pickPlace(r)}>
                  {/* Same number as this place's pin on the map above */}
                  <View style={[styles.rowIcon, i < 8 && r.coords && styles.rowIconNumbered]}>
                    {i < 8 && r.coords ? (
                      <Text style={styles.rowNumber}>{i + 1}</Text>
                    ) : (
                      <Ionicons name="location-outline" size={16} color={colors.textMuted} />
                    )}
                  </View>
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle} numberOfLines={1}>{r.title}</Text>
                    {!!r.subtitle && <Text style={styles.rowSub} numberOfLines={1}>{r.subtitle}</Text>}
                  </View>
                </Pressable>
              ))}
            </>
          )}

          {!searching && query?.length >= 2 && places.length === 0 && filteredSaved.length === 0 && (
            <Text style={styles.empty}>No places found for "{query}"</Text>
          )}

          {!query && filteredSaved.length === 0 && (
            <View style={styles.hint}>
              <Ionicons name="search" size={32} color={colors.border} />
              <Text style={styles.hintText}>
                Type to search for {activeField === 'pickup' ? 'pickup location' : 'destination'}
              </Text>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.surface,
    zIndex: 100,
  },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    // Rendered under the app's own top bar, so no status-bar inset here
    // (it left a large empty band above the title).
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: { color: colors.text, fontSize: 17, fontFamily: fonts.displayBold },

  kav: { flex: 1 },

  inputBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    gap: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  routeIcons: {
    alignItems: 'center',
    width: 12,
    paddingVertical: 4,
    gap: 0,
  },
  dotGreen: {
    width: 10, height: 10, borderRadius: 5,
    backgroundColor: colors.primary,
    borderWidth: 2, borderColor: colors.primarySoft,
  },
  vline: { width: 2, height: 20, backgroundColor: colors.border, marginVertical: 3 },
  dotGrey: {
    width: 10, height: 10, borderRadius: 5,
    backgroundColor: colors.textMuted,
    borderWidth: 2, borderColor: colors.border,
  },

  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 2,
    gap: 8,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  inputRowActive: {
    backgroundColor: colors.surface,
    borderColor: colors.primary,
  },
  textInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    fontFamily: fonts.body,
    color: colors.text,
    paddingVertical: 10,
  },
  inputDivider: { height: 4 },

  // Map-pin button at the right of each input.
  pinBtn: {
    width: 30, height: 30, borderRadius: 15,
    backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center',
  },

  results: { flex: 1, paddingHorizontal: 20 },
  mapPreview: {
    height: 190,
    marginHorizontal: 20,
    marginTop: 12,
    marginBottom: 4,
    borderRadius: radius.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  pickupDot: {
    width: 18, height: 18, borderRadius: 9, backgroundColor: '#ffffff',
    alignItems: 'center', justifyContent: 'center',
    shadowColor: colors.text, shadowOpacity: 0.25, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 3,
  },
  pickupDotInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.success },
  resultPin: {
    minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 6,
    backgroundColor: colors.text, borderWidth: 2, borderColor: '#ffffff',
    alignItems: 'center', justifyContent: 'center',
  },
  resultPinText: { color: '#ffffff', fontFamily: fonts.bodyBold, fontSize: 12 },
  rowIconNumbered: { backgroundColor: colors.text },
  rowNumber: { color: '#ffffff', fontFamily: fonts.bodyBold, fontSize: 12 },

  loadingRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, paddingVertical: 16,
  },
  loadingText: { color: colors.textMuted, fontSize: 13, fontFamily: fonts.body },

  sectionLabel: {
    ...type.eyebrow, color: colors.textMuted,
    marginTop: 20, marginBottom: 4,
  },

  row: {
    flexDirection: 'row', alignItems: 'center',
    gap: 14, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: colors.divider,
  },
  rowIcon: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center', justifyContent: 'center',
  },
  rowText: { flex: 1 },
  rowTitle: { fontSize: 15, fontFamily: fonts.bodySemibold, color: colors.text },
  rowSub: { fontSize: 13, fontFamily: fonts.body, color: colors.textMuted, marginTop: 2 },

  empty: {
    color: colors.textMuted, fontSize: 13, fontFamily: fonts.body,
    textAlign: 'center', paddingVertical: 32,
  },
  hint: {
    alignItems: 'center', gap: 10,
    paddingTop: 48, paddingHorizontal: 32,
  },
  hintText: {
    color: colors.textMuted, fontSize: 14, fontFamily: fonts.body,
    textAlign: 'center', lineHeight: 20,
  },
});
