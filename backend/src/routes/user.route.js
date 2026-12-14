import { Router } from 'express';
import { verifyUserJwt } from '../middlewares/auth.middleware.js';
import { upload, uploadDocument } from '../middlewares/multer.middleware.js';
import { getProfile, updateProfile, uploadAvatar, deleteAvatar, changePassword, updateFcmToken } from '../controller/users/user.profile.controller.js';
import { updateLocation, getSavedAddresses, addSavedAddress, updateSavedAddress, deleteSavedAddress } from '../controller/users/user.location.controller.js';
import { getWallet, getTransactions } from '../controller/users/user.wallet.controller.js';
import { getPaymentMethods, initiateTopup, getTopupStatus } from '../controller/users/user.payment.controller.js';
import { getNotifications, markAsRead, markAllAsRead, deleteNotification } from '../controller/users/user.notification.controller.js';
import { getTripHistory, getTripById, getFareQuote, getActiveTrip, getMyStanding, getDemandZones } from '../controller/users/user.trip.controller.js';
import { createReview, getMyReviews, driverCreateReview } from '../controller/users/user.review.controller.js';
import {
    getMySubscriptions, quoteSubscription, createSubscription, getSubscriptionById,
    cancelSubscription, pauseSubscription, resumeSubscription, skipDay, unskipDay, reportDriverNoShow, getPlanDriverProfile, getPlanLive,
} from '../controller/users/user.subscription.controller.js';
import { createTicket, getMyTickets, getTicketById, addMessage, getSupportConfig, rateTicket } from '../controller/users/user.support.controller.js';
import {
    registerAsDriver, getMyDriverProfile, updateDriverProfile, uploadDriverDocument,
    goOnline, goOffline, updateDriverLocation, getNearbyTrips, getTripPool, getMyVerification, updateVerificationDetails, getMyEarnings,
    requestWithdrawal, getMyWithdrawals, getEarningsBreakdown,
} from '../controller/users/user.driver.controller.js';
import {
    getSubscriptionSettings, updateSubscriptionSettings, getSubscriptionRuns, reportDayOff, cancelDayOff, reportRiderNoShow, sendEmergency, markRideStop,
} from '../controller/users/user.driverSubscription.controller.js';
import { triggerEmergency, getMyEmergencies } from '../controller/users/user.emergency.controller.js';
import { autocomplete as geoAutocomplete, placeDetails as geoPlaceDetails, directions as geoDirections, reverse as geoReverse } from '../controller/geo.controller.js';
import { verifyDriverProfile } from '../middlewares/driver.middleware.js';
import { createTripShare } from '../controller/users/user.share.controller.js';

const userRouter = Router();
userRouter.use(verifyUserJwt);

// Profile
userRouter.get('/profile', getProfile);
userRouter.put('/profile', updateProfile);
userRouter.post('/profile/avatar', upload.single('avatar'), uploadAvatar);
userRouter.delete('/profile/avatar', deleteAvatar);
userRouter.put('/password', changePassword);
userRouter.put('/fcm-token', updateFcmToken);

// Location
userRouter.put('/location', updateLocation);
userRouter.get('/saved-addresses', getSavedAddresses);
userRouter.post('/saved-addresses', addSavedAddress);
userRouter.put('/saved-addresses/:id', updateSavedAddress);
userRouter.delete('/saved-addresses/:id', deleteSavedAddress);

// Wallet & Transactions
userRouter.get('/wallet', getWallet);
// Top-ups go through eSewa / Khalti; the balance is credited only after the
// gateway confirms (see user.payment.controller.js).
userRouter.get('/payment-methods', getPaymentMethods);
userRouter.post('/wallet/topup/initiate', initiateTopup('wallet'));
userRouter.get('/wallet/topup/:id', getTopupStatus('wallet'));
userRouter.get('/transactions', getTransactions);

// Notifications
userRouter.get('/notifications', getNotifications);
userRouter.put('/notifications/read-all', markAllAsRead);
userRouter.put('/notifications/:id/read', markAsRead);
userRouter.delete('/notifications/:id', deleteNotification);

// Trips
userRouter.get('/fare-quote', getFareQuote);
userRouter.get('/standing', getMyStanding);
userRouter.get('/demand', getDemandZones);

