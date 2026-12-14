import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing, type } from '../../theme';
import { fonts } from '../../theme/type';

/**
 * Selectable filter chip with an optional trailing count badge.
 */
export default function Chip({ label, count, active, onPress }) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.wrap, active && styles.wrapActive]}
    >
      <Text style={[styles.label, active && styles.labelActive]}>{label}</Text>
      {count != null && (
        <View style={[styles.count, active && styles.countActive]}>
          <Text style={[styles.countText, active && styles.countTextActive]}>
            {count}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.md + 2,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  // Active: soft orange fill, orange border and text.
  wrapActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  label: { ...type.small, color: colors.text, fontFamily: fonts.bodyBold },
  labelActive: { color: colors.primaryDark },
  count: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countActive: { backgroundColor: colors.primary },
  countText: { fontSize: 11, fontFamily: fonts.bodyBold, color: colors.text },
  countTextActive: { color: '#ffffff' },
});
