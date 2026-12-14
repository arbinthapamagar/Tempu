import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { kmLabel, perKmLabel } from '../../utils/distance';
import { useEffect } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { FlagIcon, PinIcon } from '../../components/Icons';
import { Sheet } from '../../components/ui';
import { VEHICLE_TYPES } from './useRideFlow';
import { colors } from '../../theme';
import { fonts } from '../../theme/type';

const MIN_FARE = 50;
const fmtX = (m) => String(Math.round(m * 100) / 100);

// Short reasons for a higher fare, from the quote breakdown.
function fareReasons(m, surge) {
  const out = [];
  if (m?.night > 1) out.push({ key: 'night', icon: 'moon', text: `Night rate x${fmtX(m.night)}` });
  if (m?.weather?.multiplier > 1) {
    const label = m.weather.label && m.weather.label !== 'Normal' ? m.weather.label : 'Weather';
    out.push({ key: 'weather', icon: 'rainy', text: `${label} x${fmtX(m.weather.multiplier)}` });
  }
  const demand = m ? m.demand : surge;
  if (demand > 1) {
    const busy = m?.demandTier === 'massive' ? 'Very busy area' : 'Busy area';
    out.push({ key: 'demand', icon: 'flame', text: `${busy} x${fmtX(demand)}` });
  }
  return out;
}
const FARE_STEP = 20;

// Same photos as the Home service cards, so a ride looks the same everywhere.
const VEHICLE_PHOTO = {
  tuktuk: require('../../assets/ev-tuktuk.png'),
  scooter: require('../../assets/ev-scooter.png'),
  tuktuk_delivery: require('../../assets/ev-delivery.png'),
};

