import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { kmLabel, perKmLabel } from '../../utils/distance';
import { metersBetween } from '../../utils/geo';
import { useEffect } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { FlagIcon } from '../../components/Icons';
import { Sheet } from '../../components/ui';
import { VEHICLE_TYPES } from './useRideFlow';
import { colors } from '../../theme';
import { fonts, type } from '../../theme/type';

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

// One place on the route: name (tap to search again) + map-pin button to
// change it on the map. Shows an inline note when it isn't on the map yet.
function PlaceRow({ kind, text, missing, onSearch, onMap }) {
  const isPickup = kind === 'pickup';
  const label = isPickup ? 'Set pickup on map' : 'Set destination on map';
  return (
    <View>
      <View style={styles.placeRow}>
        <View style={styles.placeIcon}>
          {isPickup ? <View style={styles.pickupDot} /> : <FlagIcon size={13} color={colors.text} />}
        </View>
        <Pressable style={{ flex: 1 }} onPress={onSearch} accessibilityRole="button"
          accessibilityLabel={isPickup ? 'Change pickup' : 'Change destination'}>
          <Text style={styles.placeKicker}>{isPickup ? 'Pickup' : 'Destination'}</Text>
          <Text style={[styles.placeText, !text && styles.routeTextMissing]} numberOfLines={2}>
            {text || (isPickup ? 'Set pickup location' : 'Set destination')}
          </Text>
        </Pressable>
        <Pressable style={styles.placePin} onPress={onMap} hitSlop={6}
          accessibilityRole="button" accessibilityLabel={label}>
          <Ionicons name="location-outline" size={18} color={colors.text} />
        </Pressable>
      </View>
      {missing ? (
        <View style={styles.missingRow}>
          <Text style={styles.missingText}>We couldn't find this place on the map — set it on the map</Text>
          <Pressable style={styles.missingBtn} onPress={onMap} accessibilityRole="button" accessibilityLabel={label}>
            <Ionicons name="location" size={14} color={colors.danger} />
            <Text style={styles.missingBtnText}>Set on map</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

export default function OptionsSheet({
  pickup,
  destination,
  pickupCoords = null,
  destCoords = null,
  vehicleId,
  setVehicleId,
  offeredPrice,
  setOfferedPrice,
  standardFare = null,
  fares = {},
  quotes = {},
  fareErrors = {},
  faresLoading = false,
  fareError = '',
  placeMissing = {},
  resolvingPlaces = false,
  onMapPickup,
  onMapDest,
  onSearchPickup,
  onSearchDest,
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
  // Only real quotes for this route; no fixed fallback prices.
  const fareOf = (r) => fares?.[r.id] ?? null;
  const fair = standardFare && standardFare > 0 ? standardFare : null;
  const priceNum = Number(offeredPrice) || 0;
  const offer = fair ? Math.max(priceNum, fair) : null;
  const pickupReady = !!pickup && pickup.trim().length > 0;
  const destReady = !!destination && destination.trim().length > 0;

  // Straight distance between the two points; under 300 m can't be booked.
  const straightM = pickupCoords && destCoords ? metersBetween(pickupCoords, destCoords) : null;
  const samePlace = straightM != null && straightM < 50;
  const tooShort = straightM != null && straightM < 300;

  const quote = quotes?.[vehicleId] || Object.values(quotes || {})[0] || null;
  const km = quote?.distanceKm ?? routeKm;
  const perKmRate = quote?.fairPerKm ?? 10;
  const kmText = km ? `${Math.max(Number(km), 1).toFixed(1)} km` : '';

  // Wallet is charged by the backend when the trip completes; it refuses to
  // create a wallet trip the balance can't cover, so check that up front.
  const walletShort = payment === 'wallet' && offer != null && walletBalance < offer;
  const canConfirm = !!fair && offer >= fair && pickupReady && destReady &&
    !!pickupCoords && !!destCoords && !tooShort && !walletShort;

  // When this route's fare arrives (or the vehicle changes), start the offer
  // at that fare; the rider can raise it with +. Never below it.
  useEffect(() => {
    if (standardFare) setOfferedPrice(String(standardFare));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [standardFare]);

  const selectVehicle = (id) => {
    setVehicleId(id);
    setOfferedPrice(fares?.[id] != null ? String(fares[id]) : '');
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

        {/* Pickup and destination, each changeable on the map */}
        <View style={styles.placeCard}>
          <PlaceRow kind="pickup" text={pickupReady ? pickup : ''} missing={placeMissing.pickup}
            onSearch={onSearchPickup} onMap={onMapPickup} />
          <View style={styles.placeDivider} />
          <PlaceRow kind="dest" text={destReady ? destination : ''} missing={placeMissing.dest}
            onSearch={onSearchDest} onMap={onMapDest} />
        </View>

        {resolvingPlaces ? (
          <View style={styles.tripKmRow}>
            <ActivityIndicator size="small" color={colors.textMuted} />
            <Text style={styles.tripKmText}>Finding the places on the map…</Text>
          </View>
        ) : null}

        {/* Same place / too short: block the request until a place changes */}
        {tooShort ? (
          <View style={[styles.closeCard, samePlace && styles.closeCardStrong]}>
            <View style={styles.closeHead}>
              <Ionicons name="warning" size={18} color={samePlace ? colors.danger : colors.warn} />
              <Text style={[styles.closeTitle, samePlace && styles.closeTitleStrong]}>
                {samePlace ? 'Pickup and destination are in the same place' : `Very short trip (${Math.round(straightM)} m)`}
              </Text>
            </View>
            <Text style={[styles.closeText, samePlace && styles.closeTextStrong]}>
              {samePlace
                ? `They're only ${Math.round(straightM)} m apart. Are you sure both locations are right?`
                : 'Rides must be over 300 m — check the locations.'}
            </Text>
            <View style={styles.closeBtns}>
              <Pressable style={styles.closeBtn} onPress={onMapPickup} accessibilityRole="button">
                <Ionicons name="location-outline" size={15} color={colors.text} />
                <Text style={styles.closeBtnText}>Change pickup</Text>
              </Pressable>
              <Pressable style={styles.closeBtn} onPress={onMapDest} accessibilityRole="button">
                <Ionicons name="flag-outline" size={15} color={colors.text} />
                <Text style={styles.closeBtnText}>Change destination</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {reasons.length ? (
          <View style={styles.surgeRow}>
            <Ionicons name={reasons[0].icon} size={15} color={colors.warn} />
            <Text style={styles.surgeText}>
              Fares are higher right now: {reasons.map((r) => r.text).join(' · ')}
              {multipliers?.capped ? ` (capped at x${fmtX(multipliers.combined)})` : ''}
            </Text>
          </View>
        ) : null}

        {km && !tooShort ? (
          <View style={styles.tripKmRow}>
            <Ionicons name="navigate-outline" size={15} color={colors.textMuted} />
            <Text style={styles.tripKmText}>
              A to B:{' '}
              <Text style={styles.tripKmStrong}>
                {quote?.distanceSource === 'estimate' ? `about ${kmLabel(km)}` : `${kmLabel(km)} by road`}
              </Text>
            </Text>
          </View>
        ) : null}

        {/* Vehicle list */}
        <View style={styles.rideList}>
          {VEHICLE_TYPES.map((r) => {
            const selected = r.id === vehicleId;
            const price = fareOf(r);
            const err = fareErrors?.[r.id];
            const bump = (delta) =>
              setOfferedPrice(String(Math.max(fair, offer + delta)));
            const atFloor = offer != null && offer <= fair;
            const photo = VEHICLE_PHOTO[r.id];
            return (
              <View
                key={r.id}
                style={[styles.rideCard, selected && styles.rideCardSelected]}
              >
                <Pressable
                  onPress={() => selectVehicle(r.id)}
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
                    {/* This vehicle's fair price for the route */}
                    {price != null ? (
                      <Text style={[styles.ridePrice, selected && styles.ridePriceOnDark]}>
                        Rs {price}
                      </Text>
                    ) : faresLoading ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <Text style={[styles.ridePrice, styles.ridePriceNone, selected && styles.subOnDark]}>—</Text>
                    )}
                    {price != null && km ? (
                      <Text style={[styles.perKm, selected && styles.subOnDark]}>
                        {perKmLabel(price, km)}
                      </Text>
                    ) : null}
                    {selected && price != null && (
                      <Text
                        style={[styles.recommended, selected && styles.recommendedOnDark]}
                      >
                        Fair price
                      </Text>
                    )}
                  </View>
                </Pressable>

                {selected && err && !faresLoading ? (
                  <Text style={styles.rideErr}>{err}</Text>
                ) : null}

                {selected && fair ? (
                  <View style={styles.fareAdjust}>
                    <Pressable
                      style={[styles.fareBtn, atFloor && styles.fareBtnOff]}
                      onPress={() => bump(-FARE_STEP)}
                      disabled={atFloor}
                      hitSlop={4}
                      accessibilityLabel="Lower offer"
                    >
                      <Ionicons name="remove" size={20} color="#ffffff" />
                    </Pressable>
                    <View style={styles.fareCenter}>
                      <Text style={styles.fareLabel}>Your offer</Text>
                      <Text style={styles.fareValue}>Rs {offer}</Text>
                      {km ? (
                        <Text style={styles.farePerKm}>
                          {perKmLabel(offer, km)} · {kmLabel(km)}
                        </Text>
                      ) : null}
                    </View>
                    <Pressable style={styles.fareBtn} onPress={() => bump(FARE_STEP)} hitSlop={4} accessibilityLabel="Raise offer">
                      <Ionicons name="add" size={20} color="#ffffff" />
                    </Pressable>
                  </View>
                ) : null}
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
                <Ionicons name={m.icon} size={18} color={on ? colors.primary : colors.textMuted} />
                <Text style={[styles.payText, !on && styles.payTextOff]} numberOfLines={1}>{m.label}</Text>
              </Pressable>
            );
          })}
        </View>
        {walletShort ? (
          <Text style={styles.payWarn}>
            Not enough in your wallet for Rs {offer}. Top up from Account, or pay cash.
          </Text>
        ) : null}

        {fareError ? <Text style={styles.payWarn}>{fareError}</Text> : null}

        {/* Fair price hint */}
        <View style={styles.hintRow}>
          <Ionicons name="pricetags-outline" size={15} color={colors.textMuted} />
          <Text style={styles.hint}>
            {fair
              ? `Fair price Rs ${fair} (Rs ${perKmRate}/km × ${kmText}${multipliers?.combined > 1 ? ', plus extras above' : ''}). You can offer more, not less.`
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
            : fair
              ? `Request ${vehicle?.name} for Rs ${offer}`
              : faresLoading || resolvingPlaces
                ? 'Getting price…'
                : `Request ${vehicle?.name}`}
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
  title: { fontFamily: fonts.display, fontSize: 24, color: colors.text, letterSpacing: -0.4 },
  avgChip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: colors.surfaceMuted,
  },
  avgChipText: { fontFamily: fonts.bodySemibold, fontSize: 12, color: colors.textMuted },

  routeTextMissing: { color: colors.danger, fontStyle: 'italic' },

  placeCard: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  placeIcon: { width: 16, alignItems: 'center' },
  pickupDot: {
    width: 10, height: 10, borderRadius: 5,
    backgroundColor: colors.success,
  },
  placeKicker: { fontFamily: fonts.bodySemibold, fontSize: 11, color: colors.textMuted },
  placeText: { fontFamily: fonts.body, fontSize: 14, color: colors.text, marginTop: 1 },
  placePin: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center',
  },
  placeDivider: { height: 1, backgroundColor: colors.border, marginLeft: 26 },
  missingRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginLeft: 26, marginBottom: 8,
  },
  missingText: { flex: 1, fontFamily: fonts.bodySemibold, fontSize: 12, color: colors.danger },
  missingBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999,
    backgroundColor: colors.dangerSoft,
  },
  missingBtnText: { fontFamily: fonts.bodyBold, fontSize: 12, color: colors.danger },

  closeCard: {
    marginTop: 12, padding: 14, borderRadius: 14,
    backgroundColor: colors.warnSoft,
  },
  closeCardStrong: { backgroundColor: colors.dangerSoft },
  closeHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  closeTitle: { flex: 1, fontFamily: fonts.bodyBold, fontSize: 14, color: colors.warn },
  closeTitleStrong: { color: colors.danger },
  closeText: { fontFamily: fonts.body, fontSize: 13, color: colors.warn, marginTop: 4 },
  closeTextStrong: { color: colors.danger },
  closeBtns: { flexDirection: 'row', gap: 8, marginTop: 10 },
  closeBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 10, borderRadius: 12,
    backgroundColor: colors.surface,
  },
  closeBtnText: { fontFamily: fonts.bodySemibold, fontSize: 13, color: colors.text },

  rideList: { gap: 10, marginTop: 16 },
  rideCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  // Selected ride: charcoal card, price in orange.
  rideCardSelected: {
    backgroundColor: colors.surfaceDark,
    borderColor: colors.surfaceDark,
  },
  rideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  rideArt: {
    width: 60,
    height: 46,
    borderRadius: 10,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ridePhoto: { width: 56, height: 40 },
  rideName: { fontFamily: fonts.bodyBold, fontSize: 16, color: colors.text },
  rideNote: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted, marginTop: 2 },
  rideRight: { alignItems: 'flex-end' },
  tripKmRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12, paddingHorizontal: 4 },
  tripKmText: { fontFamily: fonts.body, fontSize: 13, color: colors.textMuted },
  tripKmStrong: { fontFamily: fonts.bodyBold, color: colors.text },
  perKm: { fontFamily: fonts.body, fontSize: 12, color: colors.textMuted, marginTop: 2 },
  farePerKm: { fontFamily: fonts.body, fontSize: 12, color: 'rgba(255,255,255,0.75)', marginTop: 2 },
  ridePrice: { fontFamily: fonts.bodyBold, fontSize: 18, color: colors.primary },
  ridePriceOnDark: { color: colors.primary },
  ridePriceNone: { color: colors.textMuted },
  rideErr: {
    fontFamily: fonts.body, fontSize: 12, color: colors.danger,
    paddingHorizontal: 16, paddingBottom: 10,
  },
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
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  fareBtn: {
    width: 40,
    height: 40,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fareBtnOff: { opacity: 0.35 },
  fareCenter: { alignItems: 'center' },
  fareLabel: {
    fontFamily: fonts.bodySemibold,
    fontSize: 12,
    color: 'rgba(255,255,255,0.7)',
  },
  fareValue: {
    fontFamily: fonts.bodyBold,
    fontSize: 26,
    color: colors.primary,
    marginTop: 2,
  },

  payHeading: { ...type.eyebrow, color: colors.textMuted, marginTop: 24, marginBottom: 10 },
  payBar: {
    flexDirection: 'row',
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  payOption: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 14 },
  payOptionDivider: { borderLeftWidth: 1, borderLeftColor: colors.border },
  payOptionOn: { backgroundColor: colors.primarySoft },
  payText: { flexShrink: 1, fontFamily: fonts.bodySemibold, fontSize: 14, color: colors.text },
  payTextOff: { fontFamily: fonts.body, color: colors.textMuted },
  surgeRow: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    marginTop: 12, padding: 12, borderRadius: 12,
    backgroundColor: colors.warnSoft,
  },
  surgeText: { flex: 1, fontFamily: fonts.bodySemibold, fontSize: 12, color: colors.warn },
  payWarn: { fontFamily: fonts.body, fontSize: 12, color: colors.danger, marginTop: 6 },

  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16, paddingHorizontal: 4 },
  hint: { flex: 1, fontFamily: fonts.body, color: colors.textMuted, fontSize: 12, lineHeight: 17 },

  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 56,
    borderRadius: 14,
    backgroundColor: colors.primary,
    marginTop: 16,
  },
  ctaPressed: { backgroundColor: colors.primaryDark, transform: [{ scale: 0.98 }] },
  ctaDisabled: { opacity: 0.5 },
  ctaText: { fontFamily: fonts.bodyBold, fontSize: 16, color: '#ffffff' },
});
