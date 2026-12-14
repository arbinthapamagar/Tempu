import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import RefreshControl from '../../components/RefreshControl';
import { bidApi } from '../../api/trip.api';
import { userApi } from '../../api/user.api';
import { Button, Chip, FormField, Sheet } from '../../components/ui';
import { colors, radius, shadow, spacing, type } from '../../theme';
import { formatDateInput } from '../../utils/dateInput';
import { fonts } from '../../theme/type';
import { PaymentMethodPicker, useGatewayTopup, usePaymentMethods } from '../../components/PaymentTopup';
import { kmLabel } from '../../utils/distance';
import { DEFAULT_MIN_TOPUP, feePct, rs, rsPerKm } from '../../utils/fee';

function money(n) {
  const v = Number(n || 0);
  // "-Rs 40", not "Rs -40"
  return `${v < 0 ? '-' : ''}Rs ${Math.abs(v).toLocaleString()}`;
}

const MIN_WITHDRAWAL = 100;

const BID_STATUS_COLOR = {
  accepted: colors.success,
  pending: colors.warn,
  rejected: colors.danger,
  expired: colors.textFaint,
};

const WITHDRAWAL_STATUS_COLOR = {
  pending: colors.warn,
  approved: colors.success,
  paid: colors.success,
  rejected: colors.danger,
};

const METHODS = [
  { key: 'bank', label: 'Bank' },
  { key: 'khalti', label: 'Khalti' },
  { key: 'esewa', label: 'eSewa' },
];

// Quick top-up amounts for the prepaid fee balance (Rs 100 is the default).
const TOPUP_OPTIONS = [100, 200, 500, 1000];

