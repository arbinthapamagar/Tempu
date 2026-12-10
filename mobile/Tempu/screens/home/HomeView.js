import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import RefreshControl from '../../components/RefreshControl';
import { pick as hapticPick } from '../../components/haptics';
import { useAuth } from '../../context/AuthContext';
import { colors, STATUS_TOP_PAD } from '../../theme';
import { fonts } from '../../theme/type';
import Map from './Map';
import { HOME_REFRESH_MS } from './constants';

const SERVICES = [
  { id: 'rickshaw', label: 'Tempu', img: require('../../assets/ev-tuktuk.png'), bigLabel: true },
  { id: 'scooter', label: 'Scooter', img: require('../../assets/ev-scooter.png'), bigLabel: true },
  { id: 'delivery', label: 'Delivery', img: require('../../assets/ev-delivery.png'), bigLabel: true },
];

const SAVED_PLACE_ICON = { home: 'home', work: 'briefcase' };

function savedPlaceIcon(label) {
  return SAVED_PLACE_ICON[label] || 'location';
}

function titleCase(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function ServiceIcon({ icon, lib, color, img, cover }) {
  if (img) {
    return (
      <Image
        source={img}
        style={[{ width: '100%', height: '100%' }, cover && { borderRadius: 12 }]}
        resizeMode={cover ? 'cover' : 'contain'}
      />
    );
  }
  if (lib === 'mci') {
    return <MaterialCommunityIcons name={icon} size={28} color={color} />;
  }
  return <Ionicons name={icon} size={28} color={color} />;
}

export default function HomeView({ onTapSearch, onPickSaved, onSubscribe, onAddPlace }) {
  const { user } = useAuth();
  const savedAddresses = user?.savedAddresses || [];
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState('rickshaw');
  const initial = (user?.name || 'T').trim().charAt(0).toUpperCase();

  const onRefresh = () => {
    setRefreshing(true);
    setTimeout(() => setRefreshing(false), HOME_REFRESH_MS);
  };

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {/* Map hero (full-bleed) */}
        <View style={styles.mapHero}>
          <Map step="home" />
        </View>

        {/* Floating "Where to?" pill overlapping the map */}
        <View style={styles.searchWrap}>
          <Pressable style={styles.searchPill} onPress={onTapSearch}>
            <Ionicons name="search" size={22} color={colors.primary} />
            <Text style={styles.searchPillText}>Where to?</Text>
          </Pressable>
        </View>

        {/* Services */}
        <View style={styles.sectionHead}>
          {/* the head row already pads 20 — don't pad the title twice */}
          <Text style={[styles.sectionTitle, { paddingHorizontal: 0 }]}>Services</Text>
          <Pressable hitSlop={8} onPress={onTapSearch} style={styles.seeAllRow}>
            <Text style={styles.seeAll}>See all</Text>
          </Pressable>
        </View>
        {/* Three services fit side by side on any phone, so no sideways
            scroll — the old fourth card sat off-screen where nobody saw it. */}
        <View style={styles.serviceRow}>
          {SERVICES.map((s) => {
            const active = s.id === selected;
            const dark = s.dark;
            return (
              <Pressable
                key={s.id}
                onPress={() => {
                  hapticPick();
                  if (s.id === 'subscribe') { onSubscribe?.(); return; }
                  setSelected(s.id);
                }}
                style={[
                  styles.serviceCard,
                  dark && styles.serviceCardDark,
                  active && !dark && styles.serviceCardActive,
                ]}
              >
                <View
                  style={[
                    styles.serviceIcon,
                    dark && styles.serviceIconDark,
                    s.img && styles.serviceIconImage,
                  ]}
                >
                  <ServiceIcon
                    icon={s.icon}
                    lib={s.lib}
                    img={s.img}
                    cover={s.cover}
                    color={dark ? '#ffffff' : colors.primary}
                  />
                </View>
                <Text style={[styles.serviceLabel, s.bigLabel && styles.serviceLabelBig, dark && styles.textOnDark]}>
                  {s.label}
                </Text>
                {s.sub ? (
                  <Text style={[styles.serviceSub, dark && styles.subOnDark]}>
                    {s.sub}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>

        {/* Monthly plan: its own row instead of a hidden fourth card */}
        <Pressable
          style={styles.planRow}
          onPress={() => { hapticPick(); onSubscribe?.(); }}
        >
          <View style={styles.planIcon}>
            <MaterialCommunityIcons name="calendar-month-outline" size={22} color={colors.text} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.planTitle}>Monthly plan</Text>
            <Text style={styles.planSub}>Pay monthly for your regular rides</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </Pressable>

        {/* Saved places */}
        <Text style={[styles.sectionTitle, { marginTop: 14, marginBottom: 8 }]}>
          Saved places
        </Text>
        <View style={styles.savedList}>
          {savedAddresses.slice(0, 3).map((s) => (
            <Pressable
              key={s.label}
              style={styles.savedRow}
              onPress={() => {
                hapticPick();
                onPickSaved(s.address);
              }}
            >
              <View style={styles.savedIcon}>
                <Ionicons name={savedPlaceIcon(s.label)} size={20} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.savedLabel}>{titleCase(s.label)}</Text>
                <Text style={styles.savedAddress} numberOfLines={1}>
                  {s.address}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
            </Pressable>
          ))}

          {/* Add new */}
          <Pressable style={styles.addRow} onPress={onAddPlace || onTapSearch}>
            <View style={styles.addIcon}>
              <Ionicons name="add" size={20} color={colors.textMuted} />
            </View>
            <Text style={styles.addLabel}>Add new place</Text>
          </Pressable>
        </View>

      </ScrollView>
    </View>
  );
}

// Cards sit flat on hairline borders; shadows are kept for floating UI only.
const CARD_SHADOW = {};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },

  header: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: Math.max(0, STATUS_TOP_PAD - 8),
    backgroundColor: colors.surface,
    ...CARD_SHADOW,
    zIndex: 10,
  },
  brand: {
    height: 28,
    width: 74,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.primarySoft,
  },
  avatarText: {
    fontFamily: fonts.bodyBold,
    fontSize: 16,
    color: colors.primary,
  },

  body: { flex: 1, backgroundColor: colors.background },
  bodyContent: { paddingBottom: 40 },

  mapHero: {
    height: 270,
    width: '100%',
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },

  searchWrap: {
    paddingHorizontal: 20,
    marginTop: 10, // sits just below the map so the Google logo/controls are clear
    zIndex: 20,
  },
  searchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    height: 54,
    backgroundColor: colors.surface,
    borderRadius: 12,
    paddingLeft: 20,
    paddingRight: 20,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 8,
    elevation: 2,
  },
  searchPillText: {
    flex: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 18,
    color: colors.text,
  },

  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    marginTop: 12,
    marginBottom: 8,
  },
  sectionTitle: {
    fontFamily: fonts.displayBold,
    fontSize: 19,
    color: colors.primary,
    paddingHorizontal: 20,
  },
  seeAllRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  seeAll: { fontFamily: fonts.bodyBold, fontSize: 14, color: colors.primary },

  serviceRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingVertical: 8 },
  planRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginHorizontal: 20,
    marginTop: 6,
    padding: 14,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  planIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  planTitle: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.text },
  planSub: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted, marginTop: 2 },
  serviceCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
    ...CARD_SHADOW,
  },
  serviceCardActive: { borderColor: colors.primary },
  serviceCardDark: { backgroundColor: colors.primary, borderColor: colors.primary },
  serviceIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  serviceIconDark: { backgroundColor: 'rgba(255,255,255,0.1)' },
  // Vehicle photo icons: large and no background bubble.
  serviceIconImage: { width: '100%', height: 72, borderRadius: 0, backgroundColor: 'transparent' },
  serviceLabel: { fontFamily: fonts.bodyBold, fontSize: 14, color: colors.text },
  serviceLabelBig: { fontSize: 15 },
  serviceSub: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted },
  textOnDark: { color: '#ffffff' },
  subOnDark: { color: 'rgba(255,255,255,0.7)' },

  savedList: { paddingHorizontal: 20, gap: 8 },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    padding: 12,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  savedIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savedLabel: { fontFamily: fonts.bodyBold, fontSize: 16, color: colors.text },
  savedAddress: { fontFamily: fonts.body, fontSize: 14, color: colors.textMuted, marginTop: 1 },

  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.border,
  },
  addIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addLabel: { fontFamily: fonts.bodyBold, fontSize: 16, color: colors.textMuted },

});
