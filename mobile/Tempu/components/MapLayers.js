// Map layer chooser: Default / Satellite / Terrain, plus a Traffic toggle.
// The choice is shared by every map in the app and remembered between runs.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, shadow } from '../theme';
import { fonts } from '../theme/type';

const STORE_KEY = 'tempu_map_layer';

// react-native-maps mapType values. "hybrid" is satellite with street names.
// Apple Maps (iOS without the Google provider) has no terrain view.
export const LAYERS = [
  { id: 'standard', label: 'Default', icon: 'map-outline' },
  { id: 'hybrid', label: 'Satellite', icon: 'earth-outline' },
  ...(Platform.OS === 'ios' ? [] : [{ id: 'terrain', label: 'Terrain', icon: 'trail-sign-outline' }]),
];

// Tiny shared store so all mounted maps switch together.
let state = { mapType: 'standard', showsTraffic: false };
const listeners = new Set();
let loaded = false;

function setState(patch) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l(state));
  AsyncStorage.setItem(STORE_KEY, JSON.stringify(state)).catch(() => {});
}

export function useMapLayer() {
  const [s, set] = useState(state);
  useEffect(() => {
    listeners.add(set);
    if (!loaded) {
      loaded = true;
      AsyncStorage.getItem(STORE_KEY)
        .then((raw) => {
          const saved = raw ? JSON.parse(raw) : null;
          if (!saved) return;
          const mapType = LAYERS.some((l) => l.id === saved.mapType) ? saved.mapType : 'standard';
          state = { mapType, showsTraffic: !!saved.showsTraffic };
          listeners.forEach((l) => l(state));
        })
        .catch(() => {});
    }
    return () => listeners.delete(set);
  }, []);
  return {
    mapType: s.mapType,
    showsTraffic: s.showsTraffic,
    setMapType: (mapType) => setState({ mapType }),
    setTraffic: (showsTraffic) => setState({ showsTraffic }),
  };
}

// Round "layers" button; tapping it opens a small card above/below it.
// `style` positions the button (absolute) inside the map container.
// `openUp` puts the card above the button (for buttons near the bottom).
export default function MapLayers({ style, openUp = false }) {
  const { mapType, showsTraffic, setMapType, setTraffic } = useMapLayer();
  const [open, setOpen] = useState(false);

  return (
    <View style={[styles.anchor, style]} pointerEvents="box-none">
      <Pressable
        style={[styles.button, open && styles.buttonOn]}
        onPress={() => setOpen((o) => !o)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel="Map layers"
      >
        <Ionicons name="layers-outline" size={19} color={open ? '#ffffff' : colors.text} />
      </Pressable>

      {open && (
        <View style={[styles.card, openUp ? styles.cardUp : styles.cardDown]}>
          <Text style={styles.title}>Map type</Text>
          <View style={styles.row}>
            {LAYERS.map((l) => {
              const on = l.id === mapType;
              return (
                <Pressable key={l.id} style={styles.tile} onPress={() => setMapType(l.id)}>
                  <View style={[styles.tileIcon, on && styles.tileIconOn]}>
                    <Ionicons name={l.icon} size={20} color={on ? colors.primary : colors.textMuted} />
                  </View>
                  <Text style={[styles.tileLabel, on && styles.tileLabelOn]}>{l.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <Pressable style={styles.trafficRow} onPress={() => setTraffic(!showsTraffic)}>
            <Ionicons name="car-outline" size={17} color={colors.text} />
            <Text style={styles.trafficLabel}>Traffic</Text>
            <View style={[styles.switch, showsTraffic && styles.switchOn]}>
              <View style={[styles.knob, showsTraffic && styles.knobOn]} />
            </View>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: { position: 'absolute', alignItems: 'flex-end', zIndex: 20 },
  button: {
    width: 40, height: 40, borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: 'center', justifyContent: 'center',
    ...shadow.fab,
  },
  buttonOn: { backgroundColor: colors.text },
  card: {
    position: 'absolute', right: 0, width: 236,
    padding: 14, borderRadius: 16,
    backgroundColor: colors.surface,
    ...shadow.fab,
  },
  cardDown: { top: 48 },
  cardUp: { bottom: 48 },
  title: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.text, marginBottom: 10 },
  row: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, alignItems: 'center', gap: 6 },
  tileIcon: {
    width: '100%', height: 46, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.background,
    borderWidth: 2, borderColor: 'transparent',
  },
  tileIconOn: { borderColor: colors.primary },
  tileLabel: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },
  tileLabelOn: { fontFamily: fonts.bodyBold, color: colors.text },
  trafficRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginTop: 12, paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
  },
  trafficLabel: { flex: 1, fontFamily: fonts.bodySemibold, fontSize: 13, color: colors.text },
  switch: { width: 36, height: 20, borderRadius: 10, backgroundColor: colors.border, padding: 2 },
  switchOn: { backgroundColor: colors.primary },
  knob: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#ffffff' },
  knobOn: { transform: [{ translateX: 16 }] },
});
