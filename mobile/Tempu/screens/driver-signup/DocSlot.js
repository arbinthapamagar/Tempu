import { ActivityIndicator, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';
import { fonts } from '../../theme/type';
import { DOCS } from './guides';
import StatusChip from './StatusChip';

const isPdfFile = (f) => f?.mimeType === 'application/pdf' || /\.pdf($|\?)/i.test(f?.uri || '');

// One document in a step: thumbnail, review status, admin's reason, and a
// button that opens the photo guide.
export default function DocSlot({ type, file, uploading, error, onPress }) {
  const d = DOCS[type] || { label: type };
  const pdf = isPdfFile(file);
  const rejected = file?.status === 'rejected';

  let note = d.hint;
  if (uploading) note = 'Uploading…';
  else if (file?.held) note = 'Saved. It uploads after the licence step.';
  else if (file && !file.status) note = pdf ? 'PDF uploaded' : 'Uploaded';

  return (
    <View style={[styles.card, rejected && styles.cardRejected, error && styles.cardRejected]}>
      <View style={styles.main}>
        <Pressable
          style={styles.thumb}
          onPress={() => (file ? (pdf ? Linking.openURL(file.uri).catch(() => {}) : onPress()) : onPress())}
          disabled={uploading}
        >
          {file && !pdf ? (
            <Image source={{ uri: file.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          ) : (
            <Ionicons name={pdf ? 'document-text' : 'camera-outline'} size={24} color={pdf ? colors.primary : colors.textFaint} />
          )}
          {uploading ? (
            <View style={styles.thumbBusy}><ActivityIndicator color="#fff" /></View>
          ) : null}
        </Pressable>

        <View style={{ flex: 1, gap: 4 }}>
          <View style={styles.titleRow}>
            <Text style={styles.label}>{d.label}</Text>
            {!d.required ? <Text style={styles.optional}>Optional</Text> : null}
          </View>
          {file?.status && !uploading ? <StatusChip status={file.status} /> : null}
          <Text style={[styles.note, file && !file.status && !file.held && !uploading && styles.noteDone]} numberOfLines={2}>
            {note}
          </Text>
        </View>

        <Pressable
          style={[styles.btn, !file && styles.btnPrimary]}
          onPress={onPress}
          disabled={uploading}
          hitSlop={6}
        >
          <Text style={[styles.btnText, !file && { color: '#fff' }]}>{file ? 'Retake' : 'Add'}</Text>
        </Pressable>
      </View>

      {rejected && file.reason ? (
        <View style={styles.reason}>
          <Ionicons name="alert-circle" size={16} color={colors.danger} />
          <Text style={styles.reasonText}>{file.reason}</Text>
        </View>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border,
    padding: 12, marginBottom: 10,
  },
  cardRejected: { borderColor: colors.danger },
  main: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: {
    width: 64, height: 64, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.surfaceMuted,
    alignItems: 'center', justifyContent: 'center',
  },
  thumbBusy: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(26,23,20,0.45)', alignItems: 'center', justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { color: colors.text, fontSize: 15, fontFamily: fonts.bodyBold },
  optional: { color: colors.textFaint, fontSize: 12, fontFamily: fonts.bodySemibold },
  note: { color: colors.textMuted, fontSize: 12.5, fontFamily: fonts.body },
  noteDone: { color: colors.success, fontFamily: fonts.bodySemibold },
  btn: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  btnPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
  btnText: { color: colors.text, fontSize: 13, fontFamily: fonts.bodyBold },
  reason: {
    flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginTop: 10,
    padding: 10, borderRadius: 12, backgroundColor: colors.dangerSoft,
  },
  reasonText: { flex: 1, color: colors.danger, fontSize: 13, fontFamily: fonts.body, lineHeight: 18 },
  error: { color: colors.danger, fontSize: 13, fontFamily: fonts.body, marginTop: 8 },
});
