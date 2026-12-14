import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../../theme/colors';
import { fonts } from '../../theme/type';

const CHIP = {
  approved: { label: 'Approved', fg: colors.success, bg: colors.successSoft },
  pending: { label: 'Waiting review', fg: colors.textMuted, bg: colors.surfaceMuted },
  rejected: { label: 'Fix needed', fg: colors.danger, bg: colors.dangerSoft },
  missing: { label: 'Not sent', fg: colors.warn, bg: colors.warnSoft },
};

export default function StatusChip({ status }) {
  const c = CHIP[status];
  if (!c) return null;
  return (
    <View style={[styles.chip, { backgroundColor: c.bg }]}>
      <Text style={[styles.text, { color: c.fg }]}>{c.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, alignSelf: 'flex-start' },
  text: { fontSize: 11, fontFamily: fonts.bodyBold },
});
