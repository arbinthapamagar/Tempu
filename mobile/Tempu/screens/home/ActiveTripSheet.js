import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Linking,
  Share,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CallIcon, ChatIcon, ShareIcon } from '../../components/Icons';
import { Button, Sheet } from '../../components/ui';
import { colors, radius, shadow, spacing, type } from '../../theme';
import { PAYMENT_METHODS } from './constants';
import TripRating from '../../components/TripRating';
import { userApi } from '../../api/user.api';
import { fonts } from '../../theme/type';
import { success as hapticSuccess } from '../../components/haptics';
import { openGoogleMaps } from '../../utils/openNavigation';

const STATUS_LABEL = {
  accepted: 'Driver on the way',
  arriving: 'Driver on the way',
  started: 'On the trip',
  completed: 'Trip complete',
};

function DetailRow({ label, value, bold, last }) {
  return (
    <View style={[styles.row, last && styles.rowLast]}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text
        style={[styles.rowValue, bold && styles.rowValueBold]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

export default function ActiveTripSheet({
  driver,
  pickup,
  bid,
  destination,
  payment,
  tripStatus,
  onComplete,
  onCancel,
  tripId,
  arrived,
  pickupCoords,
  destCoords,
}) {
  const initials = driver.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2);
  const beforeStart = tripStatus === 'accepted' || tripStatus === 'arriving';
  const statusText = beforeStart && arrived
    ? 'Your driver has arrived'
    : STATUS_LABEL[tripStatus] ?? STATUS_LABEL.arriving;

  // Buzz when the driver arrives and when the trip starts (also when the
  // driver app detected it on its own), so the rider notices without looking.
  const stageKey = tripStatus === 'started' ? 'started' : beforeStart && arrived ? 'arrived' : null;
  const lastStage = useRef(stageKey);
  useEffect(() => {
    if (stageKey && stageKey !== lastStage.current) hapticSuccess();
    lastStage.current = stageKey;
  }, [stageKey]);

  // Follow the ride in Google Maps: the route from pickup to drop-off.
  const followInMaps = () => {
    if (destCoords) openGoogleMaps({ to: destCoords, from: pickupCoords || undefined, preview: true });
  };
  const [sharing, setSharing] = useState(false);

  // Live link for a friend or family member: read-only status, driver first
  // name, vehicle and plate. Stops working when the trip ends.
  const shareTrip = async () => {
    if (!tripId || sharing) return;
    setSharing(true);
    try {
      const res = await userApi.shareTrip(tripId);
      const url = res?.data?.url;
      if (!url) throw new Error('Could not create a link.');
      const message = `I'm on a Tempu ride${driver.vehiclePlate ? ` (${driver.vehiclePlate})` : ''}. Follow it live: ${url}`;
      try {
        await Share.share({ message, url });
      } catch {
        Alert.alert('Trip link', url); // no share sheet (e.g. web)
      }
    } catch (err) {
      Alert.alert('Could not share trip', err?.message || 'Please try again.');
    } finally {
      setSharing(false);
    }
  };
  const paymentLabel =
    PAYMENT_METHODS.find((p) => p.id === payment)?.label || payment;

  return (
    <Sheet tall>
      <ScrollView showsVerticalScrollIndicator={false}>
        <Text style={styles.kicker}>{statusText}</Text>

        {/* Driver card - rounded sheet with avatar, name, rating pill, vehicle + plate */}
        <View style={styles.driverCard}>
          <View style={styles.driverRow}>
            <View style={styles.driverAvatar}>
              <Text style={styles.driverInitials}>{initials}</Text>
            </View>
            <View style={styles.driverInfo}>
              <Text style={styles.driverName} numberOfLines={1}>
                {driver.name}
              </Text>
              <View style={styles.ratingPill}>
                <Ionicons name="star" size={11} color={colors.warn} />
                <Text style={styles.ratingText}>{Number(driver.rating || 0).toFixed(1)}</Text>
              </View>
            </View>
            <View style={styles.vehicleBlock}>
              <Text style={styles.vehicleText} numberOfLines={1}>
                {driver.vehicleColor} {driver.vehicleModel}
              </Text>
              <View style={styles.plate}>
                <Text style={styles.plateText}>{driver.vehiclePlate}</Text>
              </View>
            </View>
          </View>

          {/* ETA pill + contact actions: only while the ride is live (the
              header already says "Trip complete" afterwards). */}
          {tripStatus !== 'completed' ? (
          <>
          <View style={styles.etaRow}>
            <View style={styles.etaPill}>
              <Ionicons name="time-outline" size={13} color={colors.primaryDark} />
              <Text style={styles.etaPillText}>
                {beforeStart
                  ? arrived ? 'At your pickup' : `Arriving in ${driver.eta} min`
                  : 'On the trip'}
              </Text>
            </View>
          </View>

          {/* Action FABs - call (green), message, share */}
          <View style={styles.actions}>
            <Pressable
              style={[styles.fab, styles.fabPrimary]}
              onPress={() => {
                if (driver.phone) {
                  Linking.openURL(`tel:${driver.phone}`);
                } else {
                  Alert.alert('Call Driver', 'Driver phone number is not available.');
                }
              }}
            >
              <CallIcon size={20} color="#fff" />
            </Pressable>
            <Pressable
              style={[styles.fab, styles.fabSurface]}
              onPress={() => {
                if (driver.phone) Linking.openURL(`sms:${driver.phone}`);
                else Alert.alert('Message driver', 'Driver phone number is not available.');
              }}
            >
              <ChatIcon size={20} color={colors.text} />
            </Pressable>
            <Pressable
              style={[styles.fab, styles.fabSurface]}
              onPress={shareTrip}
              disabled={sharing}
              accessibilityLabel="Share trip"
            >
              <ShareIcon size={20} color={colors.text} />
            </Pressable>
          </View>
          </>
          ) : null}
        </View>

        {/* Journey line - pickup → destination with endpoint dots */}
        <View style={styles.journeyCard}>
          <View style={styles.journeyRow}>
            <View style={styles.journeyTrack}>
              <View style={[styles.journeyDot, styles.journeyDotStart]} />
              <View style={styles.journeyLine} />
              <View style={[styles.journeyDot, styles.journeyDotEnd]} />
            </View>
            <View style={styles.journeyLabels}>
              <View style={styles.journeyStop}>
                <Text style={styles.journeyLabel}>Pickup</Text>
                <Text style={styles.journeyValue} numberOfLines={1}>
                  {pickup || 'Current location'}
                </Text>
              </View>
              <View style={styles.journeyStopLast}>
                <Text style={styles.journeyLabel}>Drop-off</Text>
                <Text style={styles.journeyValue} numberOfLines={1}>
                  {destination}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Fare & payment */}
        <View style={styles.detailList}>
          <DetailRow label="Payment" value={paymentLabel} />
          <DetailRow label="Agreed fare" value={`Rs ${bid.amount}`} bold last />
        </View>

        {tripStatus === 'completed' ? (
          tripId ? (
            <TripRating
              title="How was your ride?"
              name={driver.name}
              about="driver"
              submit={(rating, comment, tags) => userApi.createReview({ tripId, rating, comment, tags })}
              onDone={onComplete}
            />
          ) : (
            <Button label="Done" onPress={onComplete} style={{ marginTop: spacing.md + 2 }} />
          )
        ) : tripStatus === 'started' ? (
          <>
            <View style={styles.inProgress}>
              <Text style={styles.inProgressText}>Trip in progress · your driver will complete the ride</Text>
            </View>
            {destCoords ? (
              <Pressable style={styles.followBtn} onPress={followInMaps} accessibilityRole="button">
                <Ionicons name="map-outline" size={18} color={colors.text} />
                <Text style={styles.followText}>Follow the route in Google Maps</Text>
              </Pressable>
            ) : null}
          </>
        ) : (
          <Pressable style={styles.cancel} onPress={onCancel}>
            <Ionicons name="close-circle-outline" size={16} color={colors.danger} />
            <Text style={styles.cancelText}>Cancel ride</Text>
          </Pressable>
        )}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  kicker: { ...type.eyebrow, color: colors.textMuted, marginBottom: spacing.md },

  // Driver card - rounded sheet over the map
  driverCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    ...shadow.card,
  },
  driverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  driverAvatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverInitials: { color: colors.text, fontSize: 18, fontFamily: fonts.bodyBold },
  driverInfo: { flex: 1, gap: 6 },
  driverName: { color: colors.text, fontSize: 17, fontFamily: fonts.bodyBold },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: colors.surfaceMuted,
  },
  ratingText: { color: colors.text, fontSize: 12, fontFamily: fonts.bodyBold },
  vehicleBlock: { alignItems: 'flex-end', gap: 6, maxWidth: '40%' },
  vehicleText: { color: colors.textMuted, fontSize: 12, fontFamily: fonts.bodySemibold },
  plate: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 5,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  plateText: { color: colors.text, fontSize: 12, fontFamily: fonts.bodyBold, letterSpacing: 0.5 },

  etaRow: { marginTop: spacing.md },
  etaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  etaPillText: { color: colors.primaryDark, fontSize: 13, fontFamily: fonts.bodyBold },

  actions: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  fab: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabPrimary: { backgroundColor: colors.success },
  fabSurface: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },

  // Journey line - pickup → destination
  journeyCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginTop: spacing.md,
  },
  journeyRow: { flexDirection: 'row', gap: spacing.md },
  journeyTrack: { alignItems: 'center', paddingTop: 5 },
  journeyDot: { width: 12, height: 12, borderRadius: 6 },
  journeyDotStart: { backgroundColor: colors.success },
  journeyDotEnd: {
    borderWidth: 2,
    borderColor: colors.text,
    backgroundColor: colors.surface,
  },
  journeyLine: {
    width: 2,
    flex: 1,
    minHeight: 28,
    backgroundColor: colors.border,
    marginVertical: 4,
  },
  journeyLabels: { flex: 1, justifyContent: 'space-between' },
  journeyStop: { marginBottom: spacing.lg },
  journeyStopLast: {},
  journeyLabel: { color: colors.textMuted, fontSize: 12, fontFamily: fonts.bodySemibold },
  journeyValue: { color: colors.text, fontSize: 14, fontFamily: fonts.bodyBold, marginTop: 2 },

  detailList: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    marginTop: spacing.md,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.md + 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  rowLast: { borderBottomWidth: 0 },
  rowLabel: { color: colors.textMuted, fontSize: 14, fontFamily: fonts.body },
  rowValue: {
    color: colors.text,
    fontSize: 14,
    fontFamily: fonts.bodySemibold,
    maxWidth: '60%',
  },
  rowValueBold: { fontSize: 16, fontFamily: fonts.bodyBold, color: colors.primary },

  cancel: {
    marginTop: spacing.md + 2,
    paddingVertical: spacing.md + 2,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.danger,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  cancelText: { color: colors.danger, fontSize: 14, fontFamily: fonts.bodyBold },
  inProgress: {
    marginTop: spacing.md + 2,
    paddingVertical: spacing.md + 2,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.lg,
  },
  inProgressText: { color: colors.textMuted, fontSize: 13, fontFamily: fonts.bodySemibold, textAlign: 'center' },
  followBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    marginTop: spacing.sm, paddingVertical: 14, borderRadius: radius.lg,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  followText: { fontFamily: fonts.bodyBold, fontSize: 14, color: colors.text },
});