// Place search / geocoding proxy (Google when the admin has set a key, else free
// OSM/Nominatim). Keeps the Google Maps key server-side.
userRouter.get('/geo/autocomplete', geoAutocomplete);
userRouter.get('/geo/place', geoPlaceDetails);
userRouter.get('/geo/directions', geoDirections);
userRouter.get('/geo/reverse', geoReverse);
userRouter.get('/trips', getTripHistory);
userRouter.get('/trips/active', getActiveTrip); // before /trips/:id
userRouter.get('/trips/:id', getTripById);
userRouter.post('/trips/:id/share', createTripShare);

// Reviews
userRouter.post('/reviews', createReview);
userRouter.post('/reviews/driver', verifyDriverProfile, driverCreateReview);
userRouter.get('/reviews', getMyReviews);

// Subscriptions
userRouter.get('/subscriptions', getMySubscriptions);
userRouter.post('/subscriptions/quote', quoteSubscription);
userRouter.post('/subscriptions', createSubscription);
userRouter.get('/subscriptions/:id', getSubscriptionById);
userRouter.put('/subscriptions/:id/cancel', cancelSubscription);
userRouter.put('/subscriptions/:id/pause', pauseSubscription);
userRouter.put('/subscriptions/:id/resume', resumeSubscription);
userRouter.post('/subscriptions/:id/skip', skipDay);
userRouter.delete('/subscriptions/:id/skip', unskipDay);
userRouter.post('/subscriptions/:id/driver-no-show', reportDriverNoShow);
userRouter.get('/subscriptions/:id/drivers/:driverId', getPlanDriverProfile);
userRouter.get('/subscriptions/:id/live', getPlanLive);

// Support Tickets
userRouter.get('/support/settings', getSupportConfig);
userRouter.get('/support', getMyTickets);
userRouter.post('/support', createTicket);
userRouter.get('/support/:id', getTicketById);
userRouter.post('/support/:id/messages', upload.single('attachment'), addMessage);
userRouter.post('/support/:id/rate', rateTicket);

// Emergency / SOS
userRouter.post('/emergency', triggerEmergency);
userRouter.get('/emergency', getMyEmergencies);

// Driver Profile
userRouter.post('/driver/register', registerAsDriver);
userRouter.get('/driver', getMyDriverProfile);
userRouter.put('/driver', updateDriverProfile);
userRouter.post('/driver/documents', uploadDocument.single('document'), uploadDriverDocument);
userRouter.get('/driver/verification', getMyVerification);
userRouter.put('/driver/verification/:section', updateVerificationDetails);
userRouter.put('/driver/go-online', goOnline);
userRouter.put('/driver/go-offline', goOffline);
userRouter.put('/driver/location', updateDriverLocation);
userRouter.get('/driver/nearby-trips', getNearbyTrips);
userRouter.get('/driver/trip-pool', getTripPool);
userRouter.get('/driver/earnings', getMyEarnings);
userRouter.get('/driver/earnings/breakdown', getEarningsBreakdown);
userRouter.post('/driver/topup/initiate', verifyDriverProfile, initiateTopup('driver'));
userRouter.get('/driver/topup/:id', verifyDriverProfile, getTopupStatus('driver'));
userRouter.post('/driver/withdrawals', verifyDriverProfile, requestWithdrawal);
userRouter.get('/driver/withdrawals', verifyDriverProfile, getMyWithdrawals);

// Driver: monthly plans (sign-up, daily runs, day off with backup cover)
userRouter.get('/driver/subscription-settings', verifyDriverProfile, getSubscriptionSettings);
userRouter.put('/driver/subscription-settings', verifyDriverProfile, updateSubscriptionSettings);
userRouter.get('/driver/subscription-runs', verifyDriverProfile, getSubscriptionRuns);
userRouter.post('/driver/subscription-day-off', verifyDriverProfile, reportDayOff);
userRouter.delete('/driver/subscription-day-off', verifyDriverProfile, cancelDayOff);
userRouter.post('/driver/subscription-no-show', verifyDriverProfile, reportRiderNoShow);
userRouter.post('/driver/subscription-stop', verifyDriverProfile, markRideStop);
userRouter.post('/driver/subscription-emergency', verifyDriverProfile, sendEmergency);

export { userRouter };
