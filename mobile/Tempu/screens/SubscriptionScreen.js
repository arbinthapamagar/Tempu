import { useCallback, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import RefreshControl from '../components/RefreshControl';
import { userApi } from '../api/user.api';
import { colors } from '../theme/colors';
import { radius, spacing, type } from '../theme';
import PlanSignup, { PURPOSES, WEEKDAYS } from './subscription/PlanSignup';
import { timeLabel } from './subscription/TimePicker';
import SkipDaySheet from './subscription/SkipDaySheet';
import PlanDriverProfile from './subscription/PlanDriverProfile';
import LiveRide from './subscription/LiveRide';
import PlanPitch from './subscription/PlanPitch';

const PLAN_FEATURES = [
  'Same Tempu driver every day',
  'Fixed pickup and return times',
  'About 10% cheaper than paying per ride',
  'Backup driver if yours is sick',
];

// Older plans used plan: 'parent' (school runs) with childName / schoolName.
function planTitle(sub) {
  if (sub.plan === 'parent') return 'Parent plan';
  const p = PURPOSES[sub.purpose];
  return p && sub.purpose !== 'other' ? `${p.label} plan` : 'Monthly plan';
}

function routeLabels(sub) {
  if (sub.plan === 'parent') return { from: 'Home', to: 'School' };
  return PURPOSES[sub.purpose] || PURPOSES.other;
}

function daysLabel(days) {
  if (!Array.isArray(days) || !days.length) return 'Sun - Fri';
  const sorted = [...days].sort();
  if (sorted.length === 7) return 'Every day';
  if (sorted.join() === '0,1,2,3,4,5') return 'Sun - Fri';
  return sorted.map((d) => WEEKDAYS[d]).join(', ');
}

function driverName(d) {
  return d?.userId?.name || 'Driver';
}

function todayLine(sub) {
  const t = sub.today;
  if (!t) return null;
  if (sub.status !== 'active' || !t.running) return 'No ride today';
  const legsCount = sub.dropoffTime ? 2 : 1;
  if (t.skipped?.length >= legsCount) return 'No ride today: you skipped it';
  if (t.finding) return sub.primaryDriver ? 'Today: finding a replacement driver' : 'Today: finding your driver';
  const who = t.driver ? `${t.driver.name || 'Driver'}${t.driver.vehiclePlate ? ` (${t.driver.vehiclePlate})` : ''}` : null;
  const why = { sick: 'is sick', personal: 'is away', vehicle_issue: 'has a vehicle problem' }[t.reason] || 'is off';
  const partly = t.skipped?.length ? ` (${t.skipped[0] === 'go' ? 'going' : 'return'} ride skipped)` : '';
  if (t.covering) return `Today your usual driver ${why}: ${who || 'a backup driver'} is covering${partly}`;
  return who ? `Today: ${who}${partly}` : `Ride today${partly}`;
}

function formatDate(value) {
  if (!value) return '-';
  return new Date(value).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function SubscriptionScreen({ onBack, initialTab = 'active', hideHeader }) {
  const [tab, setTab] = useState(initialTab);
  const [subscriptions, setSubscriptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [signingUp, setSigningUp] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await userApi.getMySubscriptions();
      setSubscriptions(res.data || []);
    } catch {
      // keep stale
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const onRefresh = () => { setRefreshing(true); load(); };

  const activeSubs = subscriptions.filter((s) => s.status === 'active' || s.status === 'paused');

  const handlePause = async (id) => {
    try {
      await userApi.pauseSubscription(id);
      setSubscriptions((prev) => prev.map((s) => s._id === id ? { ...s, status: 'paused' } : s));
    } catch (err) {
      Alert.alert('Error', err.message || 'Could not pause subscription.');
    }
  };

  const handleResume = async (id) => {
    try {
      await userApi.resumeSubscription(id);
      setSubscriptions((prev) => prev.map((s) => s._id === id ? { ...s, status: 'active' } : s));
    } catch (err) {
      Alert.alert('Error', err.message || 'Could not resume subscription.');
    }
  };

  const handleCancel = (id) => {
    Alert.alert('Cancel plan', 'Are you sure you want to cancel your subscription?', [
      { text: 'Keep plan', style: 'cancel' },
      {
        text: 'Cancel plan',
        style: 'destructive',
        onPress: async () => {
          try {
            await userApi.cancelSubscription(id);
            setSubscriptions((prev) => prev.map((s) => s._id === id ? { ...s, status: 'cancelled' } : s));
          } catch (err) {
            Alert.alert('Error', err.message || 'Could not cancel subscription.');
          }
        },
      },
    ]);
  };

  const onSignedUp = () => {
    setSigningUp(false);
    setTab('active');
    setLoading(true);
    load();
  };

  return (
    <View style={styles.root}>
      {/* As a tab, the app bar already names the screen and the menu is the
          way out — a second back + title row would just repeat it. */}
      {!hideHeader && (
        <View style={styles.header}>
          <Pressable onPress={onBack} style={styles.backBtn} hitSlop={8}>
            <View style={styles.backArrow} />
          </Pressable>
          <Text style={styles.headerTitle}>Subscriptions</Text>
          <View style={{ width: 40 }} />
        </View>
      )}

      <View style={styles.tabs}>
        <Pressable style={[styles.tab, tab === 'active' && !signingUp && styles.tabActive]} onPress={() => { setSigningUp(false); setTab('active'); }}>
          <Text style={[styles.tabText, tab === 'active' && !signingUp && styles.tabTextActive]}>My plan</Text>
        </Pressable>
        <Pressable style={[styles.tab, (tab === 'browse' || signingUp) && styles.tabActive]} onPress={() => { setSigningUp(false); setTab('browse'); }}>
          <Text style={[styles.tabText, (tab === 'browse' || signingUp) && styles.tabTextActive]}>Browse plans</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      >
        {signingUp ? (
          <PlanSignup onDone={onSignedUp} onCancel={() => setSigningUp(false)} showPitch={signingUp !== 'noPitch'} />
        ) : tab === 'active' ? (
          loading ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: 32 }} />
          ) : activeSubs.length ? (
            activeSubs.map((sub, i) => (
              <View key={sub._id} style={i > 0 && styles.subGap}>
                <ActiveSubscription
                  onChanged={load}
                  sub={sub}
                  onPause={() => handlePause(sub._id)}
                  onResume={() => handleResume(sub._id)}
                  onCancel={() => handleCancel(sub._id)}
                />
              </View>
            ))
          ) : (
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyTitle}>No plan yet</Text>
              <PlanPitch style={styles.emptyPitch} />
              <Pressable style={styles.browseCta} onPress={() => setSigningUp('noPitch')}>
                <Text style={styles.browseCtaText}>Get a monthly plan</Text>
              </Pressable>
            </View>
          )
        ) : (
          <PlanCard onSignUp={() => setSigningUp(true)} />
        )}
      </ScrollView>
    </View>
  );
}

