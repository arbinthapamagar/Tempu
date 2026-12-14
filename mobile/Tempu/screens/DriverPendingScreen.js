import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { userApi } from '../api/user.api';
import { Button } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { colors } from '../theme/colors';
import { fonts, type } from '../theme/type';
import DriverVehicleScreen from './DriverVehicleScreen';
import StatusChip from './driver-signup/StatusChip';

// Fallback when the checklist can't be loaded.
const STEPS = [
  { state: 'done', text: 'Account created' },
  { state: 'active', text: 'Documents under review (usually within 24 hours)' },
  { state: 'todo', text: 'Approval — we\'ll notify you' },
];

const STEP_ICON = {
  done: { name: 'checkmark-circle', color: colors.success },
  active: { name: 'time', color: colors.warn },
  todo: { name: 'ellipse-outline', color: colors.textFaint },
};

const CLOSED_TEXT = {
  rejected: {
    title: 'Application not approved',
    body: 'We could not approve your driver application. Fix the sections marked below, or contact support.',
  },
  suspended: {
    title: 'Driver account paused',
    body: 'Your driver account is paused for now. Contact support to find out why and get back on the road.',
  },
};

const headline = (summary, status) => {
  if (!summary) return { title: 'Application sent', body: "We're checking your vehicle and licence details. You can start taking rides once it's approved." };
  if (summary.rejected > 0) return { title: 'A few things to fix', body: 'Our team needs new details for the sections marked "Fix needed". Fix just those and send them again.' };
  if (summary.missing > 0) return { title: 'Finish your application', body: 'Add the missing sections so our team can review everything.' };
  if (summary.allApproved && status === 'approved') return { title: 'All approved', body: 'Everything checks out. You can switch to driver mode.' };
  return { title: 'Application sent', body: "We're checking your details, usually within 24 hours. We'll notify you when it's done." };
};

