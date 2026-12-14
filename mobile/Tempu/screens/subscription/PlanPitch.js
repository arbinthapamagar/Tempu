// Short pitch for the monthly plan: who it's for and how it works.
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing, type } from '../../theme';

const GROUPS = [
  {
    icon: 'happy-outline',
    title: 'School kids',
    text: 'The same verified, police-checked driver every day. Parents track the ride live and get "Picked up" and "Reached school" alerts.',
  },
  {
    icon: 'school-outline',
    title: 'Students',
    text: 'College or tuition at fixed times, without booking each day.',
  },
  {
    icon: 'briefcase-outline',
    title: 'Office',
    text: 'No daily bargaining. On time, in a shared Tempu going your way.',
  },
];

const STEPS = [
  'Choose your route and times.',
  'We match a verified Tempu driver on your route.',
  'Ride every day. Skip a day up to 1 hour before and it is added back (up to 4 a month).',
  'Pay monthly.',
];

export default function PlanPitch({ style }) {
  return (
    <View style={style}>
      <Text style={styles.lead}>One fixed Tempu ride, every day. Book once, ride all month.</Text>

      <View style={styles.groups}>
        {GROUPS.map((g) => (
          <View key={g.title} style={styles.group}>
            <View style={styles.icon}>
              <Ionicons name={g.icon} size={20} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.groupTitle}>{g.title}</Text>
              <Text style={styles.groupText}>{g.text}</Text>
            </View>
          </View>
        ))}
      </View>

      <Text style={styles.section}>How it works</Text>
      <View style={styles.steps}>
        {STEPS.map((s, i) => (
          <View key={s} style={styles.step}>
            <View style={styles.num}><Text style={styles.numText}>{i + 1}</Text></View>
            <Text style={styles.stepText}>{s}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  lead: { ...type.body, color: colors.textMuted },
  groups: { marginTop: spacing.lg, gap: spacing.sm },
  group: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, padding: spacing.md,
    borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  icon: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primarySoft,
    alignItems: 'center', justifyContent: 'center',
  },
  groupTitle: { ...type.bodyBold, color: colors.text },
  groupText: { ...type.small, color: colors.textMuted, marginTop: 2 },
  section: { ...type.eyebrow, color: colors.textMuted, marginTop: spacing.xl, marginBottom: spacing.md },
  steps: { gap: spacing.md },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  num: {
    width: 24, height: 24, borderRadius: 12, backgroundColor: colors.text,
    alignItems: 'center', justifyContent: 'center',
  },
  numText: { ...type.caption, color: colors.surface },
  stepText: { ...type.small, color: colors.text, flex: 1, paddingTop: 3 },
});