// One plan as a compact card: the essentials up top, the rest behind
// "Show details".
function ActiveSubscription({ sub, onPause, onResume, onCancel, onChanged }) {
  const [open, setOpen] = useState(false);
  const [skipOpen, setSkipOpen] = useState(false);
  const [profileId, setProfileId] = useState(null);
  const skips = sub.upcomingSkips || [];
  const lateLegs = sub.today?.driverLateLegs || [];

  const undoSkip = (date) => {
    Alert.alert('Ride that day after all?', 'Your driver will be told you are riding.', [
      { text: 'No', style: 'cancel' },
      {
        text: 'Yes, I\'m riding',
        onPress: async () => {
          try {
            await userApi.unskipSubscriptionDay(sub._id, date);
            onChanged?.();
          } catch (e) {
            Alert.alert('Could not undo', e?.message || 'Please try again.');
          }
        },
      },
    ]);
  };

  // "Driver didn't come": shown 15 min after a ride's time if nobody came.
  const driverLate = (leg) => {
    Alert.alert('Driver didn\'t come?', 'We\'ll tell the Tempu office right away and add a free day to your plan.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Report',
        style: 'destructive',
        onPress: async () => {
          try {
            const res = await userApi.reportSubscriptionDriverNoShow(sub._id, leg);
            Alert.alert('Reported', res?.message || 'The office has been told.');
            onChanged?.();
          } catch (e) {
            Alert.alert('Could not report', e?.message || 'Please try again.');
          }
        },
      },
    ]);
  };
  const labels = routeLabels(sub);
  const isOld = sub.plan === 'parent';
  const primary = sub.primaryDriver;
  const backups = (sub.backupDrivers || []).filter(Boolean);
  const covers = sub.upcomingCovers || [];
  const today = todayLine(sub);
  const riderName = sub.riderName || sub.childName;
  const phone = primary?.userId?.phone;
  const paused = sub.status === 'paused';

  return (
    <View style={styles.planBox}>
      <View style={styles.boxTop}>
        <Text style={styles.boxTitle} numberOfLines={1}>{planTitle(sub)}</Text>
        <View style={[styles.statusPill, paused && styles.statusPillPaused]}>
          <Text style={[styles.statusText, paused && styles.statusTextPaused]}>{sub.status}</Text>
        </View>
      </View>
      <Text style={styles.boxRoute} numberOfLines={2}>{labels.from} → {labels.to}</Text>
      <Text style={styles.boxTimes}>
        {sub.pickupTime ? timeLabel(sub.pickupTime) : '-'}
        {sub.dropoffTime ? `, back ${timeLabel(sub.dropoffTime)}` : ', one way'} · {daysLabel(sub.days)}
      </Text>

      {!!today && (
        <Pressable
          style={styles.todayCard}
          disabled={!sub.today?.covering || !sub.today?.driver?._id}
          onPress={() => setProfileId(sub.today.driver._id)}
        >
          <Ionicons name="today-outline" size={16} color={colors.primary} />
          <Text style={styles.todayText}>{today}</Text>
          {sub.today?.covering && sub.today?.driver?._id ? <Ionicons name="chevron-forward" size={14} color={colors.textMuted} /> : null}
        </Pressable>
      )}

      {sub.status === 'active' ? <LiveRide sub={sub} /> : null}

      {lateLegs.map((leg) => (
        <Pressable key={leg} style={styles.lateBtn} onPress={() => driverLate(leg)}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
          <Text style={styles.lateText}>Driver didn't come for the {leg === 'go' ? 'going' : 'return'} ride?</Text>
        </Pressable>
      ))}

      {skips.map((k) => (
        <View key={k.date} style={styles.skipRow}>
          <Ionicons name="close-circle-outline" size={16} color={colors.textMuted} />
          <Text style={styles.skipText} numberOfLines={1}>
            {formatDate(k.date)} · {k.legs === 'both' ? 'no ride' : k.legs === 'go' ? 'no going ride' : 'no return ride'}
            {k.extended ? ' · +1 day' : ''}
          </Text>
          <Pressable onPress={() => undoSkip(k.date)} hitSlop={8}>
            <Text style={styles.undoText}>Undo</Text>
          </Pressable>
        </View>
      ))}

      <View style={styles.driverRow}>
        <Ionicons name={primary ? 'person-circle-outline' : 'time-outline'} size={22} color={colors.textMuted} />
        {/* Tap the driver for their full profile, documents and police report. */}
        <Pressable style={{ flex: 1 }} disabled={!primary} onPress={() => setProfileId(primary?._id)}>
          {primary ? (
            <>
              <Text style={styles.driverName}>{driverName(primary)}</Text>
              <Text style={styles.driverMeta} numberOfLines={1}>
                {[primary.vehiclePlate, primary.rating != null ? `★ ${Number(primary.rating).toFixed(1)}` : null].filter(Boolean).join(' · ')}
              </Text>
            </>
          ) : (
            <Text style={styles.driverMeta}>Finding your Tempu driver. We'll let you know.</Text>
          )}
          {primary ? <Text style={styles.profileLink}>View profile and documents</Text> : null}
        </Pressable>
        {!!phone && (
          <Pressable style={styles.callBtn} onPress={() => Linking.openURL(`tel:${phone}`)} hitSlop={6}>
            <Ionicons name="call" size={16} color="#fff" />
          </Pressable>
        )}
      </View>

      <View style={styles.boxFoot}>
        <Text style={styles.boxPrice}>
          Rs {sub.monthlyPrice?.toLocaleString()}<Text style={styles.boxPer}> /month · until {formatDate(sub.endDate)}</Text>
        </Text>
        {sub.status === 'active' && (
          <Pressable onPress={() => setSkipOpen(true)} hitSlop={8} style={[styles.moreBtn, { marginRight: spacing.md }]}>
            <Ionicons name="calendar-clear-outline" size={14} color={colors.text} />
            <Text style={styles.moreText}>Skip a day</Text>
          </Pressable>
        )}
        <Pressable onPress={() => setOpen((o) => !o)} hitSlop={8} style={styles.moreBtn}>
          <Text style={styles.moreText}>{open ? 'Hide' : 'Details'}</Text>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} color={colors.text} />
        </Pressable>
      </View>

      {open && (
        <View style={styles.details}>
          <Row label={labels.from} value={sub.pickup?.address} />
          <Row label={labels.to} value={sub.dropoff?.address} />
          {!!riderName && <Row label={isOld || sub.purpose === 'school' ? 'Student' : 'Rider'} value={riderName} />}
          {!!sub.riderPhone && <Row label="Rider phone" value={sub.riderPhone} />}
          {!!sub.schoolName && <Row label="School" value={sub.schoolName} />}
          {backups.length ? backups.map((b, i) => (
            <Pressable key={b._id || i} onPress={() => setProfileId(b._id)}>
              <Row label={`Backup ${i + 1}`} value={`${driverName(b)}  ›`} />
            </Pressable>
          )) : <Row label="Backups" value="None yet" />}
          {covers.map((c, i) => (
            <Row key={`${c.date}-${i}`} label={formatDate(c.date)} value={c.covered ? 'Backup driver covering' : 'Finding a cover driver'} />
          ))}
          <Row label="Started" value={formatDate(sub.startDate)} />
          {sub.counts ? (
            <Row label="Skipped / no-shows" value={`${sub.counts.skipped} skipped · you missed ${sub.counts.riderNoShows} · driver missed ${sub.counts.driverNoShows}`} />
          ) : null}
          <Row label="Missed days" value={String(sub.missedDays?.length ?? 0)} last />

          <View style={styles.actionRow}>
            <Pressable style={styles.pauseBtn} onPress={paused ? onResume : onPause}>
              <Text style={styles.pauseBtnText}>{paused ? 'Resume' : 'Pause'}</Text>
            </Pressable>
            <Pressable style={styles.cancelBtn} onPress={onCancel}>
              <Text style={styles.cancelBtnText}>Cancel plan</Text>
            </Pressable>
          </View>
        </View>
      )}
      <SkipDaySheet sub={sub} visible={skipOpen} onClose={() => setSkipOpen(false)} onDone={onChanged} />
      <PlanDriverProfile planId={sub._id} driverId={profileId} visible={!!profileId} onClose={() => setProfileId(null)} />
    </View>
  );
}

