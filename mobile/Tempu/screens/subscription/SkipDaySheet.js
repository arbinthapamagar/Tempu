// "Skip a day": the passenger says there's no ride on a day (sick, holiday...).
// At least 1 hour before the ride. A whole day skipped in time is added to the
// end of the plan, up to 4 a month.
import { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { userApi } from '../../api/user.api';
import { colors, radius, spacing, type } from '../../theme';

const REASONS = [
  { id: 'sick', label: 'Sick', icon: 'medkit-outline' },
  { id: 'holiday', label: 'Holiday', icon: 'sunny-outline' },
  { id: 'other', label: 'Other', icon: 'ellipsis-horizontal' },
];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// YYYY-MM-DD in Nepal time, `offset` days from today.
function nepalDate(offset = 0) {
  const d = new Date(Date.now() + offset * 864e5);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

// The next few days this plan runs on (weekdays), starting today.
function nextRideDays(sub, count = 7) {
  const days = Array.isArray(sub.days) && sub.days.length ? sub.days : [0, 1, 2, 3, 4, 5, 6];
  const skipped = new Set((sub.upcomingSkips || []).map((s) => s.date));
  const out = [];
  for (let i = 0; out.length < count && i < 21; i += 1) {
    const date = nepalDate(i);
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (!days.includes(dow) || skipped.has(date)) continue;
    const label = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : `${DAY_NAMES[dow]} ${Number(date.slice(8))}`;
    out.push({ date, label });
  }
  return out;
}

export default function SkipDaySheet({ sub, visible, onClose, onDone }) {
  const roundTrip = !!sub?.dropoffTime;
  const choices = useMemo(() => (sub ? nextRideDays(sub) : []), [sub]);
  const [date, setDate] = useState(null);
  const [legs, setLegs] = useState('both');
  const [reason, setReason] = useState('sick');
  const [busy, setBusy] = useState(false);
  const picked = date || choices[0]?.date;

  const save = async () => {
    if (!picked) return;
    setBusy(true);
    try {
      const res = await userApi.skipSubscriptionDay(sub._id, { date: picked, legs, reason });
      onDone?.();
      onClose();
      Alert.alert('Day skipped', `${res?.message || 'Done.'} Your driver has been told.`);
    } catch (e) {
      Alert.alert('Could not skip', e?.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={styles.sheet}>
        <View style={styles.handle} />
        <Text style={styles.title}>Skip a day</Text>
        <Text style={styles.sub}>No ride that day? Tell us at least 1 hour before so your driver doesn't wait.</Text>

        <Text style={styles.section}>Which day</Text>
        {choices.length === 0 ? (
          <Text style={styles.sub}>No rides in the next 3 weeks to skip.</Text>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {choices.map((c) => (
              <Pill key={c.date} label={c.label} on={picked === c.date} onPress={() => setDate(c.date)} />
            ))}
          </ScrollView>
        )}

        {roundTrip && (
          <>
            <Text style={styles.section}>Which ride</Text>
            <View style={styles.row}>
              <Pill label="Whole day" on={legs === 'both'} onPress={() => setLegs('both')} grow />
              <Pill label="Going only" on={legs === 'go'} onPress={() => setLegs('go')} grow />
              <Pill label="Return only" on={legs === 'return'} onPress={() => setLegs('return')} grow />
            </View>
          </>
        )}

        <Text style={styles.section}>Why</Text>
        <View style={styles.row}>
          {REASONS.map((r) => (
            <Pill key={r.id} label={r.label} icon={r.icon} on={reason === r.id} onPress={() => setReason(r.id)} grow />
          ))}
        </View>

        <View style={styles.note}>
          <Ionicons name="information-circle-outline" size={16} color={colors.textMuted} />
          <Text style={styles.noteText}>
            {legs === 'both'
              ? 'A whole day skipped in time is added to the end of your plan (up to 4 days a month).'
              : 'Only whole days are added back to your plan.'}
          </Text>
        </View>

        <Pressable style={[styles.cta, (!picked || busy) && { opacity: 0.5 }]} onPress={save} disabled={!picked || busy}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.ctaText}>Skip this ride</Text>}
        </Pressable>
      </View>
    </Modal>
  );
}

function Pill({ label, icon, on, onPress, grow }) {
  return (
    <Pressable onPress={onPress} style={[styles.pill, grow && { flex: 1 }, on && styles.pillOn]} hitSlop={4}>
      {icon ? <Ionicons name={icon} size={14} color={on ? colors.primaryDark : colors.text} /> : null}
      <Text style={[styles.pillText, on && { color: colors.primaryDark }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: spacing.xl, paddingBottom: spacing.xxl },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: spacing.md },
  title: { ...type.h2, color: colors.text },
  sub: { ...type.small, color: colors.textMuted, marginTop: spacing.xs },
  section: { ...type.eyebrow, color: colors.textMuted, marginTop: spacing.lg, marginBottom: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm },
  pill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: spacing.md, height: 42, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  pillOn: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  pillText: { ...type.caption, color: colors.text },
  note: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', marginTop: spacing.lg, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surfaceMuted },
  noteText: { ...type.small, color: colors.textMuted, flex: 1 },
  cta: { marginTop: spacing.xl, height: 54, borderRadius: radius.lg, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  ctaText: { ...type.bodyBold, color: '#fff' },
});
