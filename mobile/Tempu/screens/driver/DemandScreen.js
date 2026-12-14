// Driver "Demand" tab: the busy-areas map full size, plus a list of zones.
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Dimensions, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { userApi } from '../../api/user.api';
import { colors } from '../../theme';
import { fonts } from '../../theme/type';
import DemandMap from './DemandMap';
import { BidModal, RequestCard } from './DriverHome';

// Busy-area map, then the ride requests: "Sent to you" (already offered to
// you on Drive) and the "Pool" (any open request within 5 km, busy areas
// first). Drivers can pick any of them and bid.
export default function DemandScreen({ coords, flow, onTopup }) {
  const [tab, setTab] = useState('pool');
  const [trips, setTrips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [bidTrip, setBidTrip] = useState(null);
  const [mapOpen, setMapOpen] = useState(true);
  const lat = coords?.lat;
  const lng = coords?.lng;

  const load = useCallback(async () => {
    if (lat == null || lng == null) { setLoading(false); return; }
    try {
      const res = await userApi.getTripPool({ longitude: lng, latitude: lat });
      setTrips(Array.isArray(res?.data) ? res.data : []);
    } catch {
      // keep the last list
    } finally {
      setLoading(false);
    }
  }, [lat, lng]);

  useEffect(() => {
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, [load]);

  const forYou = trips.filter((t) => t.forYou);
  const shown = tab === 'you' ? forYou : trips;
  const online = !!flow?.online;
  // The card and the bid sheet show their own error messages.
  const placeBid = (tripId, amount, message) => flow.placeBid(tripId, amount, message);
  const mapH = Math.max(200, Math.round(Dimensions.get('window').height * 0.28));

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={styles.wrap}
        refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}
      >
        <View style={styles.headRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Demand</Text>
            <Text style={styles.sub}>Pick a ride from the pool and bid. Busy areas pay more.</Text>
          </View>
          <Pressable onPress={() => setMapOpen((o) => !o)} hitSlop={8} style={styles.mapToggle}>
            <Ionicons name={mapOpen ? 'map' : 'map-outline'} size={16} color={colors.text} />
            <Text style={styles.mapToggleText}>{mapOpen ? 'Hide map' : 'Map'}</Text>
          </Pressable>
        </View>

        {mapOpen && <DemandMap coords={coords} height={mapH} />}

        <View style={styles.segment}>
          <SegBtn label={`Pool · ${trips.length}`} on={tab === 'pool'} onPress={() => setTab('pool')} />
          <SegBtn label={`Sent to you · ${forYou.length}`} on={tab === 'you'} onPress={() => setTab('you')} />
        </View>

        {!online && (
          <View style={styles.note}>
            <Ionicons name="power" size={15} color={colors.textMuted} />
            <Text style={styles.noteText}>You're offline. Go online on the Drive tab to bid.</Text>
          </View>
        )}

        {loading ? (
          <ActivityIndicator style={{ marginTop: 24 }} color={colors.text} />
        ) : shown.length === 0 ? (
          <Text style={styles.empty}>
            {tab === 'you' ? 'No requests sent to you right now.' : 'No open requests within 5 km right now.'}
          </Text>
        ) : (
          shown.map((t) => (
            <View key={t._id} style={{ marginTop: 12 }}>
              <View style={styles.tagRow}>
                {t.forYou ? (
                  <Tag icon="radio-outline" text="Sent to you" tone="ok" />
                ) : (
                  <Tag icon="layers-outline" text={`In pool · ${Number(t.pickupKm || 0).toFixed(1)} km away`} />
                )}
                {t.demand ? (
                  <Tag icon="flame" text={`${t.demand.tier === 'massive' ? 'Very busy' : 'Busy'} area x${t.demand.multiplier}`} tone="hot" />
                ) : null}
              </View>
              <RequestCard
                trip={t}
                alreadyBid={(flow?.bidTripIds || []).includes(t._id)}
                onBid={online ? setBidTrip : () => Alert.alert('Go online first', 'Go online on the Drive tab to bid.')}
                onQuickBid={(id, amount) => (online ? placeBid(id, amount, null) : Promise.reject(new Error('Go online on the Drive tab to bid.')))}
                feeInfo={flow?.feeInfo}
                onTopup={onTopup}
              />
            </View>
          ))
        )}
      </ScrollView>
      {bidTrip && (
        <BidModal trip={bidTrip} onClose={() => setBidTrip(null)} onSubmit={placeBid} feeInfo={flow?.feeInfo} />
      )}
    </View>
  );
}

function SegBtn({ label, on, onPress }) {
  return (
    <Pressable onPress={onPress} style={[styles.seg, on && styles.segOn]}>
      <Text style={[styles.segText, on && styles.segTextOn]}>{label}</Text>
    </Pressable>
  );
}

function Tag({ icon, text, tone }) {
  const c = tone === 'hot' ? colors.primary : tone === 'ok' ? colors.success : colors.textMuted;
  return (
    <View style={[styles.tag, tone === 'hot' && { backgroundColor: colors.primarySoft }]}>
      <Ionicons name={icon} size={12} color={c} />
      <Text style={[styles.tagText, { color: c }]}>{text}</Text>
    </View>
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
  headRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  mapToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  mapToggleText: { fontFamily: fonts.bodySemibold, fontSize: 12, color: colors.text },
  segment: { flexDirection: 'row', gap: 6, marginTop: 14, padding: 4, borderRadius: 12, backgroundColor: colors.surfaceMuted },
  seg: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center' },
  segOn: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  segText: { fontFamily: fonts.bodySemibold, fontSize: 13, color: colors.textMuted },
  segTextOn: { color: colors.text },
  note: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12, padding: 10, borderRadius: 10, backgroundColor: colors.surfaceMuted },
  noteText: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted, flex: 1 },
  empty: { fontFamily: fonts.body, fontSize: 14, color: colors.textMuted, textAlign: 'center', marginTop: 28 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: colors.surfaceMuted },
  tagText: { fontFamily: fonts.bodySemibold, fontSize: 11 },
  hint: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    padding: 12, borderRadius: 12, marginBottom: 14,
    backgroundColor: '#fff4ec',
  },
  hintText: { flex: 1, fontFamily: fonts.bodySemibold, fontSize: 13, color: '#9a3412' },
});