export default function OptionsSheet({
  pickup,
  destination,
  vehicleId,
  setVehicleId,
  offeredPrice,
  setOfferedPrice,
  standardFare = null,
  fares = {},
  fareError = '',
  surge = 1,
  multipliers = null,
  routeKm = null,
  onConfirm,
  loading = false,
  payment = 'cash',
  setPayment,
  walletBalance = 0,
}) {
  const vehicle = VEHICLE_TYPES.find((v) => v.id === vehicleId);
  const reasons = fareReasons(multipliers, surge);
  // Real fare for this route when the server quoted one, else the fixed default.
  const fareOf = (r) => fares?.[r.id] ?? r.baseFare;
  const suggested = vehicle ? fareOf(vehicle) : 0;
  const floor = standardFare && standardFare > 0 ? standardFare : MIN_FARE;
  const priceNum = Number(offeredPrice) || 0;
  const pickupReady = !!pickup && pickup.trim().length > 0;
  const destReady = !!destination && destination.trim().length > 0;
  // Wallet is charged by the backend when the trip completes; it refuses to
  // create a wallet trip the balance can't cover, so check that up front.
  const walletShort = payment === 'wallet' && walletBalance < priceNum;
  const canConfirm = priceNum >= floor && pickupReady && destReady && !walletShort;

  // When this route's fare arrives (or the vehicle changes), start the offer
  // at that fare; the rider can raise it with +. Never below it.
  useEffect(() => {
    if (standardFare) setOfferedPrice(String(standardFare));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [standardFare]);

  const selectVehicle = (id, baseFare) => {
    setVehicleId(id);
    setOfferedPrice(String(Math.max(baseFare, floor)));
  };

  return (
    // Capped lower than other tall sheets so the route on the map stays visible.
    <Sheet tall style={{ maxHeight: '70%' }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 8 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.title}>Choose ride</Text>
          {vehicle?.eta != null && (
            <View style={styles.avgChip}>
              <Text style={styles.avgChipText}>{vehicle.eta} min avg.</Text>
            </View>
          )}
        </View>

        {/* Route strip */}
        <View style={styles.routeStrip}>
          <PinIcon size={11} color={colors.primary} />
          <Text
            style={[styles.routeText, !pickupReady && styles.routeTextMissing]}
            numberOfLines={1}
          >
            {pickupReady ? pickup : 'Set pickup location'}
          </Text>
          <Text style={styles.routeArrow}>→</Text>
          <FlagIcon size={11} color={colors.text} />
          <Text style={styles.routeText} numberOfLines={1}>
            {destination}
          </Text>
        </View>

        {!pickupReady && (
          <Text style={styles.warn}>
            Pickup not detected - set it from the search screen to continue.
          </Text>
        )}

        {reasons.length ? (
          <View style={styles.surgeRow}>
            <Ionicons name={reasons[0].icon} size={15} color="#c2410c" />
            <Text style={styles.surgeText}>
              Fares are higher right now: {reasons.map((r) => r.text).join(' · ')}
              {multipliers?.capped ? ` (capped at x${fmtX(multipliers.combined)})` : ''}
            </Text>
          </View>
        ) : null}

        {routeKm ? (
          <View style={styles.tripKmRow}>
            <Ionicons name="navigate-outline" size={15} color={colors.textMuted} />
            <Text style={styles.tripKmText}>
              A to B: <Text style={styles.tripKmStrong}>{kmLabel(routeKm)}</Text>
            </Text>
          </View>
        ) : null}

        {/* Vehicle list */}
        <View style={styles.rideList}>
          {VEHICLE_TYPES.map((r, i) => {
            const selected = r.id === vehicleId;
            const current = Number(offeredPrice) || fareOf(r);
            const bump = (delta) =>
              setOfferedPrice(String(Math.max(floor, current + delta)));
            const photo = VEHICLE_PHOTO[r.id];
            return (
              <View
                key={r.id}
                style={[styles.rideCard, selected && styles.rideCardSelected]}
              >
                <Pressable
                  onPress={() => selectVehicle(r.id, fareOf(r))}
                  style={styles.rideRow}
                >
                  <View style={styles.rideArt}>
                    {photo ? (
                      <Image source={photo} style={styles.ridePhoto} resizeMode="contain" />
                    ) : (
                      <MaterialCommunityIcons name="car" size={30} color={colors.primary} />
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rideName, selected && styles.textOnDark]}>
                      {r.name}
                    </Text>
                    <Text
                      style={[styles.rideNote, selected && styles.subOnDark]}
                      numberOfLines={1}
                    >
                      {r.eta} min away • {r.note}
                    </Text>
                  </View>
                  <View style={styles.rideRight}>
                    <Text style={[styles.ridePrice, selected && styles.textOnDark]}>
                      {/* The suggested fare; the rider's own offer is the stepper below. */}
                      Rs {selected ? Math.max(fareOf(r), floor) : fareOf(r)}
                    </Text>
                    {routeKm ? (
                      <Text style={[styles.perKm, selected && styles.subOnDark]}>
                        {perKmLabel(selected ? Math.max(fareOf(r), floor) : fareOf(r), routeKm)}
                      </Text>
                    ) : null}
                    {selected && (
                      <Text
                        style={[styles.recommended, selected && styles.recommendedOnDark]}
                      >
                        Suggested
                      </Text>
                    )}
                  </View>
                </Pressable>

                {selected && (
                  <View style={styles.fareAdjust}>
                    <Pressable style={styles.fareBtn} onPress={() => bump(-FARE_STEP)} hitSlop={4}>
                      <Ionicons name="remove" size={20} color="#ffffff" />
                    </Pressable>
                    <View style={styles.fareCenter}>
                      <Text style={styles.fareLabel}>Your offer</Text>
                      <Text style={styles.fareValue}>Rs {current}</Text>
                      {routeKm ? (
                        <Text style={styles.farePerKm}>
                          {perKmLabel(current, routeKm)} · {kmLabel(routeKm)}
                        </Text>
                      ) : null}
                    </View>
                    <Pressable style={styles.fareBtn} onPress={() => bump(FARE_STEP)} hitSlop={4}>
                      <Ionicons name="add" size={20} color="#ffffff" />
                    </Pressable>
                  </View>
                )}
              </View>
            );
          })}
        </View>

        {/* Payment: cash to the driver, or the Tempu wallet */}
        <Text style={styles.payHeading}>Payment</Text>
        <View style={styles.payBar}>
          {[
            { id: 'cash', icon: 'cash-outline', label: 'Cash' },
            { id: 'wallet', icon: 'wallet-outline', label: `Wallet · Rs ${Math.floor(walletBalance)}` },
          ].map((m, i) => {
            const on = payment === m.id;
            return (
              <Pressable
                key={m.id}
                onPress={() => setPayment?.(m.id)}
                style={[styles.payOption, i > 0 && styles.payOptionDivider, on && styles.payOptionOn]}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
              >
                <Ionicons name={m.icon} size={18} color={on ? colors.text : colors.textMuted} />
                <Text style={[styles.payText, !on && styles.payTextOff]} numberOfLines={1}>{m.label}</Text>
              </Pressable>
            );
          })}
        </View>
        {walletShort ? (
          <Text style={styles.payWarn}>
            Not enough in your wallet for Rs {priceNum}. Top up from Account, or pay cash.
          </Text>
        ) : null}

        {fareError ? <Text style={styles.payWarn}>{fareError}</Text> : null}

        {/* Bidding hint */}
        <View style={styles.hintRow}>
          <Ionicons name="pricetags-outline" size={15} color={colors.textMuted} />
          <Text style={styles.hint}>
            {standardFare
              ? `Standard fare is Rs ${standardFare}. Offer this or more - drivers bid and you pick the best one.`
              : 'Drivers bid on your offer. You pick the best one.'}
          </Text>
        </View>
      </ScrollView>

      {/* CTA */}
      <Pressable
        onPress={onConfirm}
        disabled={!canConfirm || loading}
        style={({ pressed }) => [
          styles.cta,
          pressed && !loading && styles.ctaPressed,
          (!canConfirm || loading) && styles.ctaDisabled,
        ]}
      >
        <Text style={styles.ctaText}>
          {loading
            ? 'Creating trip…'
            : `Request ${vehicle?.name} for Rs ${priceNum || suggested}`}
        </Text>
      </Pressable>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  title: { fontFamily: fonts.display, fontSize: 24, color: colors.primary },
  avgChip: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: colors.surfaceMuted,
  },
  avgChipText: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted },

  routeStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
  },
  routeText: { flex: 1, fontFamily: fonts.body, fontSize: 13, color: colors.text },
  routeTextMissing: { color: colors.danger, fontStyle: 'italic' },
  routeArrow: { color: colors.textMuted, fontSize: 14, fontFamily: fonts.bodyBold },
  warn: {
    fontFamily: fonts.bodySemibold,
    color: colors.danger,
    fontSize: 12,
    marginTop: 8,
  },

  rideList: { gap: 12, marginTop: 20 },
  rideCard: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  rideCardSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  rideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  rideArt: {
    width: 60,
    height: 46,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ridePhoto: { width: 56, height: 40 },
  rideName: { fontFamily: fonts.bodyBold, fontSize: 16, color: colors.text },
  rideNote: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted, marginTop: 2 },
  rideRight: { alignItems: 'flex-end' },
  tripKmRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  tripKmText: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted },
  tripKmStrong: { fontFamily: fonts.bodyBold, color: colors.text },
  perKm: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, marginTop: 2 },
  farePerKm: { fontFamily: fonts.body, fontSize: 12, color: 'rgba(255,255,255,0.75)', marginTop: 2 },
  ridePrice: { fontFamily: fonts.bodyBold, fontSize: 18, color: colors.text },
  recommended: {
    fontFamily: fonts.bodySemibold,
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
  },
  recommendedOnDark: { color: 'rgba(255,255,255,0.7)' },
  textOnDark: { color: '#ffffff' },
  subOnDark: { color: 'rgba(255,255,255,0.7)' },

  fareAdjust: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginHorizontal: 16,
    marginBottom: 16,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
  },
  fareBtn: {
    width: 40,
    height: 40,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fareCenter: { alignItems: 'center' },
  fareLabel: {
    fontFamily: fonts.bodySemibold,
    fontSize: 12,
    color: 'rgba(255,255,255,0.7)',
  },
  fareValue: {
    fontFamily: fonts.bodyBold,
    fontSize: 22,
    color: '#ffffff',
    marginTop: 2,
  },

  payHeading: { fontFamily: fonts.bodySemibold, fontSize: 13, color: colors.textMuted, marginTop: 20, marginBottom: 8 },
  payBar: {
    flexDirection: 'row',
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  payOption: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 12 },
  payOptionDivider: { borderLeftWidth: 1, borderLeftColor: colors.border },
  payOptionOn: { backgroundColor: colors.surfaceMuted },
  payText: { flexShrink: 1, fontFamily: fonts.bodySemibold, fontSize: 14, color: colors.text },
  payTextOff: { fontFamily: fonts.body, color: colors.textMuted },
  surgeRow: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    marginTop: 10, padding: 10, borderRadius: 10,
    backgroundColor: '#fff4ec',
  },
  surgeText: { flex: 1, fontFamily: fonts.bodySemibold, fontSize: 12, color: '#9a3412' },
  payWarn: { fontFamily: fonts.body, fontSize: 12, color: colors.danger, marginTop: 6 },

  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16, paddingHorizontal: 4 },
  hint: { flex: 1, fontFamily: fonts.body, color: colors.textMuted, fontSize: 12, lineHeight: 17 },

  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 60,
    borderRadius: 12,
    backgroundColor: colors.primary,
    marginTop: 16,
  },
  ctaPressed: { backgroundColor: colors.primaryDark, transform: [{ scale: 0.98 }] },
  ctaDisabled: { opacity: 0.5 },
  ctaText: { fontFamily: fonts.bodyBold, fontSize: 16, color: '#ffffff' },
});
