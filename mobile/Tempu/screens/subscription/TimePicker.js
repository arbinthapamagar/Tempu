import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing, type } from '../../theme';

const pad = (n) => String(n).padStart(2, '0');

function parse(value) {
  const [h, m] = String(value || '07:00').split(':').map(Number);
  return { h: Number.isFinite(h) ? h : 7, m: Number.isFinite(m) ? m : 0 };
}

export function timeLabel(value) {
  if (!value) return '-';
  const { h, m } = parse(value);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

// 'HH:MM' picker: hour and minute steppers, minutes in 5-minute steps.
export default function TimePicker({ label, value, onChange }) {
  const { h, m } = parse(value);
  const set = (hh, mm) => onChange(`${pad((hh + 24) % 24)}:${pad((mm + 60) % 60)}`);

  return (
    <View style={styles.wrap}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={styles.box}>
        <Stepper text={pad(h)} onMinus={() => set(h - 1, m)} onPlus={() => set(h + 1, m)} />
        <Text style={styles.colon}>:</Text>
        <Stepper text={pad(m)} onMinus={() => set(h, m % 5 ? m - (m % 5) : m - 5)} onPlus={() => set(h, m - (m % 5) + 5)} />
        <Text style={styles.ampm}>{timeLabel(value)}</Text>
      </View>
    </View>
  );
}

function Stepper({ text, onMinus, onPlus }) {
  return (
    <View style={styles.stepper}>
      <Pressable onPress={onMinus} hitSlop={6} style={styles.stepBtn}>
        <Ionicons name="remove" size={18} color={colors.text} />
      </Pressable>
      <Text style={styles.value}>{text}</Text>
      <Pressable onPress={onPlus} hitSlop={6} style={styles.stepBtn}>
        <Ionicons name="add" size={18} color={colors.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.md },
  label: { ...type.eyebrow, color: colors.textMuted, marginBottom: 6 },
  box: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
  },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  stepBtn: { width: 32, height: 32, borderRadius: radius.pill, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  value: { ...type.h2, color: colors.text, minWidth: 30, textAlign: 'center' },
  colon: { ...type.h2, color: colors.text },
  ampm: { ...type.small, color: colors.textMuted, marginLeft: 'auto' },
});
