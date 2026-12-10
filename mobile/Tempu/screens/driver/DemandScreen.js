// Driver "Demand" tab: the busy-areas map full size, plus a list of zones.
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Dimensions, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { userApi } from '../../api/user.api';
import { colors } from '../../theme';
import { fonts } from '../../theme/type';
import DemandMap from './DemandMap';

export default function DemandScreen({ coords }) {
  const mapH = Math.max(260, Math.round(Dimensions.get('window').height * 0.45));
  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <Text style={styles.title}>Demand near you</Text>
      <Text style={styles.sub}>Head to a busy area: rides starting there pay more.</Text>
      <DemandMap coords={coords} height={mapH} showList />
    </ScrollView>
  );
}

// Thin banner on the Drive tab when there's a busy area; opens Demand.
export function DemandHint({ onPress }) {
  const [top, setTop] = useState(1);
  useEffect(() => {
    let alive = true;
    const load = () => userApi.getDemand()
      .then((r) => { if (alive) setTop((r?.data?.zones || []).reduce((m, z) => Math.max(m, z.multiplier), 1)); })
      .catch(() => {});
    load();
    const id = setInterval(load, 30000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  if (top <= 1) return null;
  return (
    <Pressable style={styles.hint} onPress={onPress} accessibilityRole="button">
      <Ionicons name="flame" size={17} color="#c2410c" />
      <Text style={styles.hintText}>Busy area nearby: up to {Math.round(top * 100) / 100}x fares</Text>
      <Ionicons name="chevron-forward" size={16} color="#c2410c" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 16, paddingBottom: 32 },
  title: { fontFamily: fonts.bodyBold, fontSize: 20, color: colors.text },
  sub: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted, marginTop: 4, marginBottom: 14 },
  hint: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    padding: 12, borderRadius: 12, marginBottom: 14,
    backgroundColor: '#fff4ec',
  },
  hintText: { flex: 1, fontFamily: fonts.bodySemibold, fontSize: 13, color: '#9a3412' },
});