function PlanCard({ onSignUp }) {
  return (
    <View style={styles.planCard}>
      <Text style={styles.planName}>Monthly Tempu plan</Text>
      <Text style={styles.planTag}>A regular ride to school, work or hospital and back, at the same times each day.</Text>
      <Text style={styles.planPer}>Price depends on your route. You see it before you sign up.</Text>
      <View style={styles.featureList}>
        {PLAN_FEATURES.map((f) => (
          <View key={f} style={styles.featureRow}>
            <Ionicons name="checkmark" size={18} color={colors.success} />
            <Text style={styles.featureText}>{f}</Text>
          </View>
        ))}
      </View>
      <Pressable style={styles.subscribeBtn} onPress={onSignUp}>
        <Text style={styles.subscribeBtnText}>Sign up</Text>
      </Pressable>
    </View>
  );
}

function Row({ label, value, last }) {
  return (
    <View style={[styles.row, last && styles.rowLast]}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue} numberOfLines={1}>{value ?? '-'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
  },
  backBtn: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  backArrow: { width: 10, height: 10, borderLeftWidth: 2, borderBottomWidth: 2, borderColor: colors.text, transform: [{ rotate: '45deg' }], marginLeft: 4 },
  headerTitle: { ...type.h2, color: colors.text },

  tabs: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingVertical: spacing.md },
  tab: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  tabActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  tabText: { ...type.caption, color: colors.textMuted },
  tabTextActive: { color: colors.primaryDark },

  scroll: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xxxl + spacing.sm, paddingTop: spacing.xs },
  subBanner: { width: '100%', height: 230, borderRadius: radius.xl, marginBottom: spacing.lg },

  emptyWrap: { paddingTop: spacing.xl },
  emptyPitch: { marginTop: spacing.sm },
  emptyTitle: { ...type.h1, color: colors.text },
  emptySub: { ...type.body, color: colors.textMuted, marginTop: spacing.sm, textAlign: 'center' },
  browseCta: { marginTop: spacing.xl, paddingHorizontal: spacing.xxl, paddingVertical: spacing.md + 2, backgroundColor: colors.primary, borderRadius: radius.lg, alignItems: 'center' },
  browseCtaText: { ...type.bodyBold, color: '#fff' },

  // Charcoal hero, price in orange.
  heroCard: { backgroundColor: colors.surfaceDark, borderRadius: radius.xl, padding: spacing.xl, marginBottom: spacing.xl },
  heroTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroPlanPill: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 1, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.12)' },
  heroPlanPillText: { ...type.eyebrow, color: '#fff' },
  heroStatus: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2, paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 1, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.12)' },
  heroStatusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#fff' },
  heroStatusText: { ...type.micro, color: '#fff', textTransform: 'capitalize' },
  heroTitle: { ...type.display, color: '#fff', marginTop: spacing.lg },
  heroTagline: { ...type.body, color: 'rgba(255,255,255,0.7)', marginTop: spacing.xs },
  heroPrice: { color: colors.primary, fontSize: 32, fontFamily: type.display.fontFamily, marginTop: spacing.md, letterSpacing: -1 },
  heroPer: { fontSize: 14, fontFamily: type.bodyBold.fontFamily },
  heroRenewsPill: { alignSelf: 'flex-start', marginTop: spacing.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 2, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.10)' },
  heroRenews: { ...type.caption, color: 'rgba(255,255,255,0.85)' },

  sectionTitle: { ...type.eyebrow, color: colors.textMuted, marginTop: spacing.xxl, marginBottom: spacing.md, paddingHorizontal: spacing.xs },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, overflow: 'hidden' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md + 2, borderBottomWidth: 1, borderBottomColor: colors.divider },
  rowLast: { borderBottomWidth: 0 },
  rowLabel: { ...type.small, color: colors.textMuted },
  rowValue: { ...type.bodyBold, color: colors.text, flexShrink: 1, textAlign: 'right' },

  planBox: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, padding: spacing.lg, gap: spacing.sm + 2 },
  boxTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  boxTitle: { ...type.h2, color: colors.text, flex: 1 },
  statusPill: { paddingHorizontal: spacing.sm + 2, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: colors.successSoft },
  statusPillPaused: { backgroundColor: colors.surfaceMuted },
  statusText: { ...type.micro, color: colors.success, textTransform: 'capitalize' },
  statusTextPaused: { color: colors.textMuted },
  boxRoute: { ...type.bodyBold, color: colors.text },
  boxTimes: { ...type.small, color: colors.textMuted },
  boxFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.divider },
  boxPrice: { ...type.bodyBold, color: colors.primary, flex: 1 },
  boxPer: { ...type.small, color: colors.textMuted },
  moreBtn: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  lateBtn: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2, borderRadius: radius.md, backgroundColor: colors.dangerSoft },
  lateText: { ...type.caption, color: colors.danger, flex: 1 },
  skipRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  skipText: { ...type.small, color: colors.textMuted, flex: 1 },
  undoText: { ...type.caption, color: colors.text, textDecorationLine: 'underline' },
  profileLink: { ...type.caption, color: colors.text, marginTop: 2, textDecorationLine: 'underline' },
  moreText: { ...type.caption, color: colors.text },
  details: { marginHorizontal: -spacing.lg, marginBottom: -spacing.lg, borderTopWidth: 1, borderTopColor: colors.divider },
  actionRow: { flexDirection: 'row', gap: spacing.sm, padding: spacing.lg },
  pauseBtn: { flex: 1, paddingVertical: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center' },
  pauseBtnText: { ...type.bodyBold, color: colors.text },
  cancelBtn: { flex: 1, paddingVertical: spacing.md, borderRadius: radius.lg, backgroundColor: colors.dangerSoft, alignItems: 'center' },
  cancelBtnText: { ...type.bodyBold, color: colors.danger },

  planCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, padding: spacing.xl, marginBottom: spacing.lg },
  planBadge: { alignSelf: 'flex-start', paddingHorizontal: spacing.md, height: 28, borderRadius: radius.pill, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  planBadgeText: { ...type.micro, color: colors.primaryDark },
  planName: { ...type.h1, color: colors.text },
  planTag: { ...type.body, color: colors.textMuted, marginTop: spacing.xs },
  planPrice: { color: colors.primary, fontSize: 30, fontFamily: type.display.fontFamily, marginTop: spacing.md, letterSpacing: -0.5 },
  planPer: { ...type.caption, color: colors.textMuted, marginTop: spacing.md },

  subGap: { marginTop: spacing.md },
  todayCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 4, borderRadius: radius.md, backgroundColor: colors.primarySoft },
  todayText: { ...type.small, color: colors.text, flex: 1 },
  rowEnd: { marginTop: -1, height: 1, backgroundColor: colors.surface },
  driverRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs },
  driverName: { ...type.bodyBold, color: colors.text },
  driverMeta: { ...type.small, color: colors.textMuted, marginTop: 2 },
  callBtn: { width: 34, height: 34, borderRadius: radius.pill, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' },
  backupWrap: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
  backupNames: { ...type.bodyBold, color: colors.text, marginTop: 2 },
  featureList: { marginTop: spacing.lg, gap: spacing.md },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  featureCheck: { color: colors.primary, fontSize: 12, fontFamily: type.bodyBold.fontFamily, width: 22, height: 22, lineHeight: 22, textAlign: 'center', borderRadius: radius.pill, backgroundColor: colors.primarySoft, overflow: 'hidden' },
  featureText: { ...type.small, color: colors.text, flex: 1 },
  subscribeBtn: { marginTop: spacing.xl, paddingVertical: spacing.md + 3, borderRadius: radius.lg, backgroundColor: colors.primary, alignItems: 'center' },
  subscribeBtnText: { ...type.bodyBold, color: '#fff' },
});
