import { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { userApi } from '../../api/user.api';
import { colors, radius, spacing, type } from '../../theme';
import { Button, Chip, FormField } from '../../components/ui';
import PlacePicker from './PlacePicker';
import PlanPitch from './PlanPitch';
import TimePicker from './TimePicker';

export const PURPOSES = {
  school: { label: 'School', icon: 'school-outline', from: 'Home', to: 'School' },
  work: { label: 'Work', icon: 'briefcase-outline', from: 'Home', to: 'Workplace' },
  hospital: { label: 'Hospital', icon: 'medkit-outline', from: 'Home', to: 'Hospital' },
  other: { label: 'Other', icon: 'location-outline', from: 'From', to: 'To' },
};

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [1, 3, 6];

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

export default function PlanSignup({ onDone, onCancel, showPitch = true }) {
  const [purpose, setPurpose] = useState('school');
  const [from, setFrom] = useState(null);
  const [to, setTo] = useState(null);
  const [goTime, setGoTime] = useState('07:00');
  const [roundTrip, setRoundTrip] = useState(true);
  const [backTime, setBackTime] = useState('16:00');
  const [days, setDays] = useState([0, 1, 2, 3, 4, 5]);
  const [riderName, setRiderName] = useState('');
  const [riderPhone, setRiderPhone] = useState('');
  const [childAge, setChildAge] = useState('');
  const [startOffset, setStartOffset] = useState(1); // days from today
  const [months, setMonths] = useState(1);
  const [saved, setSaved] = useState([]);
  const [quote, setQuote] = useState(null);
  const [quoteError, setQuoteError] = useState('');
  const [quoting, setQuoting] = useState(false);
  const [busy, setBusy] = useState(false);

  const p = PURPOSES[purpose];

  useEffect(() => {
    userApi.getSavedAddresses().then((res) => setSaved(res.data || [])).catch(() => {});
  }, []);

  // Live price whenever the route, days or return trip change.
  useEffect(() => {
    if (!from || !to || !days.length) { setQuote(null); setQuoteError(''); return; }
    let stale = false;
    setQuoting(true);
    const t = setTimeout(async () => {
      try {
        const res = await userApi.quoteSubscription({ pickup: from, dropoff: to, days, roundTrip });
        if (!stale) { setQuote(res.data); setQuoteError(''); }
      } catch (err) {
        if (!stale) { setQuote(null); setQuoteError(err.message || 'Could not get a price.'); }
      } finally {
        if (!stale) setQuoting(false);
      }
    }, 300);
    return () => { stale = true; clearTimeout(t); };
  }, [from, to, days, roundTrip]);

  const toggleDay = (d) => {
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));
  };

  const startDate = addDays(startOffset);
  const startLabel = startOffset === 0 ? 'Today' : startOffset === 1 ? 'Tomorrow'
    : startDate.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' });

  const submit = async () => {
    if (!from || !to) return Alert.alert('Places', `Pick the ${p.from.toLowerCase()} and ${p.to.toLowerCase()} places.`);
    if (!days.length) return Alert.alert('Days', 'Pick at least one day.');
    if (roundTrip && toMin(backTime) <= toMin(goTime)) return Alert.alert('Return time', 'Return time must be after the going time.');
    if (purpose === 'school' && !riderName.trim()) return Alert.alert('Student name', "Add the student's name.");

    const body = {
      purpose,
      pickup: from,
      dropoff: to,
      pickupTime: goTime,
      days,
      startDate: ymd(startDate),
      months,
    };
    if (roundTrip) body.dropoffTime = backTime;
    if (riderName.trim()) body.riderName = riderName.trim();
    if (riderPhone.trim()) body.riderPhone = riderPhone.trim();
    if (purpose === 'school' && childAge.trim()) body.childAge = Number(childAge) || undefined;

    setBusy(true);
    try {
      await userApi.createSubscription(body);
      Alert.alert('Plan created', "We'll assign your Tempu driver soon and let you know.");
      onDone?.();
    } catch (err) {
      Alert.alert('Could not sign up', err.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <View style={styles.topRow}>
        <Text style={styles.title}>Monthly Tempu plan</Text>
        <Pressable onPress={onCancel} hitSlop={8}>
          <Text style={styles.cancel}>Cancel</Text>
        </Pressable>
      </View>

      {showPitch ? <PlanPitch style={{ marginTop: spacing.sm }} /> : null}

      <Text style={styles.section}>What is it for?</Text>
      <View style={styles.purposeRow}>
        {Object.entries(PURPOSES).map(([id, item]) => {
          const active = purpose === id;
          return (
            <Pressable key={id} style={[styles.purpose, active && styles.purposeActive]} onPress={() => setPurpose(id)}>
              <Ionicons name={item.icon} size={22} color={active ? colors.primary : colors.text} />
              <Text style={[styles.purposeText, active && styles.purposeTextActive]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.section}>Route</Text>
      <PlacePicker label={p.from} value={from} onChange={setFrom} allowCurrent savedAddresses={saved} placeholder={`Search ${p.from.toLowerCase()} address`} />
      <PlacePicker label={p.to} value={to} onChange={setTo} savedAddresses={saved} placeholder={`Search ${p.to.toLowerCase()} address`} />

      <Text style={styles.section}>Times</Text>
      <TimePicker label={`Going time (${p.from} to ${p.to})`} value={goTime} onChange={setGoTime} />
      <View style={styles.switchRow}>
        <Text style={styles.switchLabel}>Return trip</Text>
        <Switch value={roundTrip} onValueChange={setRoundTrip} trackColor={{ true: colors.primary }} />
      </View>
      {roundTrip && (
        <TimePicker label={`Return time (${p.to} to ${p.from})`} value={backTime} onChange={setBackTime} />
      )}

      <Text style={styles.section}>Days</Text>
      {/* Seven equal boxes in one row, so Sat never wraps on its own. */}
      <View style={styles.dayRow}>
        {WEEKDAYS.map((d, i) => {
          const on = days.includes(i);
          return (
            <Pressable key={d} onPress={() => toggleDay(i)} style={[styles.day, on && styles.dayOn]} hitSlop={2}>
              <Text style={[styles.dayText, on && styles.dayTextOn]}>{d.slice(0, 2)}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.section}>Rider</Text>
      <FormField
        label={purpose === 'school' ? 'Student name' : purpose === 'hospital' ? 'Patient name (optional)' : 'Rider name (optional)'}
        value={riderName}
        onChangeText={setRiderName}
        placeholder="Full name"
        autoCapitalize="words"
      />
      <FormField label="Phone (optional)" value={riderPhone} onChangeText={setRiderPhone} placeholder="98XXXXXXXX" keyboardType="phone-pad" />
      {purpose === 'school' && (
        <FormField label="Age (optional)" value={childAge} onChangeText={(t) => setChildAge(t.replace(/[^0-9]/g, '').slice(0, 2))} placeholder="e.g. 9" keyboardType="number-pad" />
      )}

      <Text style={styles.section}>Start</Text>
      <View style={styles.chips}>
        <Chip label="Today" active={startOffset === 0} onPress={() => setStartOffset(0)} />
        <Chip label="Tomorrow" active={startOffset === 1} onPress={() => setStartOffset(1)} />
        <Chip label="Later" active={startOffset > 1} onPress={() => setStartOffset((o) => Math.max(o, 2))} />
      </View>
      {startOffset > 1 && (
        <View style={styles.dateRow}>
          <Pressable style={styles.stepBtn} onPress={() => setStartOffset((o) => Math.max(2, o - 1))}>
            <Ionicons name="chevron-back" size={18} color={colors.text} />
          </Pressable>
          <Text style={styles.dateText}>{startLabel}</Text>
          <Pressable style={styles.stepBtn} onPress={() => setStartOffset((o) => Math.min(60, o + 1))}>
            <Ionicons name="chevron-forward" size={18} color={colors.text} />
          </Pressable>
        </View>
      )}

      <Text style={styles.section}>Months</Text>
      <View style={styles.chips}>
        {MONTHS.map((m) => (
          <Chip key={m} label={`${m} month${m > 1 ? 's' : ''}`} active={months === m} onPress={() => setMonths(m)} />
        ))}
      </View>

      <View style={styles.priceCard}>
        {quoting ? (
          <ActivityIndicator color={colors.primary} />
        ) : quote ? (
          <>
            <Text style={styles.price}>Rs {quote.monthlyPrice?.toLocaleString()}<Text style={styles.per}> / month</Text></Text>
            {quote.ridesPerMonth > 0 && (
              <Text style={styles.perRide}>≈ Rs {Math.round(quote.monthlyPrice / quote.ridesPerMonth).toLocaleString()} per ride</Text>
            )}
            {quote.fullPrice > quote.monthlyPrice && (
              <View style={styles.save}>
                <Ionicons name="pricetag-outline" size={14} color={colors.success} />
                <Text style={styles.saveText}>
                  You save Rs {(quote.fullPrice - quote.monthlyPrice).toLocaleString()} a month vs paying ride by ride (Rs {quote.fullPrice.toLocaleString()})
                </Text>
              </View>
            )}
            <Text style={styles.priceSub}>
              {[`${quote.ridesPerMonth} rides`, `${quote.daysPerMonth} days`, quote.distanceKm != null ? `${quote.distanceKm} km` : null].filter(Boolean).join(' · ')}
            </Text>
          </>
        ) : quoteError ? (
          <Text style={styles.error}>{quoteError}</Text>
        ) : (
          <Text style={styles.priceSub}>Pick both places to see the monthly price.</Text>
        )}
      </View>

      <Button label={busy ? 'Signing up...' : 'Sign up'} onPress={submit} disabled={busy} style={{ marginTop: spacing.lg }} />
    </View>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { ...type.h1, color: colors.text },
  cancel: { ...type.bodyBold, color: colors.textMuted },
  section: { ...type.eyebrow, color: colors.textMuted, marginTop: spacing.xxl, marginBottom: spacing.md },
  purposeRow: { flexDirection: 'row', gap: spacing.sm },
  purpose: {
    flex: 1, alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.lg,
    borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  purposeActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  purposeText: { ...type.small, color: colors.text },
  purposeTextActive: { color: colors.primaryDark },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
  switchLabel: { ...type.bodyBold, color: colors.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  dayRow: { flexDirection: 'row', gap: 6 },
  day: { flex: 1, height: 42, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  dayOn: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  dayText: { ...type.caption, color: colors.text },
  dayTextOn: { color: colors.primaryDark },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.md },
  stepBtn: { width: 36, height: 36, borderRadius: radius.pill, backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  dateText: { ...type.bodyBold, color: colors.text },
  priceCard: {
    marginTop: spacing.xl, padding: spacing.xl, borderRadius: radius.xl,
    backgroundColor: colors.primarySoft, alignItems: 'center', gap: spacing.xs,
  },
  price: { color: colors.primary, fontSize: 30, fontFamily: type.display.fontFamily, letterSpacing: -0.5 },
  per: { ...type.caption, color: colors.textMuted },
  priceSub: { ...type.small, color: colors.textMuted, textAlign: 'center' },
  perRide: { ...type.bodyBold, color: colors.text },
  save: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginVertical: spacing.xs,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md, backgroundColor: colors.successSoft,
  },
  saveText: { ...type.caption, color: colors.success, flexShrink: 1 },
  error: { ...type.small, color: colors.danger, textAlign: 'center' },
});
