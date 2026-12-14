import { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { userApi } from '../../api/user.api';
import { colors, radius, spacing, type } from '../../theme';

const SAVED_ICON = { home: 'home', work: 'briefcase' };

// Same as the home screen: GPS fix plus a short street address.
async function resolveCurrentPosition() {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') return null;
  const me = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  const res = await Location.reverseGeocodeAsync({
    latitude: me.coords.latitude,
    longitude: me.coords.longitude,
  });
  const first = res?.[0];
  const address = first
    ? [first.name, first.street, first.district, first.city].filter(Boolean).slice(0, 2).join(', ')
    : null;
  return { address, coords: { lat: me.coords.latitude, lng: me.coords.longitude } };
}

const toPlace = (address, lat, lng) => ({
  address,
  location: { type: 'Point', coordinates: [lng, lat] },
});

// A place field: tap to search, pick a result, current location or a saved address.
// value / onChange use the backend shape { address, location: { type, coordinates:[lng,lat] } }.
export default function PlacePicker({ label, value, onChange, placeholder, allowCurrent, savedAddresses = [] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const timer = useRef(null);

  useEffect(() => {
    clearTimeout(timer.current);
    if (!open || query.trim().length < 2) { setResults([]); setSearching(false); return; }
    setSearching(true);
    let stale = false;
    timer.current = setTimeout(async () => {
      let list = [];
      try {
        const res = await userApi.geoAutocomplete(query.trim());
        list = res?.data?.predictions || [];
      } catch {
        list = [];
      }
      if (stale) return;
      setResults(list);
      setSearching(false);
    }, 400);
    return () => { stale = true; clearTimeout(timer.current); };
  }, [query, open]);

  const close = () => { setOpen(false); setQuery(''); setResults([]); };

  const pickResult = async (r) => {
    const address = r.subtitle ? `${r.title}, ${r.subtitle}` : r.title;
    let coords = r.coords;
    if (!coords && r.placeId) {
      try {
        const res = await userApi.geoPlace(r.placeId);
        coords = res?.data?.coords || null;
      } catch {
        coords = null;
      }
    }
    if (!coords) {
      Alert.alert('Place not found', 'Could not find this place on the map. Try another result.');
      return;
    }
    onChange(toPlace(address, coords.lat, coords.lng));
    close();
  };

  const pickSaved = (s) => {
    const c = s.location?.coordinates;
    if (!Array.isArray(c) || c.length !== 2) return;
    onChange(toPlace(s.address, c[1], c[0]));
    close();
  };

  const useCurrent = async () => {
    setLocating(true);
    try {
      const pos = await resolveCurrentPosition();
      if (!pos) {
        Alert.alert('Location off', 'Allow location access to use your current location.');
        return;
      }
      onChange(toPlace(pos.address || 'Current location', pos.coords.lat, pos.coords.lng));
      close();
    } catch {
      Alert.alert('Location', 'Could not get your location. Search for the place instead.');
    } finally {
      setLocating(false);
    }
  };

  const saved = savedAddresses.filter((s) => s?.address && s.location?.coordinates?.length === 2);

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      {!open ? (
        <Pressable style={styles.field} onPress={() => setOpen(true)}>
          <Ionicons name="location-outline" size={18} color={value ? colors.primary : colors.textFaint} />
          <Text style={[styles.fieldText, !value && styles.placeholder]} numberOfLines={2}>
            {value?.address || placeholder || 'Search a place'}
          </Text>
          <Ionicons name="search" size={16} color={colors.textMuted} />
        </Pressable>
      ) : (
        <View style={styles.panel}>
          <View style={styles.searchRow}>
            <TextInput
              autoFocus
              value={query}
              onChangeText={setQuery}
              placeholder={placeholder || 'Search a place'}
              placeholderTextColor={colors.textFaint}
              style={styles.input}
            />
            <Pressable onPress={close} hitSlop={8} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={colors.textMuted} />
            </Pressable>
          </View>

          {allowCurrent && (
            <Pressable style={styles.option} onPress={useCurrent} disabled={locating}>
              {locating
                ? <ActivityIndicator size="small" color={colors.primary} />
                : <Ionicons name="navigate" size={18} color={colors.primary} />}
              <Text style={styles.optionTitle}>Use my current location</Text>
            </Pressable>
          )}

          {!query && saved.map((s, i) => (
            <Pressable key={s._id || i} style={styles.option} onPress={() => pickSaved(s)}>
              <Ionicons name={SAVED_ICON[s.label] || 'bookmark-outline'} size={18} color={colors.textMuted} />
              <View style={{ flex: 1 }}>
                <Text style={styles.optionTitle}>{s.label || 'Saved'}</Text>
                <Text style={styles.optionSub} numberOfLines={1}>{s.address}</Text>
              </View>
            </Pressable>
          ))}

          {searching && <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.md }} />}
          {!searching && results.map((r, i) => (
            <Pressable key={r.id || r.placeId || i} style={styles.option} onPress={() => pickResult(r)}>
              <Ionicons name="location-outline" size={18} color={colors.textMuted} />
              <View style={{ flex: 1 }}>
                <Text style={styles.optionTitle} numberOfLines={1}>{r.title}</Text>
                {!!r.subtitle && <Text style={styles.optionSub} numberOfLines={1}>{r.subtitle}</Text>}
              </View>
            </Pressable>
          ))}
          {!searching && query.trim().length >= 2 && !results.length && (
            <Text style={styles.empty}>No places found</Text>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.md },
  label: { ...type.eyebrow, color: colors.textMuted, marginBottom: 6 },
  field: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    paddingHorizontal: spacing.md + 2, paddingVertical: spacing.md,
  },
  fieldText: { ...type.body, color: colors.text, flex: 1 },
  placeholder: { color: colors.textFaint },
  panel: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.primary, overflow: 'hidden' },
  searchRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.divider },
  input: { flex: 1, paddingHorizontal: spacing.md + 2, paddingVertical: spacing.md, fontSize: 15, fontFamily: type.body.fontFamily, color: colors.text },
  closeBtn: { paddingHorizontal: spacing.md },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md + 2, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider },
  optionTitle: { ...type.bodyBold, color: colors.text, textTransform: 'capitalize' },
  optionSub: { ...type.small, color: colors.textMuted },
  empty: { ...type.small, color: colors.textMuted, padding: spacing.md + 2 },
});