export default function DriverEarnings({ openTopup, onTopupOpened }) {
  const [stats, setStats] = useState(null);
  const [bids, setBids] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Cashout form
  const [showCashout, setShowCashout] = useState(false);
  const [method, setMethod] = useState('bank');
  // Which balance to cash out: earnings & bonuses, or unused top-up.
  const [source, setSource] = useState('wallet');
  const [amount, setAmount] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [walletId, setWalletId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Top-up form (prepaid fee balance)
  const [showTopup, setShowTopup] = useState(false);
  const [topupMethod, setTopupMethod] = useState('esewa');
  const [topupAmount, setTopupAmount] = useState('100');

  // Earnings breakdown (today/week/month totals + per-day chart) & date filter
  const [breakdown, setBreakdown] = useState({ totals: { today: 0, week: 0, month: 0 }, series: [] });
  const [rangePreset, setRangePreset] = useState('7d'); // '7d' | '30d' | 'month' | 'custom'
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const loadBreakdown = useCallback(async (preset, cf, ct) => {
    const ymd = (d) => d.toISOString().slice(0, 10);
    const today = new Date();
    let params = {};
    if (preset === '30d') {
      const f = new Date(today); f.setDate(f.getDate() - 29);
      params = { from: ymd(f), to: ymd(today) };
    } else if (preset === 'month') {
      params = { from: ymd(new Date(today.getFullYear(), today.getMonth(), 1)), to: ymd(today) };
    } else if (preset === 'custom') {
      if (!cf || !ct) return;
      params = { from: cf, to: ct };
    } // '7d' → no params (backend defaults to last 7 days)
    try {
      const res = await userApi.getEarningsBreakdown(params);
      if (res.data) setBreakdown(res.data);
    } catch {
      // keep previous
    }
  }, []);

  const applyRange = (preset) => {
    setRangePreset(preset);
    if (preset !== 'custom') loadBreakdown(preset);
  };

  const load = useCallback(async () => {
    try {
      const [earnRes, bidRes, wRes] = await Promise.all([
        userApi.getMyEarnings(),
        bidApi.getMyBids({ limit: 20 }),
        userApi.getMyWithdrawals(),
      ]);
      setStats(earnRes.data);
      setBids(bidRes.data?.bids || []);
      setWithdrawals(wRes.data || []);
    } catch {
      // leave previous data
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Gateway top-up of the prepaid fee balance; reloads stats once it settles.
  const topupMethods = usePaymentMethods();
  const driverTopup = useGatewayTopup('driver', () => load());

  useEffect(() => { load(); }, [load]);
  // Sent here from the Drive tab's "Top up" button.
  useEffect(() => {
    if (openTopup) { setShowTopup(true); onTopupOpened?.(); }
  }, [openTopup, onTopupOpened]);
  useEffect(() => { loadBreakdown('7d'); }, [loadBreakdown]);

  const balance = Number(stats?.walletBalance || 0);
  const feeBalance = Number(stats?.topupBalance || 0);
  const pct = feePct(stats);
  const minTopup = Number(stats?.minBalance ?? DEFAULT_MIN_TOPUP);
  const summary = breakdown.summary || null;
  const recentTrips = breakdown.trips || [];
  const days = breakdown.days || [];
  const fromBalance = source === 'topup' ? Math.max(0, feeBalance) : balance;
  const openCashout = (from) => { setSource(from); setShowCashout(true); };

  const resetForm = () => {
    setAmount(''); setBankName(''); setAccountName(''); setAccountNumber(''); setWalletId('');
    setMethod('bank');
  };

  const submitCashout = async () => {
    const parsed = parseFloat(amount);
    if (!parsed || parsed < MIN_WITHDRAWAL) {
      Alert.alert('Invalid amount', `Minimum withdrawal is ${money(MIN_WITHDRAWAL)}.`);
      return;
    }
    if (parsed > fromBalance) {
      Alert.alert('Insufficient balance', 'You cannot withdraw more than your available balance.');
      return;
    }
    if (method === 'bank' && (!bankName || !accountName || !accountNumber)) {
      Alert.alert('Missing details', 'Please fill in your bank name, account name and account number.');
      return;
    }
    if (method !== 'bank' && !walletId) {
      Alert.alert('Missing details', `Please enter your ${method === 'khalti' ? 'Khalti' : 'eSewa'} ID / phone number.`);
      return;
    }

    setSubmitting(true);
    try {
      const destination = method === 'bank'
        ? { bankName, accountName, accountNumber }
        : { walletId };
      const res = await userApi.requestWithdrawal({ amount: parsed, method, destination, source });
      setShowCashout(false);
      resetForm();
      Alert.alert('Request sent', res?.message && res.message !== 'Withdrawal requested' ? res.message : 'Your withdrawal request has been submitted for approval.');
      load();
    } catch (e) {
      Alert.alert('Failed', e?.message || 'Could not submit withdrawal.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitTopup = async () => {
    const parsed = Number(topupAmount);
    if (!Number.isInteger(parsed) || parsed < 10) {
      Alert.alert('Invalid amount', 'Enter a whole amount of at least Rs 10.');
      return;
    }
    if (await driverTopup.start({ amount: parsed, method: topupMethod })) {
      setShowTopup(false);
      setTopupAmount('100');
    }
  };

  if (loading) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <>
      <ScrollView
        style={styles.root}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); load(); loadBreakdown(rangePreset, customFrom, customTo); }}
            tintColor={colors.primary}
          />
        }
      >
        <Text style={styles.title}>Earnings</Text>

        <View style={styles.heroCard}>
          <Text style={styles.heroLabel}>Total earnings</Text>
          <Text style={styles.heroValue}>{money(stats?.earnings)}</Text>
        </View>

        {/* Today / week / month totals */}
        <View style={styles.statRow}>
          <View style={styles.statBox}>
            <Text style={styles.totalValue} numberOfLines={1} adjustsFontSizeToFit>{money(breakdown.totals?.today)}</Text>
            <Text style={styles.statLabel}>Today</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.totalValue} numberOfLines={1} adjustsFontSizeToFit>{money(breakdown.totals?.week)}</Text>
            <Text style={styles.statLabel}>This week</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.totalValue} numberOfLines={1} adjustsFontSizeToFit>{money(breakdown.totals?.month)}</Text>
            <Text style={styles.statLabel}>This month</Text>
          </View>
        </View>

        {/* Earnings chart + date filter */}
        <Text style={styles.sectionTitle}>Daily earnings</Text>
        <View style={styles.rangeRow}>
          {[
            { key: '7d', label: '7 days' },
            { key: '30d', label: '30 days' },
            { key: 'month', label: 'This month' },
            { key: 'custom', label: 'Custom' },
          ].map((r) => (
            <Chip key={r.key} label={r.label} active={rangePreset === r.key} onPress={() => applyRange(r.key)} />
          ))}
        </View>

        {rangePreset === 'custom' && (
          <View style={styles.customRange}>
            <View style={styles.customFields}>
              <View style={{ flex: 1 }}>
                <FormField label="From" value={customFrom} onChangeText={(t) => setCustomFrom(formatDateInput(t))} placeholder="YYYY-MM-DD" keyboardType="number-pad" />
              </View>
              <View style={{ flex: 1 }}>
                <FormField label="To" value={customTo} onChangeText={(t) => setCustomTo(formatDateInput(t))} placeholder="YYYY-MM-DD" keyboardType="number-pad" />
              </View>
            </View>
            <Button label="Apply" size="sm" onPress={() => loadBreakdown('custom', customFrom, customTo)} />
          </View>
        )}

        <EarningsChart series={breakdown.series || []} />

        {/* Take-home per km and Tempu fees for the range above */}
        {summary && summary.trips > 0 ? (
          <View style={styles.statRow}>
            <View style={styles.statBox}>
              <Text style={styles.totalValue} numberOfLines={1} adjustsFontSizeToFit>
                {summary.avgPerKm != null ? rsPerKm(summary.avgPerKm) : '-'}
              </Text>
              <Text style={styles.statLabel}>Average per km</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.totalValue} numberOfLines={1} adjustsFontSizeToFit>{rs(summary.net)}</Text>
              <Text style={styles.statLabel}>You kept</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.totalValue} numberOfLines={1} adjustsFontSizeToFit>{rs(summary.feesPaid)}</Text>
              <Text style={styles.statLabel}>Tempu fees</Text>
            </View>
          </View>
        ) : null}
        {summary && summary.trips > 0 ? (
          <Text style={styles.summaryNote}>
            {summary.trips} {summary.trips === 1 ? 'trip' : 'trips'} · fares {rs(summary.fares)}
            {summary.km > 0 ? ` · ${kmLabel(summary.km)} driven` : ''}
            {summary.kmTrips < summary.trips ? ` (per km from ${summary.kmTrips} trips with known km)` : ''}
          </Text>
        ) : null}

        {/* Withdrawable balance + cash out */}

        {/* Available balance + cash out */}
        <View style={styles.balanceCard}>
          <View style={{ flex: 1 }}>
            <Text style={styles.balanceLabel}>Available to withdraw</Text>
            <Text style={styles.balanceValue}>{money(balance)}</Text>
            <Text style={styles.feeHint}>App-paid fares, standby pay and bonuses. Cash fares are already with you.</Text>
          </View>
          <Button
            label="Cash out"
            size="sm"
            onPress={() => openCashout('wallet')}
            disabled={balance < MIN_WITHDRAWAL}
          />
        </View>

        {/* Prepaid top-up — Tempu's fee on each fare is taken from here */}
        <View style={styles.balanceCard}>
          <View style={{ flex: 1 }}>
            <Text style={styles.balanceLabel}>Fee balance</Text>
            <Text style={[styles.balanceValue, feeBalance < 0 && { color: colors.danger }]}>{money(feeBalance)}</Text>
            <Text style={styles.feeHint}>
              {feeBalance < minTopup
                ? `Top up to ride. You need at least ${rs(minTopup)} to go online.`
                : pct > 0
                  ? `Tempu takes ${pct}% of each fare from here.`
                  : 'Tempu takes a small fee per ride from here.'}
            </Text>
          </View>
          <View style={{ gap: spacing.xs }}>
            <Button label="Top up" size="sm" onPress={() => setShowTopup(true)} />
            {feeBalance >= MIN_WITHDRAWAL ? (
              <Button label="Withdraw" size="sm" variant="ghost" onPress={() => openCashout('topup')} />
            ) : null}
          </View>
        </View>

        <View style={styles.statRow}>
          <View style={styles.statBox}>
            <Text style={styles.statValue}>{stats?.totalRides ?? 0}</Text>
            <Text style={styles.statLabel}>Rides</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statValue}>
              {stats?.totalRatings ? Number(stats.rating).toFixed(1) : '-'}
            </Text>
            <Text style={styles.statLabel}>Rating</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statValue}>{stats?.cancelledRides ?? 0}</Text>
            <Text style={styles.statLabel}>Cancelled</Text>
          </View>
        </View>

        {/* Each day: what they kept, km driven and Rs/km */}
        {days.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>By day</Text>
            {days.map((d) => (
              <View key={d.date} style={styles.tripRow}>
                <View style={styles.tripHead}>
                  <Text style={styles.tripRoute} numberOfLines={1}>
                    {new Date(`${d.date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}
                  </Text>
                  <Text style={styles.tripKeep}>{rs(d.net)}</Text>
                </View>
                <Text style={styles.bidMeta}>
                  {d.trips} {d.trips === 1 ? 'trip' : 'trips'} · fares {rs(d.fares)} · Tempu fee -{rs(d.fees)}
                </Text>
                <Text style={styles.bidMeta}>
                  {d.km > 0 ? `${kmLabel(d.km)} driven · ${rsPerKm(d.perKm)}` : 'km not recorded'}
                </Text>
              </View>
            ))}
          </>
        )}

        {/* Completed trips in the range: fare, fee, take-home, km */}
        {recentTrips.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>Trips</Text>
            {recentTrips.map((t) => (
              <View key={t._id} style={styles.tripRow}>
                <View style={styles.tripHead}>
                  <Text style={styles.tripRoute} numberOfLines={1}>
                    {t.pickup || 'Pickup'} → {t.dropoff || 'Drop-off'}
                  </Text>
                  <Text style={styles.tripKeep}>{rs(t.net)}</Text>
                </View>
                <Text style={styles.bidMeta}>
                  Fare {rs(t.fare)} · Tempu fee -{rs(t.fee)} · you kept {rs(t.net)}
                </Text>
                <Text style={styles.bidMeta}>
                  {t.completedAt ? new Date(t.completedAt).toLocaleDateString() : ''}
                  {t.km ? ` · ${kmLabel(t.km)} driven · ${rsPerKm(t.perKm)}` : ' · km not recorded'}
                </Text>
              </View>
            ))}
          </>
        )}

        {/* Withdrawal history */}
        {withdrawals.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>Withdrawals</Text>
            {withdrawals.map((w) => (
              <View key={w._id} style={styles.bidRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.bidRoute}>{money(w.amount)} · {w.method}</Text>
                  <Text style={styles.bidMeta}>{new Date(w.createdAt).toLocaleDateString()}</Text>
                </View>
                <Text style={[styles.bidStatus, { color: WITHDRAWAL_STATUS_COLOR[w.status] || colors.textMuted }]}>
                  {w.status}
                </Text>
              </View>
            ))}
          </>
        )}

        <Text style={styles.sectionTitle}>Recent bids</Text>
        {bids.length === 0 ? (
          <Text style={styles.empty}>No bids yet. Go online and start bidding on trips.</Text>
        ) : (
          bids.map((b) => (
            <View key={b._id} style={styles.bidRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.bidRoute} numberOfLines={1}>
                  {b.tripId?.pickup?.address || 'Trip'} → {b.tripId?.dropoff?.address || ''}
                </Text>
                <Text style={styles.bidMeta}>{money(b.amount)}</Text>
              </View>
              <Text style={[styles.bidStatus, { color: BID_STATUS_COLOR[b.status] || colors.textMuted }]}>
                {b.status}
              </Text>
            </View>
          ))
        )}
      </ScrollView>

      {/* Cashout sheet */}
      <Modal visible={showCashout} transparent animationType="slide" onRequestClose={() => setShowCashout(false)}>
        <Pressable style={styles.overlay} onPress={() => setShowCashout(false)} />
        <View style={styles.sheetWrap}>
          <Sheet tall>
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.sheetTitle}>Cash out</Text>
              <Text style={styles.fieldLabel}>From</Text>
              <View style={styles.methodRow}>
                <Chip label={`Earnings & bonuses · ${money(balance)}`} active={source === 'wallet'} onPress={() => setSource('wallet')} />
                <Chip label={`Top-up · ${money(Math.max(0, feeBalance))}`} active={source === 'topup'} onPress={() => setSource('topup')} />
              </View>
              <Text style={styles.sheetSub}>Available: {money(fromBalance)}</Text>
              {source === 'topup' ? (
                <Text style={styles.feeHint}>Keep at least {rs(minTopup)} in your top-up to go online.</Text>
              ) : null}

              <Text style={styles.fieldLabel}>Method</Text>
              <View style={styles.methodRow}>
                {METHODS.map((m) => (
                  <Chip key={m.key} label={m.label} active={method === m.key} onPress={() => setMethod(m.key)} />
                ))}
              </View>

              <View style={{ height: spacing.md }} />

              <FormField
                label="Amount (Rs)"
                value={amount}
                onChangeText={setAmount}
                placeholder={`Min ${MIN_WITHDRAWAL}`}
                keyboardType="numeric"
              />

              {method === 'bank' ? (
                <>
                  <FormField label="Bank name" value={bankName} onChangeText={setBankName} placeholder="e.g. Nabil Bank" />
                  <FormField label="Account name" value={accountName} onChangeText={setAccountName} placeholder="Account holder name" />
                  <FormField label="Account number" value={accountNumber} onChangeText={setAccountNumber} placeholder="Account number" keyboardType="numeric" />
                </>
              ) : (
                <FormField
                  label={`${method === 'khalti' ? 'Khalti' : 'eSewa'} ID / phone`}
                  value={walletId}
                  onChangeText={setWalletId}
                  placeholder="98XXXXXXXX"
                  keyboardType="phone-pad"
                />
              )}

              <View style={{ height: spacing.sm }} />
              <Button
                label={submitting ? 'Submitting…' : 'Request withdrawal'}
                onPress={submitCashout}
                disabled={submitting}
              />
              <View style={{ height: spacing.sm }} />
              <Button label="Cancel" variant="ghost" onPress={() => setShowCashout(false)} />
            </ScrollView>
          </Sheet>
        </View>
      </Modal>

      {/* Top-up sheet (prepaid fee balance) */}
      <Modal visible={showTopup} transparent animationType="slide" onRequestClose={() => setShowTopup(false)}>
        <Pressable style={styles.overlay} onPress={() => setShowTopup(false)} />
        <View style={styles.sheetWrap}>
          <Sheet tall>
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.sheetTitle}>Top up fee balance</Text>
              <Text style={styles.sheetSub}>Current: {money(feeBalance)}</Text>

              <Text style={styles.fieldLabel}>Pay with</Text>
              <PaymentMethodPicker methods={topupMethods} value={topupMethod} onChange={setTopupMethod} />

              <View style={{ height: spacing.md }} />
              <Text style={styles.fieldLabel}>Amount</Text>
              <View style={styles.methodRow}>
                {TOPUP_OPTIONS.map((a) => (
                  <Chip key={a} label={money(a)} active={String(a) === String(topupAmount)} onPress={() => setTopupAmount(String(a))} />
                ))}
              </View>

              <View style={{ height: spacing.md }} />
              <FormField
                label="Or enter amount (Rs)"
                value={topupAmount}
                onChangeText={(t) => setTopupAmount(t.replace(/[^0-9]/g, ''))}
                placeholder="100"
                keyboardType="numeric"
              />

              <Text style={styles.standbyNote}>
                You'll finish paying in {topupMethod === 'khalti' ? 'Khalti' : 'eSewa'}. Your fee balance updates once the payment is confirmed.
              </Text>

              <View style={{ height: spacing.sm }} />
              <Button
                label={driverTopup.starting ? 'Opening payment…' : `Pay ${money(Number(topupAmount) || 0)}`}
                onPress={submitTopup}
                disabled={driverTopup.starting}
              />
              <View style={{ height: spacing.sm }} />
              <Button label="Cancel" variant="ghost" onPress={() => setShowTopup(false)} />
            </ScrollView>
          </Sheet>
        </View>
      </Modal>
    </>
  );
}

// Simple hand-drawn bar chart (no chart library). One bar per day in the range.
function EarningsChart({ series }) {
  if (!series.length) {
    return <Text style={styles.chartEmpty}>No earnings in this range.</Text>;
  }
  const max = Math.max(1, ...series.map((s) => Number(s.amount) || 0));
  const CHART_H = 130;
  return (
    <View style={styles.chartCard}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.chartRow, styles.chartRowFill]}
      >
        {series.map((s) => {
          const amt = Number(s.amount) || 0;
          const h = amt > 0 ? Math.max(4, (amt / max) * CHART_H) : 3;
          return (
            <View key={s.date} style={styles.barCol}>
              <Text style={styles.barValue} numberOfLines={1}>{amt > 0 ? Math.round(amt) : ''}</Text>
              <View style={styles.barTrack}>
                <View style={[styles.bar, { height: h }, amt === 0 && styles.barEmpty]} />
              </View>
              {/* day of month only: "MM-DD" wrapped onto two lines in the 34px column */}
              <Text style={styles.barLabel} numberOfLines={1}>{String(Number(s.date.slice(8, 10)))}</Text>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  center: { alignItems: 'center', justifyContent: 'center' },
  // The driver top bar above already covers the status bar inset.
  content: { padding: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xxl },
  title: { ...type.h1, color: colors.text, marginBottom: spacing.lg },

  // Charcoal hero, total in orange.
  heroCard: {
    backgroundColor: colors.surfaceDark, borderRadius: radius.xl, padding: spacing.xl,
    paddingVertical: spacing.xxl,
    ...shadow.card,
  },
  heroLabel: { ...type.eyebrow, color: 'rgba(255,255,255,0.65)' },
  heroValue: { ...type.display, fontSize: 34, color: colors.primary, marginTop: 6 },

  balanceCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.surface, borderRadius: radius.xl, borderWidth: 1,
    borderColor: colors.border, padding: spacing.lg + 2, marginTop: spacing.md,
  },
  balanceLabel: { ...type.caption, color: colors.textMuted },
  balanceValue: { ...type.h1, color: colors.primary, marginTop: 2 },
  feeHint: { ...type.caption, color: colors.textFaint, marginTop: 4, maxWidth: 220 },
  standbyNote: { ...type.caption, color: colors.textFaint, marginTop: spacing.md, lineHeight: 18 },

  statRow: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.md },
  statBox: {
    flex: 1, backgroundColor: colors.surface, borderRadius: radius.xl,
    borderWidth: 1, borderColor: colors.border, paddingVertical: spacing.lg, paddingHorizontal: spacing.sm, alignItems: 'center',
  },
  statValue: { ...type.h2, color: colors.text },
  totalValue: { ...type.bodyBold, fontSize: 16, color: colors.primary },
  statLabel: { ...type.caption, color: colors.textMuted, marginTop: 2 },

  // ── Earnings chart + date filter ──────────────────────────────
  rangeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  customRange: { gap: spacing.sm, marginBottom: spacing.md },
  customFields: { flexDirection: 'row', gap: spacing.md },
  chartCard: {
    backgroundColor: colors.surface, borderRadius: radius.xl, borderWidth: 1,
    borderColor: colors.border, padding: spacing.lg, marginBottom: spacing.md,
  },
  chartRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, paddingVertical: spacing.xs },
  // Short ranges (7 days) spread across the card instead of bunching left;
  // long ones still scroll.
  chartRowFill: { flexGrow: 1, justifyContent: 'space-between' },
  barCol: { width: 34, alignItems: 'center', gap: 4 },
  barValue: { ...type.micro, color: colors.textMuted, height: 14 },
  barTrack: { height: 130, width: 22, justifyContent: 'flex-end', backgroundColor: colors.surfaceMuted, borderRadius: radius.sm, overflow: 'hidden' },
  bar: { width: 22, backgroundColor: colors.primary, borderRadius: radius.sm },
  barEmpty: { backgroundColor: colors.border },
  barLabel: { ...type.micro, color: colors.textFaint },
  chartEmpty: { ...type.body, color: colors.textMuted, textAlign: 'center', paddingVertical: spacing.lg },

  sectionTitle: { ...type.eyebrow, color: colors.textMuted, marginTop: spacing.xxl + 4, marginBottom: spacing.md },
  empty: { ...type.body, color: colors.textMuted },

  bidRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.surface, borderRadius: radius.xl, borderWidth: 1,
    borderColor: colors.border, padding: spacing.lg, marginBottom: spacing.sm,
  },
  bidRoute: { ...type.body, color: colors.text },
  tripRoute: { ...type.body, color: colors.text, flex: 1 },
  tripRow: {
    backgroundColor: colors.surface, borderRadius: radius.xl, borderWidth: 1,
    borderColor: colors.border, padding: spacing.lg, marginBottom: spacing.sm,
  },
  tripHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  tripKeep: { ...type.bodyBold, color: colors.primary },
  summaryNote: { ...type.caption, color: colors.textMuted, marginTop: spacing.sm },
  bidMeta: { ...type.caption, color: colors.textMuted, marginTop: 2 },
  bidStatus: { ...type.caption, fontFamily: fonts.bodyBold, textTransform: 'capitalize' },

  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(26,23,20,0.4)' },
  sheetWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  sheetTitle: { ...type.h2, color: colors.text },
  sheetSub: { ...type.caption, color: colors.textMuted, marginTop: 2, marginBottom: spacing.lg },
  fieldLabel: { ...type.eyebrow, color: colors.textMuted, marginBottom: 6 },
  methodRow: { flexDirection: 'row', gap: spacing.sm },
});
