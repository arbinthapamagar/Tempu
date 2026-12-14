import { notify } from '../../utils/notify';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Animated,
  Image,
  Linking,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import RefreshControl from '../../components/RefreshControl';
import { useAuth } from '../../context/AuthContext';
import { colors, radius, shadow, spacing, STATUS_TOP_PAD, type } from '../../theme';
import { sendShortcut } from '../../utils/sendShortcut';
import { Button } from '../../components/ui';
import { ACTION_LABEL, tripStep } from './useDriverFlow';
import { userApi } from '../../api/user.api';
import { fonts } from '../../theme/type';
import TripRating from '../../components/TripRating';
import DriverTripMap from './DriverTripMap';
import { DemandHint } from './DemandScreen';
import LevelBadge from '../../components/LevelBadge';
import { kmLabel, perKmLabel } from '../../utils/distance';
import { DEFAULT_MIN_TOPUP, feePct, rs, rsPerKm, tempuFee, youKeep } from '../../utils/fee';

function money(n) {
  return `Rs ${Number(n || 0).toLocaleString()}`;
}

// One-tap offers, inDrive style: the customer's price, then a few steps up.
export function quickOffers(offered) {
  const base = Math.max(1, Math.round(Number(offered) || 0));
  const start = Math.ceil((base + 1) / 5) * 5; // next multiple of 5 above the offer
  return [base, start, start + 5, start + 10, start + 15];
}

