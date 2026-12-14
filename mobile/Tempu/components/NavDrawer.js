import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  BellIcon,
  CardIcon,
  ChatIcon,
  CloseIcon,
  DocIcon,
  HomeIcon,
  UserIcon,
  WalletIcon,
} from './Icons';
import { useAuth } from '../context/AuthContext';
import { colors } from '../theme/colors';
import { STATUS_TOP_PAD } from '../theme';
import { fonts } from '../theme/type';

const NAV = [
  { id: 'home', label: 'Home', Icon: HomeIcon },
  { id: 'trips', label: 'Trips', Icon: DocIcon },
  { id: 'subscribe', label: 'Subscribe', Icon: CardIcon },
  { id: 'support', label: 'Support', Icon: ChatIcon },
  { id: 'account', label: 'Account', Icon: UserIcon },
];

const PANEL_W = Math.min(320, Math.round(Dimensions.get('window').width * 0.82));

/**
 * Slide-in navigation drawer that replaces the bottom tab bar. The hamburger
 * button lives in the top bar (see TopBar); this owns the overlay + open/close
 * animation. `open` drives it; the panel animates out before unmounting.
 */
// Driver mode row text by driver status (inDrive style: always there).
const DRIVER_ROW = {
  approved: { title: 'Driver mode', sub: null },
  pending: { title: 'Driver mode', sub: 'Application in review' },
  rejected: { title: 'Driver mode', sub: 'Application not approved' },
  suspended: { title: 'Driver mode', sub: 'Driver account paused' },
  none: { title: 'Become a driver', sub: 'Earn with your own vehicle' },
};

export default function NavDrawer({ open, onClose, active, onChange, driverStatus = null, onSwitchToDriver, switchLocked = false }) {
  const row = DRIVER_ROW[driverStatus] || DRIVER_ROW.none;
  const items = NAV;
  const { user } = useAuth();
  const initials = (user?.name || '?').split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  const balance = Number(user?.walletBalance || 0);
  const [visible, setVisible] = useState(open);
  const slide = useRef(new Animated.Value(open ? 1 : 0)).current;

  useEffect(() => {
    if (open) {
      setVisible(true);
      Animated.timing(slide, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    } else if (visible) {
      Animated.timing(slide, { toValue: 0, duration: 170, useNativeDriver: true }).start(
        ({ finished }) => { if (finished) setVisible(false); },
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const translateX = slide.interpolate({ inputRange: [0, 1], outputRange: [-PANEL_W, 0] });

  const select = (id) => {
    onChange(id);
    onClose();
  };

  return (
    <Modal transparent visible={visible} animationType="none" onRequestClose={onClose}>
      <Animated.View style={[styles.backdrop, { opacity: slide }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>

      <Animated.View style={[styles.panel, { transform: [{ translateX }] }]}>
        {/* Who is signed in, and their balance; tapping opens Account. */}
        <View style={styles.head}>
          <Pressable style={styles.who} onPress={() => select('account')}>
            {user?.avatarUrl ? (
              <Image source={{ uri: user.avatarUrl }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatar, styles.avatarEmpty]}>
                <Text style={styles.avatarText}>{initials}</Text>
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.name} numberOfLines={1}>{user?.name || 'Account'}</Text>
              {user?.phone ? <Text style={styles.phone} numberOfLines={1}>{user.phone}</Text> : null}
            </View>
          </Pressable>
          <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn} accessibilityLabel="Close menu">
            <CloseIcon size={16} color={colors.textMuted} />
          </Pressable>
        </View>
        <Pressable style={styles.balanceRow} onPress={() => select('account')}>
          <Text style={styles.balanceLabel}>Wallet</Text>
          <Text style={styles.balanceValue}>Rs {balance.toLocaleString()}</Text>
        </Pressable>

        <View style={styles.list}>
          {items.map((t) => {
            const isActive = t.id === active;
            const Icon = t.Icon;
            return (
              <Pressable
                key={t.id}
                style={[styles.row, isActive && styles.rowActive]}
                onPress={() => select(t.id)}
              >
                <View style={styles.iconBox}>
                  <Icon size={22} color={isActive ? colors.primary : colors.textMuted} />
                </View>
                <Text style={[styles.rowLabel, isActive && styles.rowLabelActive]}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Driver mode for everyone: approved drivers switch, others register
            or see their application. Not mid-ride: finish the trip first. */}
        {onSwitchToDriver ? (
          <Pressable
            style={[styles.switchRow, switchLocked && styles.switchRowLocked]}
            onPress={() => {
              if (switchLocked) return;
              onClose();
              onSwitchToDriver();
            }}
            accessibilityRole="button"
            accessibilityState={{ disabled: switchLocked }}
          >
            <Ionicons name={driverStatus === 'approved' ? 'swap-horizontal' : 'car-outline'} size={20} color={colors.text} />
            <View style={{ flex: 1 }}>
              <Text style={styles.switchTitle}>{row.title}</Text>
              {switchLocked ? <Text style={styles.switchSub}>Finish your ride first</Text>
                : row.sub ? <Text style={styles.switchSub}>{row.sub}</Text> : null}
            </View>
          </Pressable>
        ) : null}
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(26,23,20,0.45)' },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: PANEL_W,
    backgroundColor: colors.surface,
    paddingTop: STATUS_TOP_PAD + 20,
    paddingHorizontal: 16,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 4,
    paddingBottom: 16,
  },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0 },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  avatarEmpty: { backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 15, fontFamily: fonts.bodyBold, color: colors.text },
  name: { fontSize: 17, fontFamily: fonts.displayBold, color: colors.text },
  phone: { fontSize: 13, fontFamily: fonts.body, color: colors.textMuted, marginTop: 1 },
  balanceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 12,
    borderRadius: 16,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  balanceLabel: { fontSize: 14, fontFamily: fonts.body, color: colors.textMuted },
  balanceValue: { fontSize: 16, fontFamily: fonts.bodyBold, color: colors.primary },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
  },
  list: { gap: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 13,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  rowActive: { backgroundColor: colors.primarySoft },
  iconBox: { width: 24, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { fontSize: 15, fontFamily: fonts.bodySemibold, color: colors.text },
  rowLabelActive: { color: colors.primaryDark, fontFamily: fonts.bodyBold },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 12,
    paddingVertical: 16,
    paddingHorizontal: 12,
    borderRadius: 0,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  switchRowLocked: { opacity: 0.5 },
  switchTitle: { fontSize: 15, fontFamily: fonts.bodyBold, color: colors.text },
  switchSub: { fontSize: 12, fontFamily: fonts.body, color: colors.textMuted, marginTop: 1 },
});
