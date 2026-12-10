// Small Gold / Platinum / Diamond pill next to a name (nothing for Basic).
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';
import { fonts } from '../theme/type';
import { LEVEL_STYLE } from './LevelCard';

export default function LevelBadge({ level }) {
  if (!level || level === 'basic' || !LEVEL_STYLE[level]) return null;
  const st = LEVEL_STYLE[level];
  return (
    <View style={[styles.pill, { backgroundColor: st.bg }]}>
      <MaterialCommunityIcons name={st.icon} size={11} color={st.color} />
      <Text style={[styles.text, { color: st.color }]}>{level[0].toUpperCase() + level.slice(1)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8 },
  text: { fontFamily: fonts.bodyBold, fontSize: 10 },
});
