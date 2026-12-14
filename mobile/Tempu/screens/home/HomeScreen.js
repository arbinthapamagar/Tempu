import { notify } from '../../utils/notify';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import MapPicker from '../../components/MapPicker';
import { colors, shadow } from '../../theme';
import ActiveTripSheet from './ActiveTripSheet';
import BiddingSheet from './BiddingSheet';
import HomeView from './HomeView';
import Map from './Map';
import OptionsSheet from './OptionsSheet';
import SearchSheet from './SearchSheet';
import useRideFlow, { VEHICLE_TYPES } from './useRideFlow';
import { fromMapPoint } from '../../utils/placeCoords';
import useBackHandler from '../../utils/useBackHandler';
import { useAuth } from '../../context/AuthContext';
import { fonts } from '../../theme/type';

export default function HomeScreen({ onOpenSubscription, onAddPlace, onStepChange }) {
  const flow = useRideFlow();

  // Lets the shell hide its app bar on steps that bring their own header.
  useEffect(() => {
    onStepChange?.(flow.step);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow.step]);
  const { user, refreshUser } = useAuth();

  // Fresh wallet balance when choosing how to pay, and after a trip ends
  // (a wallet trip is charged on completion).
  useEffect(() => {
    if (flow.step === 'options' || flow.step === 'home') refreshUser?.().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow.step]);
  const {
    step,
    pickup,
    setPickup,
    pickupCoords,
    setPickupCoords,
    destination,
    setDestination,
    destCoords,
    setDestCoords,
    vehicleId,
    setVehicleId,
    offeredPrice,
    setOfferedPrice,
    payment,
    acceptedBid,
    tripStatus,
    standardFare,
    setStep,
    goBack,
    reset,
    requestRide,
    acceptBid,
    bids,
    creatingTrip,
    tripError,
    tripId,
    activeTrip,
    cancelActive,
  } = flow;

  const onCancelActive = () => {
    const go = () => cancelActive()
      .then((st) => {
        if (st?.blocked) {
          notify('Booking paused for 30 min', `You cancelled ${st.recent} rides in 24 hours after a driver accepted.`);
        } else if (st?.recent) {
          notify('Ride cancelled', `Cancellations in 24 h: ${st.recent} of ${st.limit}. At ${st.limit} you can't book for 30 minutes.`);
        }
      })
      .catch((err) => Alert.alert('Could not cancel', err?.message || 'Please try again.'));
    const msg = 'Your driver is already on the way. 3 cancellations in 24 hours pauses booking for 30 minutes.';
    if (Platform.OS === 'web') {
      if (window.confirm(`Cancel this ride?\n\n${msg}`)) go();
    } else {
      Alert.alert('Cancel this ride?', msg, [
        { text: 'Keep ride', style: 'cancel' },
        { text: 'Cancel ride', style: 'destructive', onPress: go },
      ]);
    }
  };

  const [mapTarget, setMapTarget] = useState('dest');
  // Step the map pick returns to: 'search', or 'options' when changing a place there.
  const [mapReturn, setMapReturn] = useState('search');
  const [searchField, setSearchField] = useState('dest');

  // Hardware back retraces the booking flow (bidding → options → search → home).
  // Deliberately excludes 'active': backing out of a live trip should be a
  // conscious tap on the sheet, not a stray back press.
  useBackHandler(() => {
    if (step === 'home' || step === 'active') return false;
    if (step === 'map-pick') { setStep(mapReturn); return true; }
    goBack();
    return true;
  });

  // No price here: the offer starts at the route's fair price once quoted.
  const goToOptions = (dest, coords = null) => {
    setDestination(dest, coords || undefined); // no coords → resolved on options
    setVehicleId('tuktuk');
    setOfferedPrice('');
    setStep('options');
  };

  const openMapFor = (target) => {
    setMapTarget(target);
    setMapReturn(step === 'options' ? 'options' : 'search');
    setStep('map-pick');
  };

  const openSearchFor = (field) => {
    setSearchField(field);
    setStep('search');
  };

  if (step === 'home') {
    return (
      <HomeView
        onTapSearch={() => openSearchFor('dest')}
        onPickSaved={goToOptions}
        onSubscribe={onOpenSubscription}
        onAddPlace={onAddPlace}
      />
    );
  }

  const vehicle = VEHICLE_TYPES.find((v) => v.id === vehicleId);

  // Extract driver info from the accepted bid's populated driverId field
  // The live trip (polled) has the populated driver incl. phone + location;
  // the bid snapshot is the fallback until the first poll lands.
  const liveDriver = activeTrip?.driverId && typeof activeTrip.driverId === 'object' ? activeTrip.driverId : null;
  const acceptedDriver = acceptedBid?.driverId
    ? {
        name: acceptedBid.driverId.userId?.name || 'Driver',
        vehicleType: acceptedBid.driverId.vehicleType || 'tuktuk',
        vehicleColor: acceptedBid.driverId.vehicleColor || '',
        vehicleModel: acceptedBid.driverId.vehicleModel || '',
        vehiclePlate: acceptedBid.driverId.vehiclePlate || '',
        rating: acceptedBid.driverId.rating ?? 0,
        eta: 5,
        phone: liveDriver?.userId?.phone || acceptedBid.driverId.userId?.phone,
      }
    : null;

  // Driver's live position from the accepted bid (GeoJSON [lng, lat]), if the
  // populated driver carries one — shown as a moving car pin during the trip.
  const driverLoc =
    liveDriver?.currentLocation?.coordinates ||
    acceptedBid?.driverId?.currentLocation?.coordinates ||
    acceptedBid?.driverId?.location?.coordinates;
  const driverCoords = Array.isArray(driverLoc) && driverLoc.length === 2
    ? { lat: driverLoc[1], lng: driverLoc[0] }
    : null;

  return (
    <View style={styles.root}>
      <Map step={step} pickupCoords={pickupCoords} destCoords={destCoords} driverCoords={driverCoords} />

      {/* The search sheet has its own header + back button; drawing this one
          too stacked two back buttons on top of its title. */}
      {step !== 'active' && step !== 'search' && (
        <View style={styles.topBar}>
          <Pressable style={styles.backBtn} onPress={goBack} hitSlop={8}>
            <Ionicons name="chevron-back" size={20} color={colors.text} />
          </Pressable>
        </View>
      )}

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.sheetWrap}
      >
        {step === 'search' && (
          <SearchSheet
            pickup={pickup}
            setPickup={setPickup}
            setPickupCoords={setPickupCoords}
            pickupCoords={pickupCoords}
            destination={destination}
            setDestination={setDestination}
            onPick={goToOptions}
            onBack={goBack}
            onSubmit={() => destination.trim() && goToOptions(destination)}
            onPickPickupOnMap={() => openMapFor('pickup')}
            onPickDestOnMap={() => openMapFor('dest')}
            initialField={searchField}
          />
        )}

        <MapPicker
          visible={step === 'map-pick'}
          title={mapTarget === 'pickup' ? 'Pickup' : 'Drop-off'}
          initialCoords={mapTarget === 'pickup' ? pickupCoords : destCoords}
          nearCoords={mapTarget === 'dest' ? pickupCoords : null}
          onCancel={() => setStep(mapReturn)}
          onConfirm={({ address, coords }) => {
            const c = fromMapPoint(coords); // picker gives {latitude, longitude}
            if (mapTarget === 'pickup') {
              setPickup(address, c);
              setStep(mapReturn);
            } else if (mapReturn === 'options') {
              setDestination(address, c);
              setStep('options');
            } else {
              goToOptions(address, c);
            }
          }}
        />

        {step === 'options' && (
          <>
            {tripError ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>{tripError}</Text>
              </View>
            ) : null}
            <OptionsSheet
              pickup={pickup}
              destination={destination}
              pickupCoords={pickupCoords}
              destCoords={destCoords}
              quotes={flow.quotes}
              fareErrors={flow.fareErrors}
              faresLoading={flow.faresLoading}
              placeMissing={flow.placeMissing}
              resolvingPlaces={flow.resolvingPlaces}
              onMapPickup={() => openMapFor('pickup')}
              onMapDest={() => openMapFor('dest')}
              onSearchPickup={() => openSearchFor('pickup')}
              onSearchDest={() => openSearchFor('dest')}
              vehicleId={vehicleId}
              setVehicleId={setVehicleId}
              offeredPrice={offeredPrice}
              setOfferedPrice={setOfferedPrice}
              standardFare={standardFare}
              fares={flow.fares}
              fareError={flow.fareError}
              surge={flow.surge}
              multipliers={flow.fareMultipliers}
              routeKm={flow.routeKm}
              onConfirm={requestRide}
              loading={creatingTrip}
              payment={payment}
              setPayment={flow.setPayment}
              walletBalance={user?.walletBalance ?? 0}
            />
          </>
        )}

        {step === 'bidding' && (
          <BiddingSheet
            vehicle={vehicle}
            offeredPrice={Number(offeredPrice)}
            bids={bids}
            routeKm={flow.routeKm}
            onAccept={acceptBid}
            onCancel={goBack}
            timeoutSeconds={flow.biddingSeconds}
          />
        )}

        {step === 'active' && acceptedBid && acceptedDriver && (
          <ActiveTripSheet
            driver={acceptedDriver}
            pickup={pickup}
            bid={acceptedBid}
            destination={destination}
            payment={payment}
            tripStatus={tripStatus}
            tripId={tripId}
            arrived={!!activeTrip?.arrivedAt}
            pickupCoords={pickupCoords}
            destCoords={destCoords}
            onComplete={reset}
            onCancel={onCancelActive}
          />
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  topBar: {
    position: 'absolute',
    // Sits under the app's top bar already; 56 pushed it onto the sheet edge.
    top: 16,
    left: 20,
    right: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    zIndex: 10,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.fab,
  },
  sheetWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'flex-end',
  },
  errorBanner: {
    marginHorizontal: 20,
    marginBottom: 8,
    backgroundColor: colors.dangerSoft,
    borderRadius: 14,
    padding: 14,
  },
  errorBannerText: { color: colors.danger, fontSize: 13, fontFamily: fonts.body },
});
