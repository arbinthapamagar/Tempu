import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Linking, Modal, Pressable, RefreshControl, ScrollView,
  StyleSheet, Switch, Text, TextInput, View,
} from 'react-native';
import { userApi } from '../../api/user.api';
import { Button, Chip, Sheet } from '../../components/ui';
import { colors, radius, shadow, spacing, type } from '../../theme';
import { fonts } from '../../theme/type';
import { openGoogleMaps } from '../../utils/openNavigation';

const MAX_ROUTES = 5;
const MAX_SLOTS = 6;
const RADII = [1, 2, 3, 5];
const REASONS = [
  { id: 'sick', label: 'Sick' },
  { id: 'personal', label: 'Personal' },
  { id: 'vehicle_issue', label: 'Vehicle problem' },
  { id: 'other', label: 'Other' },
];
const REASON_TEXT = { sick: 'sick', personal: 'personal', vehicle_issue: 'vehicle problem', other: 'other' };
const PURPOSE_ICON = { school: 'school', work: 'briefcase', hospital: 'medkit', other: 'person' };

// "YYYY-MM-DD" in Nepal time, offset by whole days.
function nepalDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kathmandu', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(d);
  } catch {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
}

const toMin = (hhmm) => {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
const toHHMM = (min) => {
  const v = Math.max(0, Math.min(23 * 60 + 45, min));
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
};
const hasCoords = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

const callNumber = (phone) => {
  if (!phone) return;
  Linking.openURL(`tel:${String(phone).replace(/\s+/g, '')}`).catch(() => {});
};

// One run becomes up to two legs: going and coming back.
function runLegs(runs) {
  const legs = [];
  (runs || []).forEach((r, i) => {
    if (r.goTime) legs.push({ key: `${i}-go`, id: 'go', run: r, time: r.goTime, from: r.pickup, to: r.dropoff, leg: 'Going' });
    if (r.returnTime) legs.push({ key: `${i}-back`, id: 'return', run: r, time: r.returnTime, from: r.dropoff, to: r.pickup, leg: 'Return' });
    if (!r.goTime && !r.returnTime) legs.push({ key: `${i}`, run: r, time: '', from: r.pickup, to: r.dropoff, leg: '' });
  });
  return legs.sort((a, b) => toMin(a.time) - toMin(b.time));
}

/* ---------------- Rides (today / tomorrow) ---------------- */

const SKIP_TEXT = { sick: 'is sick', holiday: 'is on holiday', other: 'is not riding' };

// Minutes since midnight, Nepal time.
function nepalMinutes() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  const get = (t) => Number(parts.find((p) => p.type === t)?.value);
  return get('hour') * 60 + get('minute');
}