// Where the application stands, one card per review section. `status` is the
// driver profile status; `onBack` returns to the passenger app (no onBack =
// sign out is the only way out).
export default function DriverPendingScreen({ status = 'pending', onBack, onContact }) {
  const { logout } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(status !== 'suspended');
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [fixing, setFixing] = useState(null); // section key open in the wizard

  const load = useCallback(async () => {
    if (status === 'suspended') return;
    try {
      const res = await userApi.getDriverVerification();
      setData(res.data);
      setLoadError('');
    } catch (e) {
      setLoadError(e?.message || 'Could not load your application.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [status]);

  useEffect(() => { load(); }, [load]);

  if (fixing) {
    return (
      <DriverVehicleScreen
        initialSection={fixing}
        onBack={() => setFixing(null)}
        onDone={() => { setFixing(null); setLoading(true); load(); }}
      />
    );
  }

  const liveStatus = data?.status || status;
  const closed = liveStatus === 'suspended' ? CLOSED_TEXT.suspended
    : liveStatus === 'rejected' && !(data?.summary?.rejected || data?.summary?.missing) ? CLOSED_TEXT.rejected
    : null;
  const head = closed || headline(data?.summary, liveStatus);
  const sections = data?.sections || [];
  const summary = data?.summary;

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView
        contentContainerStyle={styles.inner}
        refreshControl={status !== 'suspended' ? (
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} colors={[colors.primary]} tintColor={colors.primary} />
        ) : undefined}
      >
        {onBack ? (
          <Pressable onPress={onBack} hitSlop={10} style={styles.back} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </Pressable>
        ) : null}
        <Text style={styles.title}>{head.title}</Text>
        <Text style={styles.body}>{head.body}</Text>

        {summary && liveStatus !== 'suspended' ? (
          <View style={styles.progressWrap}>
            <View style={styles.progress}>
              <View style={[styles.progressFill, { width: `${(summary.approved / Math.max(summary.total, 1)) * 100}%` }]} />
            </View>
            <Text style={styles.progressText}>{summary.approved} of {summary.total} approved</Text>
          </View>
        ) : null}

        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginVertical: 24 }} />
        ) : null}

        {!loading && liveStatus !== 'suspended' && sections.length ? (
          <>
            <Text style={styles.eyebrow}>Your application</Text>
            {sections.map((s) => (
              <View key={s.key} style={[styles.card, s.status === 'rejected' && styles.cardRejected]}>
                <View style={styles.cardTop}>
                  <Text style={styles.cardTitle}>{s.label}</Text>
                  <StatusChip status={s.status} />
                </View>
                {s.status === 'rejected' ? (
                  <>
                    <View style={styles.reason}>
                      <Ionicons name="alert-circle" size={16} color={colors.danger} />
                      <Text style={styles.reasonText}>
                        {s.reason
                          || (s.docs || []).filter((d) => d.doc?.status === 'rejected' && d.doc.rejectionReason)
                            .map((d) => `${d.label}: ${d.doc.rejectionReason}`).join('\n')
                          || 'Our team asked for new details here.'}
                      </Text>
                    </View>
                    <Button label="Fix this" size="sm" style={styles.cardBtn} onPress={() => setFixing(s.key)} />
                  </>
                ) : null}
                {s.status === 'missing' ? (
                  <>
                    {s.missing?.length ? <Text style={styles.missing}>Still needed: {s.missing.join(', ')}</Text> : null}
                    <Button label="Add" size="sm" style={styles.cardBtn} onPress={() => setFixing(s.key)} />
                  </>
                ) : null}
              </View>
            ))}
          </>
        ) : null}

        {!loading && loadError && liveStatus !== 'suspended' ? (
          <>
            <View style={styles.steps}>
              {STEPS.map((s, i) => (
                <View key={s.text} style={[styles.step, i === STEPS.length - 1 && styles.stepLast]}>
                  <Ionicons name={STEP_ICON[s.state].name} size={20} color={STEP_ICON[s.state].color} />
                  <Text style={[styles.stepText, s.state === 'active' && styles.stepTextActive]}>{s.text}</Text>
                </View>
              ))}
            </View>
            <Pressable onPress={() => { setLoading(true); load(); }} style={styles.retryRow} hitSlop={8}>
              <Ionicons name="refresh" size={16} color={colors.textMuted} />
              <Text style={styles.retryText}>{loadError} Tap to retry.</Text>
            </Pressable>
          </>
        ) : null}

        <View style={{ height: 12 }} />
        {(liveStatus === 'rejected' || liveStatus === 'suspended') && onContact ? (
          <Button label="Contact support" onPress={onContact} style={{ marginBottom: 12 }} />
        ) : null}
        {onBack ? (
          <Button label="Back to rides" variant="secondary" onPress={onBack} />
        ) : (
          <Button label="Sign out" variant="secondary" onPress={logout} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  inner: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 64, paddingBottom: 40 },
  back: { position: 'absolute', top: 16, left: 20, zIndex: 1 },

  title: { color: colors.text, fontSize: 26, fontFamily: fonts.display, marginBottom: 8 },
  body: { color: colors.textMuted, fontSize: 15, fontFamily: fonts.body, lineHeight: 22, marginBottom: 20 },

  progressWrap: { marginBottom: 22 },
  progress: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: colors.success },
  progressText: { marginTop: 6, color: colors.textMuted, fontSize: 13, fontFamily: fonts.bodySemibold },

  eyebrow: { ...type.eyebrow, color: colors.textMuted, marginBottom: 10 },
  card: {
    backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border,
    padding: 16, marginBottom: 10,
  },
  cardRejected: { borderColor: colors.danger },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  cardTitle: { flex: 1, color: colors.text, fontSize: 15, fontFamily: fonts.bodyBold },
  reason: {
    flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginTop: 12,
    padding: 10, borderRadius: 12, backgroundColor: colors.dangerSoft,
  },
  reasonText: { flex: 1, color: colors.danger, fontSize: 13, fontFamily: fonts.body, lineHeight: 18 },
  missing: { marginTop: 8, color: colors.textMuted, fontSize: 13, fontFamily: fonts.body },
  cardBtn: { marginTop: 12, alignSelf: 'flex-start' },

  steps: {
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 16, marginBottom: 12,
  },
  step: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16, paddingHorizontal: 16,
    borderBottomWidth: 1, borderBottomColor: colors.divider,
  },
  stepLast: { borderBottomWidth: 0 },
  stepText: { flex: 1, color: colors.textMuted, fontSize: 14, fontFamily: fonts.body },
  stepTextActive: { color: colors.text, fontFamily: fonts.bodySemibold },
  retryRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  retryText: { flex: 1, color: colors.textMuted, fontSize: 13, fontFamily: fonts.body },
});
