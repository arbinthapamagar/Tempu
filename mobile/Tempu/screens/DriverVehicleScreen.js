import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { userApi } from '../api/user.api';
import { Button } from '../components/ui';
import { colors } from '../theme/colors';
import { describeDateInput, formatDateInput, parseDateInput } from '../utils/dateInput';
import { fonts, type } from '../theme/type';
import { DOCS, MAX_BYTES, STEPS } from './driver-signup/guides';
import DocSlot from './driver-signup/DocSlot';
import PhotoCapture from './driver-signup/PhotoCapture';

const VEHICLE_TYPES = [
  { id: 'tuktuk', label: 'Tempu', img: require('../assets/ev-tuktuk.png') },
  { id: 'scooter', label: 'Scooter', img: require('../assets/ev-scooter.png') },
  { id: 'tuktuk_delivery', label: 'Delivery', img: require('../assets/ev-delivery.png') },
];

// "ba  2 pa 1234" -> "BA 2 PA 1234"
const formatPlate = (t) => String(t || '').toUpperCase().replace(/\s+/g, ' ').replace(/^\s/, '');

const docFromServer = (d) => (d?.doc?.fileUrl ? {
  uri: d.doc.fileUrl,
  mimeType: d.doc.mimeType,
  status: d.doc.status,
  reason: d.doc.rejectionReason,
} : null);