// A single ride request card: tap a price to send the bid right away.
export function RequestCard({ trip, alreadyBid, onBid, onQuickBid, feeInfo, onTopup }) {
  const [sending, setSending] = useState(null);
  const [sent, setSent] = useState(null);
  const offers = quickOffers(trip.offeredPrice);
  // Tempu's cut comes from the top-up; per km is on what the driver keeps.
  const pct = feePct(feeInfo);
  const keep = (a) => youKeep(a, pct);
  const balance = feeInfo ? Number(feeInfo.topupBalance || 0) : null;
  const canAfford = (a) => balance == null || balance >= tempuFee(a, pct);
  const blocked = !canAfford(offers[0]);
  const tripKm = Number(trip.tripKm || trip.distance) || null;
  const pickupKm = trip.pickupKm != null ? Number(trip.pickupKm) : null;
  // What the driver really earns per km: the price over everything they
  // drive, A (to the pickup, empty) plus B (pickup to drop-off).
  const drivenKm = tripKm ? tripKm + (pickupKm || 0) : null;

  const send = async (amount) => {
    if (sending) return;
    setSending(amount);
    try {
      await onQuickBid(trip._id, amount);
      setSent(amount);
    } catch (err) {
      notify('Could not send bid', err.message || 'Try again.');
    } finally {
      setSending(null);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
          <Text style={styles.rider}>{trip.userId?.name || 'Rider'}</Text>
          <LevelBadge level={trip.riderLevel} />
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={styles.offered}>{money(trip.offeredPrice)}</Text>
          {drivenKm ? (
            <Text style={styles.earnPerKm}>{perKmLabel(keep(trip.offeredPrice), drivenKm)} for you</Text>
          ) : null}
          {tripKm && pickupKm ? (
            <Text style={styles.perKmText}>{perKmLabel(keep(trip.offeredPrice), tripKm)} ride only</Text>
          ) : null}
        </View>
      </View>
      {/* How far: you to the pickup, the ride itself (A to B), and both together. */}
      <View style={styles.distRow}>
        {pickupKm != null ? (
          <View style={styles.distItem}>
            <Text style={styles.distValue}>{kmLabel(pickupKm)}</Text>
            <Text style={styles.distLabel}>A · you to pickup</Text>
          </View>
        ) : null}
        {tripKm ? (
          <View style={styles.distItem}>
            <Text style={styles.distValue}>{kmLabel(tripKm)}</Text>
            <Text style={styles.distLabel}>B · pickup to drop-off</Text>
          </View>
        ) : null}
        {pickupKm != null && tripKm ? (
          <View style={styles.distItem}>
            <Text style={styles.distValue}>{kmLabel(pickupKm + tripKm)}</Text>
            <Text style={styles.distLabel}>A + B · you drive</Text>
          </View>
        ) : null}
      </View>
      {pct > 0 ? (
        <Text style={styles.feeLine}>
          Tempu fee {pct}%: {rs(tempuFee(trip.offeredPrice, pct))} · you keep {rs(keep(trip.offeredPrice))}
        </Text>
      ) : null}
      <View style={styles.route}>
        <View style={styles.routeRow}>
          <View style={[styles.dot, { backgroundColor: colors.primary }]} />
          <Text style={styles.addr} numberOfLines={1}>{trip.pickup?.address}</Text>
        </View>
        <View style={styles.routeLine} />
        <View style={styles.routeRow}>
          <View style={[styles.dot, { backgroundColor: colors.text }]} />
          <Text style={styles.addr} numberOfLines={1}>{trip.dropoff?.address}</Text>
        </View>
      </View>
      {alreadyBid ? (
        <View style={styles.cardFoot}>
          <Text style={styles.vehicle}>{trip.vehicleType}</Text>
          <View style={styles.bidPlaced}>
            <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
            <Text style={styles.bidPlacedText}>
              {sent ? `Offered ${money(sent)} · waiting for the customer` : 'Bid sent · waiting for the customer'}
            </Text>
          </View>
        </View>
      ) : blocked ? (
        <View style={styles.cardFoot}>
          <Text style={styles.topupNeed}>Top up to bid. This fare needs {rs(tempuFee(offers[0], pct))} in your top-up.</Text>
          {onTopup ? (
            <Pressable onPress={onTopup} hitSlop={6} accessibilityRole="button">
              <Text style={styles.topupLink}>Top up</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <>
          <Pressable
            style={styles.acceptPrice}
            onPress={() => send(offers[0])}
            disabled={!!sending}
            accessibilityRole="button"
          >
            <Text style={styles.acceptPriceText}>
              {sending === offers[0]
                ? 'Sending…'
                : `Accept for ${money(offers[0])}${drivenKm ? ` · ${perKmLabel(keep(offers[0]), drivenKm)} for you` : ''}`}
            </Text>
          </Pressable>
          <Text style={styles.offerLabel}>Or offer your price</Text>
          <View style={styles.offerRow}>
            {offers.slice(1).map((a) => (
              <Pressable
                key={a}
                style={[styles.offerChip, sending === a && styles.offerChipOn, !canAfford(a) && { opacity: 0.4 }]}
                onPress={() => send(a)}
                disabled={!!sending || !canAfford(a)}
                accessibilityRole="button"
                accessibilityLabel={`Offer Rs ${a}`}
              >
                <Text style={[styles.offerChipText, sending === a && { color: '#fff' }]}>{a}</Text>
                {drivenKm ? (
                  <Text style={[styles.offerChipSub, sending === a && { color: '#fff' }]}>
                    {perKmLabel(keep(a), drivenKm).replace('Rs ', '')}
                  </Text>
                ) : null}
              </Pressable>
            ))}
          </View>
          <View style={styles.cardFoot}>
            <Text style={styles.vehicle}>{trip.vehicleType}</Text>
            <Pressable onPress={() => onBid(trip)} hitSlop={6}>
              <Text style={styles.otherAmount}>Other amount</Text>
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}

// Bid entry modal
export function BidModal({ trip, onClose, onSubmit, feeInfo }) {
  const [amount, setAmount] = useState(String(trip?.offeredPrice ?? ''));
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const n = Number(amount);
    if (!n || n < 50) {
      Alert.alert('Invalid amount', 'Enter a fare of at least Rs 50.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(trip._id, n, message.trim() || null);
      onClose();
    } catch (err) {
      Alert.alert('Could not place bid', err.message || 'Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={styles.sheet}>
        <Text style={styles.sheetTitle}>Your fare offer</Text>
        <Text style={styles.sheetSub} numberOfLines={1}>
          {trip?.pickup?.address} → {trip?.dropoff?.address}
        </Text>
        <Text style={styles.sheetHint}>Rider offered {money(trip?.offeredPrice)}</Text>

        <View style={styles.amountRow}>
          <Text style={styles.npr}>Rs</Text>
          <TextInput
            style={styles.amountInput}
            value={amount}
            onChangeText={setAmount}
            keyboardType="number-pad"
            placeholder="0"
            placeholderTextColor={colors.textFaint}
            autoFocus
          />
        </View>
        {feePct(feeInfo) > 0 && Number(amount) > 0 ? (
          <Text style={styles.feeLine}>
            Tempu fee {feePct(feeInfo)}%: {rs(tempuFee(amount, feePct(feeInfo)))} · you keep {rs(youKeep(amount, feePct(feeInfo)))}
          </Text>
        ) : null}
        <TextInput
          style={styles.msgInput}
          value={message}
          onChangeText={setMessage}
          placeholder="Message to rider (optional)"
          placeholderTextColor={colors.textFaint}
          onKeyPress={sendShortcut(() => !submitting && submit())}
        />
        <Button
          label={submitting ? 'Sending…' : 'Send bid'}
          onPress={submit}
          disabled={submitting}
        />
      </View>
    </Modal>
  );
}

const STEP_TEXT = {
  toPickup: 'Head to pickup',
  arrived: 'Arrived, waiting for rider',
  onTrip: 'On trip',
  done: 'Trip completed',
};

// What the location watch just did, told to the driver in plain words.
const WATCH_BANNER = {
  arrive: { icon: 'flag', text: 'You have arrived. The rider has been told.' },
  start: { icon: 'navigate', text: 'Trip started when you drove off with the rider.' },
  remindStart: { icon: 'alert-circle', text: 'Did the rider get in? Tap Start trip.' },
  nearDropoff: { icon: 'checkmark-circle', text: "You're at the drop-off. Complete the trip when the rider is out." },
};

// Active trip: drive it to completion
function ActiveTrip({ trip, coords, advancing, onAdvance, onFinish, onNavigate, onCancel, watchEvent, watchMode, atDropoff, feeInfo }) {
  const completed = trip.status === 'completed';
  const fare = trip.finalPrice || trip.offeredPrice;
  const pct = feePct(feeInfo);
  // After completion the server's numbers win; before it, estimate.
  const fee = trip.platformFee != null ? Number(trip.platformFee) : tempuFee(fare, pct);
  const kept = trip.driverNet != null ? Number(trip.driverNet) : Number(fare || 0) - fee;
  const drivenKm = Number(trip.distance) > 0 ? Number(trip.distance) + Number(trip.driverToPickupKm || 0) : null;
  const phone = trip.userId?.phone;
  const step = tripStep(trip);
  const banner = !completed && WATCH_BANNER[atDropoff ? 'nearDropoff' : watchEvent];
  const highlight = (step === 'onTrip' && atDropoff) || watchEvent === 'remindStart';

  const call = () => {
    if (phone) Linking.openURL(`tel:${phone}`);
  };

  return (
    <ScrollView contentContainerStyle={styles.activeWrap}>
      <View style={styles.statusRow}>
        <View style={styles.statusPill}>
          <Text style={styles.statusPillText}>{STEP_TEXT[step] || 'Active trip'}</Text>
        </View>
        {step === 'onTrip' && trip.startedBy === 'auto' ? (
          <Text style={styles.autoNote}>Started automatically</Text>
        ) : null}
      </View>

      {banner ? (
        <View style={styles.watchBanner}>
          <Ionicons name={banner.icon} size={18} color={colors.text} />
          <Text style={styles.watchBannerText}>{banner.text}</Text>
        </View>
      ) : null}

      {!completed && <DriverTripMap trip={trip} coords={coords} onTrip={step === 'onTrip'} />}

      <View style={styles.riderCard}>
        <View style={styles.riderAvatar}>
          <Text style={styles.riderInitial}>
            {(trip.userId?.name || 'R').charAt(0).toUpperCase()}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.riderName}>{trip.userId?.name || 'Rider'}</Text>
          <Text style={styles.fare}>{money(fare)}</Text>
          {fee > 0 ? (
            <Text style={styles.fare}>Tempu fee {rs(fee)} from your top-up · you keep {rs(kept)}</Text>
          ) : null}
          {/* A wallet trip is charged in-app: the driver must not also take cash. */}
          <Text style={[styles.payNote, trip.paymentMethod === 'wallet' && styles.payNoteWallet]}>
            {trip.paymentMethod === 'wallet' ? 'Paid in app. Don\'t collect cash.' : 'Collect cash from the rider'}
          </Text>
        </View>
        {phone ? (
          <Pressable style={styles.callBtn} onPress={call} hitSlop={8} accessibilityLabel="Call rider">
            <Ionicons name="call" size={18} color="#fff" />
          </Pressable>
        ) : null}
      </View>

      {!completed && (
        <Pressable style={styles.navBtn} onPress={onNavigate} accessibilityRole="button">
          <Ionicons name="navigate" size={20} color={colors.text} />
          <View style={{ flex: 1 }}>
            <Text style={styles.navBtnTitle}>
              {step === 'onTrip' ? 'Navigate to drop-off' : 'Navigate to pickup'}
            </Text>
            <Text style={styles.navBtnSub}>Opens Google Maps</Text>
          </View>
          <Ionicons name="open-outline" size={18} color={colors.textMuted} />
        </Pressable>
      )}

      {!completed && watchMode === 'foreground' ? (
        <Text style={styles.watchHint}>
          Tempu can only detect arrival while it is open. Allow location "all the time" in settings to track while you navigate.
        </Text>
      ) : null}

      <View style={styles.card}>
        <View style={styles.route}>
          <View style={styles.routeRow}>
            <View style={[styles.dot, { backgroundColor: colors.primary }]} />
            <Text style={styles.addr}>{trip.pickup?.address}</Text>
          </View>
          <View style={styles.routeLine} />
          <View style={styles.routeRow}>
            <View style={[styles.dot, { backgroundColor: colors.text }]} />
            <Text style={styles.addr}>{trip.dropoff?.address}</Text>
          </View>
        </View>
      </View>

      {completed ? (
        <View style={styles.doneBox}>
          <Ionicons name="checkmark-circle" size={48} color={colors.primary} />
          <Text style={styles.doneTitle}>You keep {rs(kept)}</Text>
          <Text style={styles.doneSub}>
            Fare {rs(fare)} · Tempu fee {rs(fee)} taken from your top-up
            {drivenKm ? `\n${kmLabel(drivenKm)} driven · ${rsPerKm(kept / drivenKm)}` : ''}
          </Text>
          <View style={{ alignSelf: 'stretch' }}>
            <TripRating
              title="Rate the rider"
              name={trip.userId?.name}
              about="rider"
              submit={(rating, comment, tags) => userApi.driverCreateReview({ tripId: trip._id, rating, comment, tags })}
              onDone={onFinish}
            />
          </View>
        </View>
      ) : (
        <Button
          label={advancing ? 'Updating…' : ACTION_LABEL[step] || 'Continue'}
          onPress={onAdvance}
          disabled={advancing}
          style={[{ marginTop: spacing.lg }, highlight && styles.actionHighlight]}
        />
      )}

      {!completed && step !== 'onTrip' ? (
        <Pressable style={styles.cancelRide} onPress={onCancel} accessibilityRole="button">
          <Ionicons name="close-circle-outline" size={18} color={colors.danger} />
          <Text style={styles.cancelRideText}>Cancel ride</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

// Slide-to-confirm control shown while offline: the driver drags the thumb to
// the far end to go online. Falls back to a spring-back if not dragged far enough.
const SLIDE_THUMB = 52;

function SlideToGoOnline({ onConfirm, disabled, resetSignal }) {
  const [trackW, setTrackW] = useState(0);
  const maxXRef = useRef(0);
  const x = useRef(new Animated.Value(0)).current;
  const confirmed = useRef(false);
  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;

  // Reset the thumb to the start (e.g. after a failed go-online attempt).
  useEffect(() => {
    confirmed.current = false;
    Animated.spring(x, { toValue: 0, useNativeDriver: false, bounciness: 0 }).start();
  }, [resetSignal, x]);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderMove: (_, g) => {
        const nx = Math.min(Math.max(0, g.dx), maxXRef.current);
        x.setValue(nx);
      },
      onPanResponderRelease: (_, g) => {
        const maxX = maxXRef.current;
        const nx = Math.min(Math.max(0, g.dx), maxX);
        if (maxX > 0 && nx >= maxX * 0.8 && !confirmed.current) {
          confirmed.current = true;
          Animated.timing(x, { toValue: maxX, duration: 120, useNativeDriver: false })
            .start(() => onConfirmRef.current?.());
        } else {
          Animated.spring(x, { toValue: 0, useNativeDriver: false, bounciness: 0 }).start();
        }
      },
    })
  ).current;

  const onLayout = (e) => {
    const w = e.nativeEvent.layout.width;
    setTrackW(w);
    maxXRef.current = Math.max(0, w - SLIDE_THUMB - 8);
  };

  return (
    <View style={[styles.slideTrack, disabled && { opacity: 0.6 }]} onLayout={onLayout}>
      <Animated.View style={[styles.slideFill, { width: Animated.add(x, SLIDE_THUMB + 4) }]} />
      <Text style={styles.slideLabel}>Slide to go online</Text>
      <Animated.View
        style={[styles.slideThumb, { transform: [{ translateX: x }] }]}
        {...(disabled ? {} : pan.panHandlers)}
      >
        <Ionicons name="chevron-forward" size={26} color="#fff" />
      </Animated.View>
    </View>
  );
}

// Offline illustration matched to the driver's vehicle type.
const OFFLINE_IMAGES = {
  tuktuk: require('../../assets/ev-tuktuk.png'),          // Tempu
  tuktuk_delivery: require('../../assets/ev-delivery.png'), // loader
  scooter: require('../../assets/ev-scooter.png'),
  bike: require('../../assets/ev-scooter.png'),           // two-wheeler → scooter image
  comfort: require('../../assets/ev-car.png'),
};
const DEFAULT_OFFLINE_IMAGE = require('../../assets/ev-tuktuk.png');

const VEHICLE_ICON = {
  bike: 'motorbike',
  scooter: 'moped-electric',
  tuktuk: 'rickshaw',
  tuktuk_delivery: 'truck-delivery-outline',
  comfort: 'car-side',
};

const VEHICLE_LABELS = {
  bike: 'Bike',
  scooter: 'Scooter',
  // Same names the rider sees on Home / Choose ride.
  tuktuk: 'Tempu',
  tuktuk_delivery: 'Delivery',
  comfort: 'Comfort',
};

// Shown when the top-up is below the minimum: drivers must top up to ride.
function TopupBanner({ feeInfo, onTopup }) {
  const pct = feePct(feeInfo);
  const min = Number(feeInfo?.minBalance ?? DEFAULT_MIN_TOPUP);
  return (
    <View style={styles.topupCard}>
      <Ionicons name="wallet-outline" size={20} color={colors.danger} />
      <View style={{ flex: 1 }}>
        <Text style={styles.blockTitle}>Top-up low: {rs(feeInfo?.topupBalance)}</Text>
        <Text style={styles.blockSub}>
          Keep at least {rs(min)} to ride.{pct > 0 ? ` Tempu takes ${pct}% of each fare from your top-up.` : ''}
        </Text>
      </View>
      {onTopup ? <Button label="Top up" size="sm" onPress={onTopup} /> : null}
    </View>
  );
}

export default function DriverHome({ flow, vehicleType, subscriptionDriver, onOpenDemand, onTopup }) {
  const { user } = useAuth();
  const [bidTrip, setBidTrip] = useState(null);
  // Only resolve an image once the vehicle type has loaded — avoids briefly
  // flashing the default (tuktuk) then switching to the real vehicle.
  const offlineImage = vehicleType ? (OFFLINE_IMAGES[vehicleType] || DEFAULT_OFFLINE_IMAGE) : null;

  const {
    online,
    togglingOnline,
    coords,
    toggleOnline,
    refreshNearby,
    nearbyTrips,
    loadingTrips,
    bidTripIds,
    error,
    feeInfo,
    placeBid,
    activeTrip,
    advancing,
    advanceTrip,
    finishActiveTrip,
    cancelActiveTrip,
    navigate,
    watchEvent,
    watchMode,
    atDropoff,
  } = flow;

  const [slideReset, setSlideReset] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => {
    setRefreshing(true);
    try { await refreshNearby?.(); } finally { setRefreshing(false); }
  };

  const onToggle = async (val) => {
    try {
      await toggleOnline(val);
    } catch (err) {
      Alert.alert('Status', err.message || 'Could not change status.');
    }
  };

  // Slide-to-go-online: go online, and snap the slider back if it fails.
  const onSlideConfirm = async () => {
    try {
      await toggleOnline(true);
    } catch (err) {
      notify('Could not go online', err.message || 'Please try again.');
      setSlideReset((n) => n + 1);
    }
  };

  // Cancellation block: while it lasts the driver can't go online.
  const [blockedUntil, setBlockedUntil] = useState(null);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (online || activeTrip) return undefined;
    let alive = true;
    userApi.getStanding()
      .then((r) => { if (alive) setBlockedUntil(r?.data?.driver?.cancel?.blockedUntil || null); })
      .catch(() => {});
    const id = setInterval(() => setTick((n) => n + 1), 30000);
    return () => { alive = false; clearInterval(id); };
  }, [online, activeTrip]);
  const lowTopup = !!feeInfo && Number(feeInfo.topupBalance || 0) < Number(feeInfo.minBalance ?? DEFAULT_MIN_TOPUP);
  const blockMins = blockedUntil ? Math.ceil((new Date(blockedUntil).getTime() - Date.now()) / 60000) : 0;

  // Driving an active trip takes over the whole screen
  if (activeTrip) {
    return (
      <View style={styles.root}>
        <View style={styles.header}>
          <Text style={styles.brand}>Active trip</Text>
        </View>
        <ActiveTrip
          trip={activeTrip}
          coords={coords}
          advancing={advancing}
          onAdvance={async () => {
            try { await advanceTrip(); }
            catch (err) { Alert.alert('Trip', err.message || 'Could not update.'); }
          }}
          onFinish={finishActiveTrip}
          onNavigate={() => navigate()}
          onCancel={() => {
            const go = async () => {
              try {
                const st = await cancelActiveTrip('Driver cancelled');
                if (st?.blocked) {
                  notify('Blocked for 30 min', `You cancelled ${st.recent} rides in 24 hours, so you can't take rides for 30 minutes.`);
                } else if (st) {
                  notify('Ride cancelled', `Cancellations in 24 h: ${st.recent} of ${st.limit}. At ${st.limit} you're blocked for 30 minutes.`);
                }
              } catch (err) {
                notify('Cancel ride', err.message || 'Could not cancel.');
              }
            };
            const msg = 'The customer will have to book again. 3 cancellations in 24 hours blocks you from rides for 30 minutes.';
            if (Platform.OS === 'web') {
              if (window.confirm(`Cancel this ride?\n\n${msg}`)) go();
            } else {
              Alert.alert('Cancel this ride?', msg, [
                { text: 'Keep ride', style: 'cancel' },
                { text: 'Cancel ride', style: 'destructive', onPress: go },
              ]);
            }
          }}
          watchEvent={watchEvent}
          watchMode={watchMode}
          atDropoff={atDropoff}
          feeInfo={feeInfo}
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View style={styles.headerCenter}>
          <Text style={styles.hi}>Hi, {user?.name?.split(' ')[0] || 'Driver'}</Text>
          {vehicleType && (
            <View style={styles.vehiclePill}>
              <MaterialCommunityIcons name={VEHICLE_ICON[vehicleType] || 'rickshaw'} size={14} color={colors.primary} />
              <Text style={styles.vehicleText}>{VEHICLE_LABELS[vehicleType] || vehicleType}</Text>
            </View>
          )}
        </View>
        {/* The toggle only appears once online — offline uses the slider below. */}
        {online && (
          <View style={styles.headerToggle}>
            <Text style={[styles.onlineLabel, { color: colors.success }]}>Online</Text>
            <Switch
              value={online}
              onValueChange={onToggle}
              disabled={togglingOnline}
              trackColor={{ true: colors.success, false: colors.border }}
              thumbColor="#fff"
              activeThumbColor="#fff"
            />
          </View>
        )}
      </View>

      {!online ? (
        <ScrollView
          contentContainerStyle={styles.emptyScroll}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        >
          <View style={styles.empty}>
            {offlineImage ? (
              <Image source={offlineImage} style={styles.carImg} resizeMode="contain" />
            ) : (
              <View style={styles.carImg} />
            )}
            <Text style={styles.emptyTitle}>You're offline</Text>
            <Text style={styles.emptySub}>
              Go online to start receiving nearby ride requests.
            </Text>
            {blockMins > 0 ? (
              <View style={styles.blockCard}>
                <Ionicons name="lock-closed" size={20} color={colors.danger} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.blockTitle}>Ride pause: {blockMins} min left</Text>
                  <Text style={styles.blockSub}>
                    You cancelled 3 rides in 24 hours. You can go online again after the pause.
                  </Text>
                </View>
              </View>
            ) : lowTopup ? (
              <TopupBanner feeInfo={feeInfo} onTopup={onTopup} />
            ) : (
              <SlideToGoOnline
                onConfirm={onSlideConfirm}
                disabled={togglingOnline}
                resetSignal={slideReset}
              />
            )}
          </View>
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        >
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {lowTopup ? <TopupBanner feeInfo={feeInfo} onTopup={onTopup} /> : null}
          {onOpenDemand ? <DemandHint onPress={onOpenDemand} /> : null}
          <Text style={styles.sectionTitle}>
            Ride requests {nearbyTrips.length ? `(${nearbyTrips.length})` : ''}
          </Text>
          {loadingTrips && nearbyTrips.length === 0 ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
          ) : nearbyTrips.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="search-outline" size={44} color={colors.textFaint} />
              <Text style={styles.emptySub}>
                No requests nearby yet. New ones appear here automatically.
              </Text>
            </View>
          ) : (
            nearbyTrips.map((trip) => (
              <RequestCard
                key={trip._id}
                trip={trip}
                alreadyBid={bidTripIds.includes(trip._id)}
                onBid={setBidTrip}
                onQuickBid={(id, amount) => placeBid(id, amount, null)}
                feeInfo={feeInfo}
                onTopup={onTopup}
              />
            ))
          )}
        </ScrollView>
      )}

      {bidTrip && (
        <BidModal
          trip={bidTrip}
          onClose={() => setBidTrip(null)}
          onSubmit={placeBid}
          feeInfo={feeInfo}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  // Greeting left, Online switch right — centring it left a dead gap on the left.
  headerCenter: { alignItems: 'flex-start', gap: 4 },
  hi: { ...type.h3, fontSize: 17, color: colors.text },
  vehiclePill: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: colors.primarySoft, borderRadius: radius.pill,
    paddingHorizontal: 10, paddingVertical: 3,
  },
  vehicleText: { ...type.caption, color: colors.primaryDark, fontFamily: fonts.bodyBold, textTransform: 'capitalize' },
  brand: { ...type.h2, color: colors.text },
  headerToggle: {
    position: 'absolute', right: spacing.xl, top: 0, bottom: 0,
    flexDirection: 'row', alignItems: 'center', gap: 8,
  },
  onlineToggle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  onlineLabel: { ...type.bodyBold, color: colors.textMuted },

  // Slide-to-go-online control
  slideTrack: {
    marginTop: spacing.xxl,
    width: '100%',
    maxWidth: 320,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  slideFill: {
    position: 'absolute',
    left: 0, top: 0, bottom: 0,
    backgroundColor: colors.primarySoft,
    borderRadius: 30,
  },
  slideLabel: { ...type.bodyBold, color: colors.primary, textAlign: 'center' },
  slideThumb: {
    position: 'absolute',
    left: 4, top: 4,
    width: SLIDE_THUMB, height: SLIDE_THUMB,
    borderRadius: SLIDE_THUMB / 2,
    backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center',
    ...shadow.card,
  },

  list: { padding: spacing.xl, paddingBottom: spacing.xxl },
  sectionTitle: { ...type.eyebrow, color: colors.textMuted, marginBottom: spacing.md },
  error: { color: colors.danger, marginBottom: spacing.md },

  emptyScroll: { flexGrow: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xxl, gap: spacing.sm },
  carImg: { width: 260, height: 180, marginBottom: spacing.sm },
  subImg: { width: 300, height: 165, borderRadius: radius.lg, marginBottom: spacing.sm },
  emptyTitle: { ...type.h3, color: colors.text, marginTop: spacing.sm },
  emptySub: { ...type.body, color: colors.textMuted, textAlign: 'center' },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg + 2,
    marginBottom: spacing.md,
    ...shadow.card,
  },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rider: { ...type.bodyBold, color: colors.text },
  offered: { ...type.h2, fontSize: 20, color: colors.primary },
  route: { marginTop: spacing.md },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  routeLine: { width: 1, height: 14, backgroundColor: colors.border, marginLeft: 4 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  addr: { ...type.body, color: colors.text, flex: 1 },
  cardFoot: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginTop: spacing.md,
  },
  vehicle: {
    ...type.caption, color: colors.textMuted, textTransform: 'capitalize',
    backgroundColor: colors.surfaceMuted, paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: radius.pill,
  },
  bidBtn: { paddingHorizontal: spacing.xl },
  bidPlaced: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  bidPlacedText: { ...type.caption, color: colors.primary, fontFamily: fonts.bodyBold },

  // Bid modal
  backdrop: { flex: 1, backgroundColor: 'rgba(26,23,20,0.4)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: spacing.xl,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  sheetTitle: { ...type.h2, color: colors.text },
  sheetSub: { ...type.body, color: colors.textMuted },
  sheetHint: { ...type.caption, color: colors.primaryDark },
  amountRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
  },
  npr: { ...type.bodyBold, color: colors.textMuted },
  amountInput: { flex: 1, minWidth: 0, ...type.h2, color: colors.primary, paddingVertical: spacing.md },
  msgInput: {
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md, ...type.body, color: colors.text,
  },

  // Active trip
  activeWrap: { padding: spacing.xl, paddingBottom: spacing.xxl },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.lg },
  statusPill: {
    alignSelf: 'flex-start', backgroundColor: colors.primarySoft,
    paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radius.pill,
  },
  autoNote: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted },
  watchBanner: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.warnSoft, borderRadius: radius.lg,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2, marginBottom: spacing.md,
  },
  watchBannerText: { flex: 1, fontFamily: fonts.bodySemibold, fontSize: 13, color: colors.text },
  navBtn: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.surface, borderRadius: radius.xl, borderWidth: 1,
    borderColor: colors.border, padding: spacing.lg, marginBottom: spacing.md,
  },
  navBtnTitle: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.text },
  navBtnSub: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, marginTop: 1 },
  watchHint: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, marginBottom: spacing.sm },
  actionHighlight: { backgroundColor: colors.success },
  statusPillText: { ...type.caption, color: colors.primaryDark, fontFamily: fonts.bodyBold, letterSpacing: 0.5 },
  riderCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.surface, borderRadius: radius.xl, borderWidth: 1,
    borderColor: colors.border, padding: spacing.lg, marginBottom: spacing.md,
  },
  riderAvatar: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft,
    alignItems: 'center', justifyContent: 'center',
  },
  riderInitial: { ...type.h3, color: colors.primaryDark },
  acceptPrice: {
    marginTop: spacing.md,
    paddingVertical: 13,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
    alignItems: 'center',
  },
  acceptPriceText: { ...type.bodyBold, color: '#ffffff' },
  offerLabel: { ...type.caption, color: colors.textMuted, marginTop: spacing.md, marginBottom: 6 },
  offerRow: { flexDirection: 'row', gap: 8 },
  offerChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
  },
  offerChipOn: { backgroundColor: colors.surfaceDark, borderColor: colors.surfaceDark },
  offerChipText: { ...type.bodyBold, color: colors.text },
  offerChipSub: { ...type.caption, fontSize: 11, color: colors.textMuted },
  perKmText: { ...type.caption, color: colors.textMuted },
  feeLine: { ...type.caption, color: colors.textMuted, marginTop: spacing.sm },
  topupNeed: { ...type.caption, color: colors.danger, flex: 1 },
  topupLink: { ...type.bodyBold, color: colors.primary },
  topupCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    alignSelf: 'stretch', marginBottom: spacing.md,
    padding: spacing.lg, borderRadius: radius.xl,
    backgroundColor: colors.dangerSoft,
  },
  earnPerKm: { ...type.caption, fontFamily: fonts.bodyBold, color: colors.text },
  distRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: spacing.md,
  },
  distItem: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
  },
  distValue: { ...type.bodyBold, color: colors.text },
  distLabel: { ...type.caption, fontSize: 11, color: colors.textMuted },
  otherAmount: { ...type.caption, color: colors.textMuted, textDecorationLine: 'underline' },
  blockCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    alignSelf: 'stretch',
    padding: spacing.lg, borderRadius: radius.xl,
    backgroundColor: colors.dangerSoft,
  },
  blockTitle: { ...type.bodyBold, color: colors.danger },
  blockSub: { ...type.caption, color: colors.text, marginTop: 2 },
  cancelRide: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    marginTop: spacing.md, paddingVertical: 10,
  },
  cancelRideText: { ...type.bodyBold, color: colors.danger },
  riderName: { ...type.bodyBold, color: colors.text },
  fare: { ...type.caption, color: colors.textMuted },
  payNote: { fontFamily: fonts.bodySemibold, fontSize: 13, color: colors.text, marginTop: 2 },
  payNoteWallet: { color: colors.success },
  callBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: colors.success,
    alignItems: 'center', justifyContent: 'center',
  },
  doneBox: { alignItems: 'center', marginTop: spacing.xl, gap: spacing.xs },
  doneTitle: { ...type.h1, color: colors.primary, marginTop: spacing.sm },
  doneSub: { ...type.body, color: colors.textMuted, textAlign: 'center' },
});