function RunCard({ leg, today, onChanged }) {
  const { run } = leg;
  const bookerPhone = run.booker?.phone && run.booker.phone !== run.riderPhone ? run.booker.phone : null;
  const who = run.riderName || 'The rider';
  const skipped = (run.skipped || []).includes(leg.id);
  const noShow = (run.riderNoShow || []).includes(leg.id);
  // "Rider didn't come" from the ride time on, today only.
  const canReport = today && !skipped && !noShow && leg.time && nepalMinutes() >= toMin(leg.time);

  const reportNoShow = () => {
    Alert.alert(`${who} didn't come?`, 'Only after waiting about 10 minutes at the pickup. The passenger will be told.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Report',
        style: 'destructive',
        onPress: async () => {
          try {
            await userApi.reportSubscriptionRiderNoShow(run.subscriptionId, leg.id);
            onChanged?.();
          } catch (e) {
            Alert.alert('Could not save', e?.message || 'Please try again.');
          }
        },
      },
    ]);
  };

  if (skipped) {
    return (
      <View style={[styles.card, styles.skippedCard]}>
        <View style={styles.runTop}>
          <Text style={[styles.runTime, styles.struck]}>{leg.time || '--:--'}</Text>
          {leg.leg ? <Text style={styles.legLabel}>{leg.leg}</Text> : null}
        </View>
        <Text style={styles.skippedText}>No ride: {who} {SKIP_TEXT[run.skipReason] || 'is not riding'}</Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.runTop}>
        <Text style={styles.runTime}>{leg.time || '--:--'}</Text>
        {leg.leg ? <Text style={styles.legLabel}>{leg.leg}</Text> : null}
        {run.role === 'cover' && (
          <View style={styles.coverBadge}><Text style={styles.coverBadgeText}>Covering</Text></View>
        )}
      </View>
      <View style={styles.runRider}>
        <View style={styles.purposeIcon}>
          <Ionicons name={PURPOSE_ICON[run.purpose] || 'person'} size={18} color={colors.text} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.riderName}>
            {run.riderName || 'Rider'}{run.childAge ? ` (${run.childAge} yrs)` : ''}
          </Text>
          {run.placeName ? <Text style={styles.muted}>{run.placeName}</Text> : null}
        </View>
      </View>
      <View style={styles.routeBox}>
        <View style={styles.routeLine}>
          <View style={[styles.dot, { backgroundColor: colors.success }]} />
          <Text style={styles.route} numberOfLines={1}>{leg.from?.address || 'Pickup'}</Text>
        </View>
        <View style={styles.routeLine}>
          <View style={[styles.dot, { backgroundColor: colors.text }]} />
          <Text style={styles.route} numberOfLines={1}>{leg.to?.address || 'Drop-off'}</Text>
        </View>
      </View>
      {/* Call · Pickup · Drop-off on one row. */}
      <View style={styles.actions}>
        {run.riderPhone || bookerPhone ? (
          <Button size="sm" variant="secondary" label="Call" style={styles.actionBtn}
            leftIcon={<Ionicons name="call" size={14} color={colors.text} />}
            onPress={() => callWho(run, bookerPhone)} />
        ) : null}
        {hasCoords(leg.from) ? (
          <Button size="sm" label="Pickup" style={styles.actionBtn}
            leftIcon={<Ionicons name="navigate" size={14} color="#fff" />}
            onPress={() => openGoogleMaps({ to: leg.from, vehicle: 'tuktuk' })} />
        ) : null}
        {hasCoords(leg.to) ? (
          <Button size="sm" variant="secondary" label="Drop-off" style={styles.actionBtn}
            leftIcon={<Ionicons name="flag-outline" size={14} color={colors.text} />}
            onPress={() => openGoogleMaps({ to: leg.to, vehicle: 'tuktuk' })} />
        ) : null}
      </View>
      {noShow ? (
        <Text style={styles.noShowDone}>Marked: {who} didn't come</Text>
      ) : canReport ? (
        <Pressable onPress={reportNoShow} hitSlop={6} style={styles.noShowBtn}>
          <Text style={styles.noShowText}>Rider didn't come?</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// One number: call it. Rider and booker both: ask which.
function callWho(run, bookerPhone) {
  if (run.riderPhone && bookerPhone) {
    Alert.alert('Call who?', undefined, [
      { text: run.riderName || 'Rider', onPress: () => callNumber(run.riderPhone) },
      { text: run.booker?.name || 'Booker', onPress: () => callNumber(bookerPhone) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  } else {
    callNumber(run.riderPhone || bookerPhone);
  }
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LEAVE_DAYS = 5;

// Add whole days to a "YYYY-MM-DD" string.
function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// "Mon 21 Dec", with Today / Tomorrow for the next two days.
function dayLabel(ymd) {
  if (ymd === nepalDate(0)) return 'Today';
  if (ymd === nepalDate(1)) return 'Tomorrow';
  const d = new Date(`${ymd}T00:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

function DateChips({ dates, value, onPick }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dateRow}>
      {dates.map((d) => (
        <Chip key={d} label={dayLabel(d)} active={value === d} onPress={() => onPick(d)} />
      ))}
    </ScrollView>
  );
}

// Two ways off: planned leave (5+ days ahead) or an emergency request to support.
function DayOffSheet({ visible, viewDate, leave, emergencyPhone, onClose, onPlanned }) {
  const [mode, setMode] = useState(null); // null | 'plan' | 'emergency' | 'sent'
  const [offDate, setOffDate] = useState(null);
  const [reason, setReason] = useState(null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const minDays = leave?.minDays || LEAVE_DAYS;
  const earliest = leave?.earliestDate || nepalDate(minDays);
  const today = nepalDate(0);
  const planDates = Array.from({ length: 14 }, (_, i) => addDays(earliest, i));
  const emergencyDates = [];
  for (let d = today; d < earliest && emergencyDates.length < 10; d = addDays(d, 1)) emergencyDates.push(d);

  useEffect(() => {
    if (visible) { setMode(null); setOffDate(null); setReason(null); setMessage(''); }
  }, [visible]);

  const choose = (m) => {
    setMode(m);
    setReason(null);
    if (m === 'plan') setOffDate(earliest);
    else setOffDate(viewDate >= today && viewDate < earliest ? viewDate : today);
  };

  const submitPlan = () => {
    if (!offDate || !reason) return;
    const label = REASONS.find((r) => r.id === reason)?.label || reason;
    Alert.alert(`Take ${dayLabel(offDate)} off?`, `Reason: ${label}. Your monthly rides that day go to a backup driver.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Yes, book leave',
        onPress: async () => {
          setSending(true);
          try {
            const res = await userApi.reportSubscriptionDayOff({ date: offDate, reason });
            onPlanned?.(offDate, res.data || null);
          } catch (e) {
            Alert.alert('Could not save', e?.message || 'Please try again.');
          } finally {
            setSending(false);
          }
        },
      },
    ]);
  };

  const sendEmergency = async () => {
    if (!offDate || !reason) return;
    setSending(true);
    try {
      await userApi.sendSubscriptionEmergency({ date: offDate, reason, message: message.trim() });
      setMode('sent');
    } catch (e) {
      Alert.alert('Could not send', e?.message || 'Please try again, or call support.');
    } finally {
      setSending(false);
    }
  };

  const reasonChips = (
    <View style={styles.chips}>
      {REASONS.map((r) => (
        <Chip key={r.id} label={r.label} active={reason === r.id} onPress={() => setReason(r.id)} />
      ))}
    </View>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={styles.sheetWrap}>
        <Sheet tall>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {mode === null ? (
              <>
                <Text style={styles.h2}>Need a day off?</Text>
                <Text style={[styles.muted, { marginTop: spacing.xs }]}>
                  Plan leave at least {minDays} days ahead. For anything sooner, contact monthly emergency support.
                </Text>
                <Pressable style={styles.optionRow} onPress={() => choose('plan')}>
                  <Ionicons name="calendar-outline" size={20} color={colors.text} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.riderName}>Plan leave ({minDays}+ days ahead)</Text>
                    <Text style={styles.muted}>From {dayLabel(earliest)}. A backup takes your rides.</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
                </Pressable>
                <Pressable style={styles.optionRow} onPress={() => choose('emergency')}>
                  <Ionicons name="medkit-outline" size={20} color={colors.danger} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.riderName}>Emergency</Text>
                    <Text style={styles.muted}>Sick today, or sooner than {minDays} days.</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
                </Pressable>
                <Button variant="ghost" label="Close" onPress={onClose} style={{ marginTop: spacing.md }} />
              </>
            ) : mode === 'plan' ? (
              <>
                <Text style={styles.h2}>Plan leave</Text>
                <Text style={[styles.muted, { marginTop: spacing.xs }]}>Pick a day from {dayLabel(earliest)} on.</Text>
                <Text style={[styles.fieldLabel, { marginTop: spacing.lg }]}>Day</Text>
                <DateChips dates={planDates} value={offDate} onPick={setOffDate} />
                <Text style={[styles.fieldLabel, { marginTop: spacing.md }]}>Reason</Text>
                {reasonChips}
                <Button label={sending ? 'Saving...' : 'Book leave'} onPress={submitPlan}
                  disabled={sending || !offDate || !reason} style={{ marginTop: spacing.xl }} />
                <Button variant="ghost" label="Back" onPress={() => setMode(null)} style={{ marginTop: spacing.sm }} />
              </>
            ) : mode === 'emergency' ? (
              <>
                <Text style={styles.h2}>Monthly emergency support</Text>
                <Text style={[styles.muted, { marginTop: spacing.xs }]}>
                  Support marks you off and arranges a cover driver.
                </Text>
                {emergencyPhone ? (
                  <Button label="Call emergency support" onPress={() => callNumber(emergencyPhone)}
                    leftIcon={<Ionicons name="call" size={16} color="#fff" />} style={{ marginTop: spacing.lg }} />
                ) : null}
                <Text style={[styles.section, { marginTop: spacing.xl }]}>Or send a request</Text>
                <Text style={[styles.fieldLabel, { marginTop: spacing.sm }]}>Day</Text>
                <DateChips dates={emergencyDates} value={offDate} onPick={setOffDate} />
                <Text style={[styles.fieldLabel, { marginTop: spacing.md }]}>Reason</Text>
                {reasonChips}
                <Text style={[styles.fieldLabel, { marginTop: spacing.md }]}>Message</Text>
                <TextInput
                  style={[styles.input, styles.messageBox]}
                  placeholder="What happened? (optional)"
                  placeholderTextColor={colors.textFaint}
                  value={message}
                  onChangeText={setMessage}
                  multiline
                  maxLength={500}
                />
                <Button variant="danger" label={sending ? 'Sending...' : 'Send emergency request'} onPress={sendEmergency}
                  disabled={sending || !offDate || !reason} style={{ marginTop: spacing.lg }} />
                <Button variant="ghost" label="Back" onPress={() => setMode(null)} style={{ marginTop: spacing.sm }} />
              </>
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={36} color={colors.success} style={{ alignSelf: 'center' }} />
                <Text style={[styles.h2, { textAlign: 'center', marginTop: spacing.sm }]}>Request sent</Text>
                <Text style={[styles.body, { textAlign: 'center', marginTop: spacing.xs }]}>
                  Support has your request. They'll call you and arrange a cover driver.
                </Text>
                {emergencyPhone ? (
                  <Button variant="secondary" label="Call emergency support" onPress={() => callNumber(emergencyPhone)}
                    leftIcon={<Ionicons name="call" size={16} color={colors.text} />} style={{ marginTop: spacing.lg }} />
                ) : null}
                <Button label="Done" onPress={onClose} style={{ marginTop: spacing.md }} />
              </>
            )}
          </ScrollView>
        </Sheet>
      </View>
    </Modal>
  );
}

function RidesPart() {
  const [day, setDay] = useState(0); // 0 today, 1 tomorrow
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [offOpen, setOffOpen] = useState(false);
  const [result, setResult] = useState(null); // { date, covered, uncovered }
  const date = nepalDate(day);
  const dayWord = day === 0 ? 'today' : 'tomorrow';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await userApi.getDriverSubscriptionRuns(date);
      setData(res.data || null);
    } catch (e) {
      Alert.alert('Could not load rides', e?.message || 'Please try again.');
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => { setResult(null); load(); }, [load]);

  const onPlanned = (offDate, res) => {
    setOffOpen(false);
    setResult({ ...(res || {}), date: offDate });
    load();
  };

  const comeBack = () => {
    Alert.alert('Back to driving?', `Your monthly rides for ${dayWord} come back to you.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Take my rides',
        onPress: async () => {
          setBusy(true);
          try {
            await userApi.cancelSubscriptionDayOff(date);
            setResult(null);
            await load();
          } catch (e) {
            Alert.alert('Could not update', e?.message || 'Please try again.');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const legs = runLegs(data?.runs);
  const standby = data?.standby && data.standby.status !== 'released' ? data.standby : null;

  return (
    <ScrollView
      contentContainerStyle={styles.scroll}
      refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}
    >
      <View style={styles.chips}>
        <Chip label="Today" active={day === 0} onPress={() => setDay(0)} />
        <Chip label="Tomorrow" active={day === 1} onPress={() => setDay(1)} />
      </View>

      {standby ? (
        <View style={[styles.card, styles.standbyCard]}>
          <View style={styles.runTop}>
            <Ionicons name="shield-checkmark-outline" size={18} color={colors.success} />
            <Text style={[styles.h3, { flex: 1 }]}>
              On standby {dayWord}{standby.areaName ? ` · ${standby.areaName} area` : ''}
            </Text>
          </View>
          <Text style={[styles.muted, { marginTop: 4 }]}>
            Stay nearby. If a monthly driver is off, you'll get their ride here.
            {standby.fee ? ` Rs ${standby.fee} for the day.` : ''}
          </Text>
          {standby.status === 'covering' ? (
            <Text style={[styles.muted, { marginTop: 4, color: colors.warn }]}>You're covering a ride {dayWord}.</Text>
          ) : null}
        </View>
      ) : null}

      {data?.off ? (
        <View style={[styles.card, styles.offCard]}>
          <Text style={styles.h3}>
            You're off {dayWord}{data.offReason ? ` (${REASON_TEXT[data.offReason] || data.offReason})` : ''}
          </Text>
          <Text style={[styles.muted, { marginTop: 4 }]}>Backup drivers are covering your monthly rides.</Text>
          <Button label="I'm back - take my rides" onPress={comeBack} disabled={busy} style={{ marginTop: spacing.md }} />
        </View>
      ) : null}

      {result ? (
        <View style={styles.card}>
          <Text style={styles.h3}>Leave booked: {dayLabel(result.date)}</Text>
          <Text style={[styles.muted, { marginTop: 2 }]}>Who takes your rides</Text>
          {(result.covered || []).map((c) => (
            <Text key={`c-${c.subscriptionId}`} style={styles.resultLine}>
              {c.coverDriverName ? `${c.coverDriverName} covers ${c.riderName}'s ride` : `A backup driver covers ${c.riderName}'s ride`}
            </Text>
          ))}
          {(result.uncovered || []).map((u) => (
            <Text key={`u-${u.subscriptionId}`} style={[styles.resultLine, { color: colors.warn }]}>
              No backup free for {u.riderName} - the office will find someone
            </Text>
          ))}
          {!result.covered?.length && !result.uncovered?.length ? (
            <Text style={styles.resultLine}>You had no monthly rides that day.</Text>
          ) : null}
        </View>
      ) : null}

      {loading && !data ? (
        <ActivityIndicator style={{ marginTop: spacing.xxl }} color={colors.text} />
      ) : !data?.off && legs.length === 0 ? (
        <Text style={[styles.muted, styles.empty]}>No monthly rides {dayWord}.</Text>
      ) : !data?.off ? (
        legs.map((l) => <RunCard key={l.key} leg={l} today={day === 0} onChanged={load} />)
      ) : null}

      {data ? (
        <Pressable onPress={() => setOffOpen(true)} disabled={busy} style={styles.offLink} hitSlop={6}>
          <Ionicons name="calendar-outline" size={15} color={colors.textMuted} />
          <Text style={styles.offLinkText}>Need a day off?</Text>
        </Pressable>
      ) : null}

      {busy ? <ActivityIndicator style={{ marginTop: spacing.md }} color={colors.text} /> : null}
      <DayOffSheet
        visible={offOpen}
        viewDate={date}
        leave={data?.leave}
        emergencyPhone={data?.emergencyPhone || null}
        onClose={() => setOffOpen(false)}
        onPlanned={onPlanned}
      />
    </ScrollView>
  );
}

/* ---------------- Sign up / settings ---------------- */

// Search a place through the backend proxy (same as the rider search).
function PlacePicker({ visible, title, allowCurrent, onClose, onPick }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const timer = useRef(null);

  useEffect(() => { if (visible) { setQ(''); setList([]); } }, [visible]);

  useEffect(() => {
    clearTimeout(timer.current);
    if (q.trim().length < 2) { setList([]); setSearching(false); return; }
    setSearching(true);
    let stale = false;
    timer.current = setTimeout(async () => {
      try {
        const res = await userApi.geoAutocomplete(q.trim());
        if (!stale) setList(res?.data?.predictions || []);
      } catch {
        if (!stale) setList([]);
      } finally {
        if (!stale) setSearching(false);
      }
    }, 400);
    return () => { stale = true; clearTimeout(timer.current); };
  }, [q]);

  const choose = async (p) => {
    let coords = p.coords;
    if (!coords && p.placeId) {
      try { coords = (await userApi.geoPlace(p.placeId))?.data?.coords || null; } catch { coords = null; }
    }
    if (!hasCoords(coords)) {
      Alert.alert('Place not found', 'Try another search.');
      return;
    }
    onPick({ name: p.subtitle ? `${p.title}, ${p.subtitle}` : p.title, lat: coords.lat, lng: coords.lng });
  };

  const useCurrent = async () => {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') throw new Error('Location permission is off.');
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      let name = 'Current location';
      try {
        const [a] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
        const parts = [a?.name, a?.street, a?.district || a?.city].filter(Boolean);
        if (parts.length) name = [...new Set(parts)].join(', ');
      } catch { /* name is optional */ }
      onPick({ name, lat, lng });
    } catch (e) {
      Alert.alert('Could not get location', e?.message || 'Please try again.');
    } finally {
      setLocating(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.pickerRoot}>
        <View style={styles.pickerHeader}>
          <Pressable onPress={onClose} hitSlop={8}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </Pressable>
          <Text style={styles.h2}>{title}</Text>
          <View style={{ width: 24 }} />
        </View>
        <TextInput
          style={styles.input}
          placeholder="Search a place"
          placeholderTextColor={colors.textFaint}
          value={q}
          onChangeText={setQ}
          autoFocus
        />
        {allowCurrent ? (
          <Pressable style={styles.placeRow} onPress={useCurrent} disabled={locating}>
            <Ionicons name="locate" size={18} color={colors.text} />
            <Text style={styles.placeTitle}>{locating ? 'Finding you...' : 'Use my current location'}</Text>
          </Pressable>
        ) : null}
        {searching ? <ActivityIndicator style={{ marginTop: spacing.md }} color={colors.text} /> : null}
        <ScrollView keyboardShouldPersistTaps="handled">
          {list.map((p) => (
            <Pressable key={p.id || p.placeId || p.title} style={styles.placeRow} onPress={() => choose(p)}>
              <Ionicons name="location-outline" size={18} color={colors.textMuted} />
              <View style={{ flex: 1 }}>
                <Text style={styles.placeTitle}>{p.title}</Text>
                {p.subtitle ? <Text style={styles.muted} numberOfLines={1}>{p.subtitle}</Text> : null}
              </View>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

function Stepper({ value, onMinus, onPlus, mono }) {
  return (
    <View style={styles.stepper}>
      <Pressable style={styles.stepBtn} onPress={onMinus} hitSlop={6}>
        <Ionicons name="remove" size={18} color={colors.text} />
      </Pressable>
      <Text style={[styles.stepValue, mono && { fontFamily: fonts.mono }]}>{value}</Text>
      <Pressable style={styles.stepBtn} onPress={onPlus} hitSlop={6}>
        <Ionicons name="add" size={18} color={colors.text} />
      </Pressable>
    </View>
  );
}

function PlaceField({ label, place, placeholder, onPress, onClear }) {
  return (
    <View style={{ marginTop: spacing.sm }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Pressable style={styles.placeField} onPress={onPress}>
        <Text style={[styles.placeFieldText, !place && { color: colors.textFaint }]} numberOfLines={1}>
          {place?.name || placeholder}
        </Text>
        {place && onClear ? (
          <Pressable onPress={onClear} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={colors.textFaint} />
          </Pressable>
        ) : (
          <Ionicons name="search" size={16} color={colors.textFaint} />
        )}
      </Pressable>
    </View>
  );
}

function SettingsPart({ settings, onSaved }) {
  const [enabled, setEnabled] = useState(!!settings.enabled);
  const [routes, setRoutes] = useState(settings.routes || []);
  const [slots, setSlots] = useState(settings.slots || []);
  const [maxRiders, setMaxRiders] = useState(settings.maxRiders || 3);
  const [picker, setPicker] = useState(null); // { index, field }
  const [saving, setSaving] = useState(false);
  const v = settings.vehicle || {};

  const updateRoute = (i, patch) => setRoutes((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const updateSlot = (i, patch) => setSlots((ss) => ss.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  const save = async () => {
    if (enabled && routes.length === 0) {
      Alert.alert('Add a route', 'Add at least one preferred route to turn on monthly rides.');
      return;
    }
    if (routes.some((r) => !hasCoords(r.from))) {
      Alert.alert('Pick a start place', 'Every route needs a From place.');
      return;
    }
    if (slots.some((s) => toMin(s.end) <= toMin(s.start))) {
      Alert.alert('Check your times', 'Each free time must end after it starts.');
      return;
    }
    setSaving(true);
    try {
      const body = {
        enabled,
        routes: routes.map((r) => ({
          ...(r.label?.trim() ? { label: r.label.trim() } : {}),
          from: { name: r.from.name, lat: r.from.lat, lng: r.from.lng },
          ...(hasCoords(r.to) ? { to: { name: r.to.name, lat: r.to.lat, lng: r.to.lng } } : {}),
          radiusKm: r.radiusKm || 2,
        })),
        slots,
        maxRiders,
      };
      const res = await userApi.saveDriverSubscriptionSettings(body);
      const d = res.data || {};
      setEnabled(!!d.enabled);
      setRoutes(d.routes || []);
      setSlots(d.slots || []);
      setMaxRiders(d.maxRiders || maxRiders);
      onSaved?.(d);
      Alert.alert('Saved', d.enabled ? 'You will get monthly rides that fit your routes and times.' : 'Monthly rides are off.');
    } catch (e) {
      Alert.alert('Could not save', e?.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const pickerRoute = picker ? routes[picker.index] : null;

  return (
    <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
      <View style={[styles.card, styles.rowBetween]}>
        <View style={{ flex: 1, paddingRight: spacing.md }}>
          <Text style={styles.h3}>I want monthly rides</Text>
          <Text style={styles.muted}>Regular school, work and hospital trips on your routes.</Text>
        </View>
        <Switch value={enabled} onValueChange={setEnabled} />
      </View>

      <View style={styles.card}>
        <Text style={styles.fieldLabel}>Vehicle</Text>
        <Text style={styles.body}>
          Uses your Tempu: {[v.plate, v.model, v.color].filter(Boolean).join(', ') || 'from your profile'}
        </Text>
        {settings.approved === false ? (
          <Text style={[styles.muted, { color: colors.warn, marginTop: 4 }]}>Waiting for approval from the office.</Text>
        ) : null}
      </View>

      <Text style={styles.section}>Preferred routes</Text>
      {routes.map((r, i) => (
        <View key={i} style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.h3}>Route {i + 1}</Text>
            <Pressable onPress={() => setRoutes((rs) => rs.filter((_, j) => j !== i))} hitSlop={8}>
              <Ionicons name="trash-outline" size={18} color={colors.danger} />
            </Pressable>
          </View>
          <TextInput
            style={[styles.input, { marginTop: spacing.sm }]}
            placeholder="Label (optional), e.g. Morning school run"
            placeholderTextColor={colors.textFaint}
            value={r.label || ''}
            onChangeText={(t) => updateRoute(i, { label: t })}
            maxLength={60}
          />
          <PlaceField label="From" place={r.from} placeholder="Choose start place"
            onPress={() => setPicker({ index: i, field: 'from' })} />
          <PlaceField label="To (optional)" place={r.to} placeholder="Any destination"
            onPress={() => setPicker({ index: i, field: 'to' })}
            onClear={() => updateRoute(i, { to: null })} />
          <Text style={[styles.fieldLabel, { marginTop: spacing.md }]}>Pick up within</Text>
          <View style={styles.chips}>
            {RADII.map((km) => (
              <Chip key={km} label={`${km} km`} active={Number(r.radiusKm) === km} onPress={() => updateRoute(i, { radiusKm: km })} />
            ))}
            {r.radiusKm && !RADII.includes(Number(r.radiusKm)) ? <Chip label={`${r.radiusKm} km`} active /> : null}
          </View>
        </View>
      ))}
      {routes.length < MAX_ROUTES ? (
        <Button variant="secondary" label="Add route" leftIcon={<Ionicons name="add" size={16} color={colors.text} />}
          onPress={() => setRoutes((rs) => [...rs, { label: '', from: null, to: null, radiusKm: 2 }])} />
      ) : null}

      <Text style={styles.section}>Free times</Text>
      {slots.map((s, i) => (
        <View key={i} style={[styles.card, styles.slotRow]}>
          <Stepper mono value={s.start}
            onMinus={() => updateSlot(i, { start: toHHMM(toMin(s.start) - 15) })}
            onPlus={() => updateSlot(i, { start: toHHMM(toMin(s.start) + 15) })} />
          <Text style={styles.muted}>to</Text>
          <Stepper mono value={s.end}
            onMinus={() => updateSlot(i, { end: toHHMM(toMin(s.end) - 15) })}
            onPlus={() => updateSlot(i, { end: toHHMM(toMin(s.end) + 15) })} />
          <Pressable onPress={() => setSlots((ss) => ss.filter((_, j) => j !== i))} hitSlop={8}>
            <Ionicons name="trash-outline" size={18} color={colors.danger} />
          </Pressable>
        </View>
      ))}
      {slots.length < MAX_SLOTS ? (
        <Button variant="secondary" label="Add free time" leftIcon={<Ionicons name="add" size={16} color={colors.text} />}
          onPress={() => setSlots((ss) => [...ss, { start: '07:00', end: '09:00' }])} />
      ) : null}

      <Text style={styles.section}>How many plans</Text>
      <View style={[styles.card, styles.rowBetween]}>
        <Text style={styles.body}>Most monthly plans you drive</Text>
        <Stepper value={String(maxRiders)}
          onMinus={() => setMaxRiders((n) => Math.max(1, n - 1))}
          onPlus={() => setMaxRiders((n) => Math.min(10, n + 1))} />
      </View>

      <Button label={saving ? 'Saving...' : 'Save'} onPress={save} disabled={saving} style={{ marginTop: spacing.xl }} />

      <PlacePicker
        visible={!!picker}
        title={picker?.field === 'to' ? 'Route end' : 'Route start'}
        allowCurrent={picker?.field === 'from'}
        onClose={() => setPicker(null)}
        onPick={(place) => {
          if (picker && pickerRoute) updateRoute(picker.index, { [picker.field]: place });
          setPicker(null);
        }}
      />
    </ScrollView>
  );
}

/* ---------------- Screen ---------------- */

export default function MonthlyRides() {
  const [part, setPart] = useState('rides');
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState(null);

  const loadSettings = useCallback(() => {
    setError(null);
    userApi.getDriverSubscriptionSettings()
      .then((r) => setSettings(r.data || {}))
      .catch((e) => setError(e?.message || 'Could not load monthly rides.'));
  }, []);

  useEffect(() => { loadSettings(); }, [loadSettings]);

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>{error}</Text>
        <Button variant="secondary" label="Try again" onPress={loadSettings} style={{ marginTop: spacing.md }} />
      </View>
    );
  }
  if (!settings) {
    return <View style={styles.center}><ActivityIndicator color={colors.text} /></View>;
  }
  if (settings.eligible === false) {
    return (
      <View style={styles.center}>
        <Ionicons name="calendar-outline" size={36} color={colors.textFaint} />
        <Text style={[styles.h3, { marginTop: spacing.md, textAlign: 'center' }]}>Monthly plans are for Tempu drivers only</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.segment}>
        {[{ id: 'rides', label: 'Rides' }, { id: 'settings', label: 'Sign up' }].map((s) => (
          <Pressable key={s.id} style={[styles.segBtn, part === s.id && styles.segBtnActive]} onPress={() => setPart(s.id)}>
            <Text style={[styles.segText, part === s.id && styles.segTextActive]}>{s.label}</Text>
          </Pressable>
        ))}
      </View>
      {part === 'rides'
        ? <RidesPart />
        : <SettingsPart settings={settings} onSaved={(d) => setSettings((s) => ({ ...s, ...d }))} />}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxxl * 2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  card: {
    backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg,
    marginTop: spacing.md, borderWidth: 1, borderColor: colors.border, ...shadow.card,
  },
  offCard: { backgroundColor: colors.warnSoft, borderColor: colors.warnSoft },
  standbyCard: { borderColor: colors.success },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  h2: { ...type.h2, color: colors.text },
  h3: { ...type.h3, color: colors.text },
  body: { ...type.body, color: colors.text },
  muted: { ...type.small, color: colors.textMuted },
  empty: { textAlign: 'center', marginTop: spacing.xxl },
  section: { ...type.eyebrow, color: colors.textMuted, marginTop: spacing.xl },
  fieldLabel: { ...type.caption, color: colors.textMuted, marginBottom: 4 },

  segment: {
    flexDirection: 'row', margin: spacing.lg, marginBottom: 0, padding: 4,
    backgroundColor: colors.surfaceMuted, borderRadius: radius.md,
  },
  segBtn: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: radius.sm },
  segBtnActive: { backgroundColor: colors.surface, ...shadow.card },
  segText: { ...type.bodyBold, color: colors.textMuted },
  segTextActive: { color: colors.text },

  runTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  runTime: { ...type.h2, color: colors.text },
  skippedCard: { opacity: 0.7, backgroundColor: colors.surfaceMuted },
  struck: { textDecorationLine: 'line-through', color: colors.textMuted },
  skippedText: { ...type.small, color: colors.textMuted, marginTop: spacing.xs },
  noShowBtn: { alignSelf: 'center', marginTop: spacing.md, paddingVertical: spacing.xs },
  noShowText: { ...type.small, color: colors.textMuted, textDecorationLine: 'underline' },
  noShowDone: { ...type.small, color: colors.warn || colors.textMuted, marginTop: spacing.md, textAlign: 'center' },
  routeBox: { gap: 6, marginTop: spacing.sm },
  routeLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  offLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: spacing.lg, paddingVertical: spacing.md },
  offLinkText: { ...type.small, color: colors.textMuted, textDecorationLine: 'underline' },
  legLabel: { ...type.caption, color: colors.textMuted },
  coverBadge: {
    marginLeft: 'auto', paddingHorizontal: 8, paddingVertical: 3,
    borderRadius: radius.pill, backgroundColor: colors.warnSoft,
  },
  coverBadgeText: { ...type.caption, color: colors.warn },
  runRider: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginVertical: spacing.sm },
  purposeIcon: {
    width: 34, height: 34, borderRadius: 17, backgroundColor: colors.primarySoft,
    alignItems: 'center', justifyContent: 'center',
  },
  riderName: { ...type.bodyBold, color: colors.text },
  route: { ...type.small, color: colors.text, flex: 1 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  actionBtn: { flex: 1, paddingHorizontal: spacing.sm },
  resultLine: { ...type.body, color: colors.text, marginTop: 6 },

  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheetWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  dateRow: { flexDirection: 'row', gap: spacing.sm, paddingRight: spacing.md },
  optionRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.md,
    padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
  },
  messageBox: { minHeight: 72, textAlignVertical: 'top' },

  input: {
    backgroundColor: colors.surfaceMuted, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
    paddingHorizontal: spacing.md, paddingVertical: 10, ...type.body, color: colors.text,
  },
  placeField: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.surfaceMuted, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
    paddingHorizontal: spacing.md, paddingVertical: 12,
  },
  placeFieldText: { flex: 1, ...type.body, color: colors.text },
  pickerRoot: { flex: 1, backgroundColor: colors.background, padding: spacing.lg, paddingTop: spacing.xxxl },
  pickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
  placeRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.divider,
  },
  placeTitle: { ...type.bodyBold, color: colors.text },

  slotRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    width: 30, height: 30, borderRadius: 15, backgroundColor: colors.surfaceMuted,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border,
  },
  stepValue: { ...type.bodyBold, color: colors.text, minWidth: 44, textAlign: 'center' },
});