// Driver sign-up, one step per review section. Documents need a driver
// profile, so a new driver's selfie and licence photos are held until the
// licence step registers them, then uploaded. With initialSection it opens
// that one step only, to fix what the admin rejected.
export default function DriverVehicleScreen({ onSuccess, onBack, initialSection, onDone }) {
  const fixIndex = STEPS.findIndex((s) => s.key === initialSection);
  const fixMode = fixIndex >= 0;
  const [step, setStep] = useState(fixMode ? fixIndex : 0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [hasProfile, setHasProfile] = useState(false);
  const [section, setSection] = useState(null);

  const [vehicleType, setVehicleType] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [vehicleModel, setVehicleModel] = useState('');
  const [vehicleColor, setVehicleColor] = useState('');
  const [vehicleYear, setVehicleYear] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [licenseExpiry, setLicenseExpiry] = useState('');

  const [files, setFiles] = useState({}); // { type: { uri, mimeType, name, size, status?, reason?, held? } }
  const [uploading, setUploading] = useState({});
  const [docErrors, setDocErrors] = useState({});
  const [capture, setCapture] = useState(null); // doc type being shot
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const current = STEPS[step];

  const applyVerification = (data) => {
    const sections = data?.sections || [];
    const by = Object.fromEntries(sections.map((s) => [s.key, s]));
    const v = by.vehicle?.fields || {};
    const l = by.licence?.fields || {};
    if (v.vehicleType) setVehicleType(v.vehicleType);
    if (v.vehiclePlate) setVehiclePlate(v.vehiclePlate);
    if (v.vehicleModel) setVehicleModel(v.vehicleModel);
    if (v.vehicleColor) setVehicleColor(v.vehicleColor);
    if (v.vehicleYear) setVehicleYear(String(v.vehicleYear));
    if (l.licenseNumber) setLicenseNumber(l.licenseNumber);
    if (l.licenseExpiry) setLicenseExpiry(String(l.licenseExpiry).slice(0, 10));
    const next = {};
    sections.forEach((s) => (s.docs || []).forEach((d) => {
      const f = docFromServer(d);
      if (f) next[d.type] = f;
    }));
    setFiles(next);
    if (fixMode) setSection(by[initialSection] || null);
  };

  const load = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await userApi.getDriverVerification();
      applyVerification(res.data);
      setHasProfile(true);
    } catch (e) {
      // No driver profile yet (404) is the normal case for a new driver.
      setHasProfile(false);
      if (fixMode) setLoadError(e?.message || 'Could not load your application.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const licenseExpired = (() => {
    const expiry = parseDateInput(licenseExpiry);
    if (!expiry) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return expiry < today;
  })();

  // Uploads one file; on failure the previous file stays.
  const uploadOne = async (type, file, prev) => {
    const clean = { uri: file.uri, name: file.name, mimeType: file.mimeType, size: file.size };
    setFiles((f) => ({ ...f, [type]: clean }));
    setUploading((u) => ({ ...u, [type]: true }));
    setDocErrors((e) => ({ ...e, [type]: '' }));
    try {
      await userApi.uploadDriverDocument(type, clean);
      setFiles((f) => ({ ...f, [type]: { ...clean, status: fixMode ? 'pending' : undefined } }));
      return true;
    } catch (e) {
      setFiles((f) => ({ ...f, [type]: prev || undefined }));
      setDocErrors((er) => ({ ...er, [type]: e?.message || 'Upload failed. Try again.' }));
      return false;
    } finally {
      setUploading((u) => ({ ...u, [type]: false }));
    }
  };

  const onPicked = (type, file) => {
    setCapture(null);
    setError('');
    if (file.size && file.size > MAX_BYTES) {
      setDocErrors((e) => ({ ...e, [type]: 'File is too large (max 10 MB).' }));
      return;
    }
    if (hasProfile) {
      uploadOne(type, file, files[type]);
    } else {
      setDocErrors((e) => ({ ...e, [type]: '' }));
      setFiles((f) => ({ ...f, [type]: { ...file, held: true } }));
    }
  };

  const validate = (key) => {
    if (key === 'vehicle') {
      if (!vehicleType) return 'Choose your vehicle type.';
      if (!vehicleModel.trim()) return 'Enter the vehicle model.';
      if (vehiclePlate.trim().length < 4) return 'Enter the number plate, e.g. BA 2 PA 1234.';
      const y = vehicleYear.trim();
      if (y && (!/^\d{4}$/.test(y) || Number(y) < 1980 || Number(y) > new Date().getFullYear() + 1)) {
        return 'Enter a real year, e.g. 2021.';
      }
    }
    if (key === 'licence') {
      if (!licenseNumber.trim()) return 'Enter your licence number.';
      if (!licenseExpiry.trim()) return 'Enter the licence expiry date (YYYY-MM-DD).';
      if (!parseDateInput(licenseExpiry)) return 'Enter a real date as YYYY-MM-DD (e.g. 2027-06-30).';
    }
    const docs = STEPS.find((s) => s.key === key)?.docs || [];
    if (docs.some((t) => uploading[t])) return 'Wait for the upload to finish.';
    const missing = docs.filter((t) => DOCS[t].required && !files[t]);
    if (missing.length) return `Add: ${missing.map((t) => DOCS[t].label).join(', ')}.`;
    const rejected = docs.filter((t) => files[t]?.status === 'rejected');
    if (rejected.length) return `Take a new photo: ${rejected.map((t) => DOCS[t].label).join(', ')}.`;
    return '';
  };

  const vehicleBody = () => ({
    vehicleType,
    vehiclePlate: vehiclePlate.trim(),
    vehicleModel: vehicleModel.trim(),
    vehicleColor: vehicleColor.trim(),
    vehicleYear: vehicleYear.trim(),
  });
  const licenceBody = () => ({ licenseNumber: licenseNumber.trim(), licenseExpiry: licenseExpiry.trim() });

  // Leaving the licence step: create/update the driver profile, then send the held photos.
  const registerAndFlush = async () => {
    const b = vehicleBody();
    await userApi.registerAsDriver({
      ...b,
      vehicleColor: b.vehicleColor || undefined,
      vehicleYear: b.vehicleYear || undefined,
      ...licenceBody(),
    });
    setHasProfile(true);
    const held = Object.keys(files).filter((t) => files[t]?.held);
    const failed = [];
    for (const t of held) {
      const ok = await uploadOne(t, files[t], files[t]);
      if (!ok) failed.push(DOCS[t]?.label || t);
    }
    return failed;
  };

  const next = async () => {
    setError('');
    const err = validate(current.key);
    if (err) { setError(err); return; }
    if (current.key === 'licence') {
      setBusy(true);
      try {
        const failed = await registerAndFlush();
        if (failed.length) {
          setError(`Could not upload: ${failed.join(', ')}. Tap Next to try again.`);
          return;
        }
      } catch (e) {
        setError(e?.message || 'Could not save your details. Please try again.');
        return;
      } finally {
        setBusy(false);
      }
    }
    if (step === STEPS.length - 1) {
      // Every step is checked on the way, but a re-entry may skip some.
      const bad = STEPS.find((s) => validate(s.key));
      if (bad) { setStep(STEPS.indexOf(bad)); setError(validate(bad.key)); return; }
      setBusy(true);
      onSuccess?.();
      return;
    }
    setStep(step + 1);
  };

  const back = () => {
    setError('');
    if (fixMode || step === 0) onBack?.();
    else setStep(step - 1);
  };

  const sendAgain = async () => {
    setError('');
    const err = validate(current.key);
    if (err) { setError(err); return; }
    if (current.key === 'vehicle' || current.key === 'licence') {
      setBusy(true);
      try {
        await userApi.updateDriverVerification(current.key, current.key === 'vehicle' ? vehicleBody() : licenceBody());
      } catch (e) {
        setError(e?.message || 'Could not send. Please try again.');
        setBusy(false);
        return;
      }
      setBusy(false);
    }
    (onDone || onSuccess || onBack)?.();
  };

  const slot = (t) => (
    <DocSlot
      key={t}
      type={t}
      file={files[t]}
      uploading={!!uploading[t]}
      error={docErrors[t]}
      onPress={() => setCapture(t)}
    />
  );

  const reasons = fixMode && section ? [
    section.reason,
    ...(section.docs || []).filter((d) => d.doc?.status === 'rejected' && d.doc.rejectionReason && d.doc.rejectionReason !== section.reason)
      .map((d) => `${d.label}: ${d.doc.rejectionReason}`),
  ].filter(Boolean) : [];

  if (loading) {
    return (
      <View style={[styles.flex, styles.centered]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Pressable onPress={back} hitSlop={10} style={styles.backBtn} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>

        {fixMode ? (
          <Text style={styles.eyebrow}>Fix this section</Text>
        ) : (
          <>
            <Text style={styles.eyebrow}>Step {step + 1} of {STEPS.length}</Text>
            <View style={styles.progress}>
              <View style={[styles.progressFill, { width: `${((step + 1) / STEPS.length) * 100}%` }]} />
            </View>
          </>
        )}
        <Text style={styles.title}>{current.title}</Text>
        <Text style={styles.subtitle}>{current.sub}</Text>

        {loadError ? (
          <View style={styles.reasonBox}>
            <Ionicons name="cloud-offline-outline" size={18} color={colors.danger} />
            <Text style={styles.reasonText}>{loadError}</Text>
            <Pressable onPress={load} hitSlop={8}><Text style={styles.retry}>Retry</Text></Pressable>
          </View>
        ) : null}

        {reasons.length ? (
          <View style={styles.reasonBox}>
            <Ionicons name="alert-circle" size={18} color={colors.danger} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.reasonTitle}>What our team said</Text>
              {reasons.map((r) => <Text key={r} style={styles.reasonText}>{r}</Text>)}
            </View>
          </View>
        ) : null}
        {fixMode && section?.status === 'missing' && section.missing?.length ? (
          <View style={styles.warnBox}>
            <Ionicons name="information-circle-outline" size={16} color={colors.warn} />
            <Text style={styles.warnText}>Still needed: {section.missing.join(', ')}</Text>
          </View>
        ) : null}

        <View style={styles.form}>
          {current.key === 'vehicle' ? (
            <>
              <View style={styles.field}>
                <Text style={styles.label}>Vehicle type</Text>
                <View style={styles.typeGrid}>
                  {VEHICLE_TYPES.map((v) => {
                    const sel = vehicleType === v.id;
                    return (
                      <Pressable key={v.id} onPress={() => setVehicleType(v.id)} style={[styles.typeChip, sel && styles.typeChipSelected]}>
                        {sel && (
                          <View style={styles.typeCheck}>
                            <Ionicons name="checkmark" size={12} color="#fff" />
                          </View>
                        )}
                        <Image source={v.img} style={styles.typeImg} resizeMode="contain" />
                        <Text style={[styles.typeLabel, sel && styles.typeLabelSelected]}>{v.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>Model</Text>
                <TextInput value={vehicleModel} onChangeText={setVehicleModel} placeholder="e.g. Yatri P1"
                  placeholderTextColor={colors.textFaint} style={styles.input} editable={!busy} />
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>Number plate</Text>
                <TextInput value={vehiclePlate} onChangeText={(t) => setVehiclePlate(formatPlate(t))} placeholder="e.g. BA 2 PA 1234"
                  placeholderTextColor={colors.textFaint} style={[styles.input, styles.plateInput]} autoCapitalize="characters"
                  autoCorrect={false} maxLength={20} editable={!busy} />
              </View>
              <View style={styles.row}>
                <View style={[styles.field, { flex: 1 }]}>
                  <Text style={styles.label}>Colour <Text style={styles.optional}>(optional)</Text></Text>
                  <TextInput value={vehicleColor} onChangeText={setVehicleColor} placeholder="e.g. White"
                    placeholderTextColor={colors.textFaint} style={styles.input} editable={!busy} />
                </View>
                <View style={[styles.field, { flex: 1 }]}>
                  <Text style={styles.label}>Year <Text style={styles.optional}>(optional)</Text></Text>
                  <TextInput value={vehicleYear} onChangeText={(t) => setVehicleYear(t.replace(/\D/g, ''))} placeholder="e.g. 2021"
                    placeholderTextColor={colors.textFaint} keyboardType="number-pad" style={styles.input} maxLength={4} editable={!busy} />
                </View>
              </View>
            </>
          ) : null}

          {current.key === 'licence' ? (
            <>
              <View style={styles.field}>
                <Text style={styles.label}>Licence number</Text>
                <TextInput value={licenseNumber} onChangeText={setLicenseNumber} placeholder="e.g. 01-01-0123456"
                  placeholderTextColor={colors.textFaint} style={styles.input} autoCapitalize="characters" editable={!busy} />
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>Expiry date</Text>
                <TextInput value={licenseExpiry} onChangeText={(t) => { setLicenseExpiry(formatDateInput(t)); setError(''); }}
                  placeholder="YYYY-MM-DD (e.g. 2027-06-30)" placeholderTextColor={colors.textFaint} style={styles.input}
                  keyboardType="number-pad" inputMode="numeric" maxLength={10} editable={!busy} />
                {describeDateInput(licenseExpiry) ? (
                  <Text style={styles.dateHint}>{licenseExpired ? 'Expired' : 'Expires'} {describeDateInput(licenseExpiry)}</Text>
                ) : null}
                {licenseExpired && (
                  <View style={styles.warnBox}>
                    <Ionicons name="warning-outline" size={16} color={colors.warn} />
                    <Text style={styles.warnText}>
                      This date is in the past. You can continue, but our team may ask you to renew your licence before approval.
                    </Text>
                  </View>
                )}
              </View>
              <Text style={[styles.eyebrow, { marginTop: 4 }]}>Licence photos</Text>
            </>
          ) : null}

          {current.docs.map(slot)}
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        {fixMode ? (
          <>
            <Button label={busy ? 'Sending…' : 'Send again'} onPress={sendAgain} disabled={busy || !!loadError} />
            <Pressable style={styles.backLink} onPress={onBack} hitSlop={8}>
              <Text style={styles.backLinkText}>Cancel</Text>
            </Pressable>
          </>
        ) : (
          <View style={styles.navRow}>
            <Button label="Back" variant="secondary" style={{ flex: 1 }} onPress={back} disabled={busy} />
            <Button
              label={busy ? 'Saving…' : step === STEPS.length - 1 ? 'Send for review' : 'Next'}
              style={{ flex: 2 }}
              onPress={next}
              disabled={busy}
            />
          </View>
        )}
      </ScrollView>

      <PhotoCapture
        visible={!!capture}
        type={capture}
        onClose={() => setCapture(null)}
        onPicked={(file) => onPicked(capture, file)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  centered: { alignItems: 'center', justifyContent: 'center' },
  scroll: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 56, paddingBottom: 40 },
  backBtn: { alignSelf: 'flex-start', marginBottom: 18 },
  eyebrow: { ...type.eyebrow, color: colors.textMuted, marginBottom: 8 },
  progress: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden', marginBottom: 18 },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: colors.primary },
  title: { color: colors.text, fontSize: 26, fontFamily: fonts.displayBold, marginBottom: 6 },
  subtitle: { color: colors.textMuted, fontSize: 14, fontFamily: fonts.body, lineHeight: 20, marginBottom: 20 },

  reasonBox: {
    flexDirection: 'row', gap: 10, alignItems: 'flex-start',
    padding: 14, borderRadius: 16, backgroundColor: colors.dangerSoft, marginBottom: 18,
  },
  reasonTitle: { color: colors.danger, fontSize: 13, fontFamily: fonts.bodyBold },
  reasonText: { flex: 1, color: colors.danger, fontSize: 14, fontFamily: fonts.body, lineHeight: 20 },
  retry: { color: colors.danger, fontSize: 14, fontFamily: fonts.bodyBold },

  form: { marginBottom: 8 },
  field: { marginBottom: 16 },
  row: { flexDirection: 'row', gap: 12 },
  label: { color: colors.textMuted, fontSize: 13, fontFamily: fonts.bodySemibold, marginBottom: 6 },
  optional: { color: colors.textFaint, fontFamily: fonts.bodyRegular },
  input: {
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, fontFamily: fonts.body, color: colors.text,
  },
  plateInput: { fontFamily: fonts.mono, letterSpacing: 1 },
  dateHint: { marginTop: 6, fontSize: 13, fontFamily: fonts.body, color: colors.textMuted },
  warnBox: {
    flexDirection: 'row', gap: 8, alignItems: 'flex-start',
    marginTop: 8, marginBottom: 12, padding: 10, borderRadius: 12, backgroundColor: colors.warnSoft,
  },
  warnText: { flex: 1, fontSize: 13, fontFamily: fonts.body, lineHeight: 18, color: colors.warn },

  typeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typeChip: {
    flex: 1, alignItems: 'center', gap: 6, paddingVertical: 12, paddingHorizontal: 6,
    borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  typeChipSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  typeImg: { width: 64, height: 56 },
  typeCheck: {
    position: 'absolute', top: 8, right: 8, width: 20, height: 20, borderRadius: 10,
    backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center',
  },
  typeLabel: { color: colors.textMuted, fontSize: 14, fontFamily: fonts.bodyBold },
  typeLabelSelected: { color: colors.primaryDark },

  error: { color: colors.danger, fontSize: 13, fontFamily: fonts.body, marginBottom: 12 },
  navRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  backLink: { alignItems: 'center', paddingTop: 16 },
  backLinkText: { color: colors.textMuted, fontSize: 14, fontFamily: fonts.bodySemibold },
});
