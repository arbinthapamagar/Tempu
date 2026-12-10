// Member level (Basic -> Gold -> Platinum -> Diamond by completed rides) and
// how many cancellations are left before the 30-minute block.
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { userApi } from '../api/user.api';
import { colors } from '../theme';
import { fonts } from '../theme/type';

export const LEVEL_STYLE = {
  basic: { color: '#6b7280', bg: '#f3f4f6', icon: 'shield-outline' },
  gold: { color: '#b7791f', bg: '#fdf3dc', icon: 'shield-star' },
  platinum: { color: '#4b6478', bg: '#e8eef3', icon: 'shield-crown' },
  diamond: { color: '#1d7fb8', bg: '#e1f2fb', icon: 'diamond-stone' },
};

const PERKS = {
  customer: {
    basic: 'Complete rides to reach Gold. Drivers see your level on your requests.',
    gold: 'Drivers see your Gold badge on your ride requests.',
    platinum: 'Drivers see your Platinum badge on your ride requests.',
    diamond: 'Drivers see your Diamond badge on your ride requests.',
  },
  driver: {
    basic: 'Complete rides to reach Gold. Customers see your level on your bids.',
    gold: 'Customers see your Gold badge on every bid.',
    platinum: 'Customers see your Platinum badge on every bid.',
    diamond: 'Customers see your Diamond badge on every bid.',
  },
};

function minsLeft(until) {
  return Math.max(1, Math.ceil((new Date(until).getTime() - Date.now()) / 60000));
}

export default function LevelCard({ as = 'customer' }) {
  const [data, setData] = useState(null);
  const load = useCallback(() => {
    userApi.getStanding().then((r) => setData(r?.data || null)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);

  const s = as === 'driver' ? data?.driver : data?.customer;
  if (!s) return null;
  const { level, cancel } = s;
  const st = LEVEL_STYLE[level.id] || LEVEL_STYLE.basic;

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={[styles.badge, { backgroundColor: st.bg }]}>
          <MaterialCommunityIcons name={st.icon} size={26} color={st.color} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.level, { color: st.color }]}>{level.name} {as === 'driver' ? 'driver' : 'rider'}</Text>
          <Text style={styles.sub}>{level.rides} completed ride{level.rides === 1 ? '' : 's'}</Text>
        </View>
      </View>

      {level.next ? (
        <>
          <View style={styles.bar}>
            <View style={[styles.barFill, { width: `${Math.round(level.progress * 100)}%`, backgroundColor: st.color }]} />
          </View>
          <Text style={styles.next}>
            {level.toNext} more ride{level.toNext === 1 ? '' : 's'} to <Text style={styles.nextStrong}>{level.next.name}</Text>
          </Text>
        </>
      ) : (
        <Text style={styles.next}>Top level reached. Thank you!</Text>
      )}
      <View style={styles.levelsRow}>
        {['basic', 'gold', 'platinum', 'diamond'].map((id) => {
          const on = id === level.id;
          const ls = LEVEL_STYLE[id];
          return (
            <View key={id} style={[styles.levelChip, on && { backgroundColor: ls.bg, borderColor: ls.color }]}>
              <Text style={[styles.levelChipText, on && { color: ls.color, fontFamily: fonts.bodyBold }]}>
                {id[0].toUpperCase() + id.slice(1)}
              </Text>
              <Text style={styles.levelChipMin}>{{ basic: '0', gold: '20+', platinum: '60+', diamond: '150+' }[id]}</Text>
            </View>
          );
        })}
      </View>
      <Text style={styles.perk}>{PERKS[as][level.id]}</Text>

      <View style={[styles.cancelRow, cancel.blocked && styles.cancelRowBlocked]}>
        <Ionicons
          name={cancel.blocked ? 'lock-closed' : 'close-circle-outline'}
          size={17}
          color={cancel.blocked ? colors.danger : colors.textMuted}
        />
        <Text style={[styles.cancelText, cancel.blocked && { color: colors.danger }]}>
          {cancel.blocked
            ? `Blocked for ${minsLeft(cancel.blockedUntil)} min: ${cancel.recent} cancellations in 24 h.`
            : `Cancellations in 24 h: ${cancel.recent} of ${cancel.limit}. At ${cancel.limit} you're blocked for 30 min.`}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    marginTop: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badge: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  level: { fontFamily: fonts.bodyBold, fontSize: 17 },
  sub: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted, marginTop: 2 },
  bar: { height: 8, borderRadius: 4, backgroundColor: colors.border, marginTop: 14, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4 },
  next: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted, marginTop: 8 },
  nextStrong: { fontFamily: fonts.bodyBold, color: colors.text },
  levelsRow: { flexDirection: 'row', gap: 6, marginTop: 12 },
  levelChip: {
    flex: 1, alignItems: 'center', paddingVertical: 6, borderRadius: 10,
    borderWidth: 1, borderColor: colors.border,
  },
  levelChipText: { fontFamily: fonts.bodySemibold, fontSize: 12, color: colors.textMuted },
  levelChipMin: { fontFamily: fonts.body, fontSize: 10, color: colors.textMuted, marginTop: 1 },
  perk: { fontFamily: fonts.body, fontSize: 12, color: colors.text, marginTop: 10 },
  cancelRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginTop: 12, paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
  },
  cancelRowBlocked: {},
  cancelText: { flex: 1, fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },
});
