import { Review } from '../../models/review.model.js';
import { Trip } from '../../models/trip.model.js';
import { Driver } from '../../models/driver.model.js';
import { User } from '../../models/user.model.js';
import { apiError } from '../../utils/apiError.js';
import { apiResponse } from '../../utils/apiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { cleanTags } from '../../utils/reviewTags.js';

const createReview = asyncHandler(async (req, res) => {
    const { tripId, rating, comment, tags } = req.body;
    if (!tripId || !rating) throw new apiError(400, 'Trip ID and rating are required');
    if (rating < 1 || rating > 5) throw new apiError(400, 'Rating must be between 1 and 5');

    const score = parseInt(rating);
    if (!Number.isInteger(score) || score < 1 || score > 5) throw new apiError(400, 'Rating must be between 1 and 5');

    const existing = await Trip.findOne({ _id: tripId, userId: req.user._id, status: 'completed' }).select('isRatedByRider driverId');
    if (!existing) throw new apiError(404, 'Completed trip not found');
    if (!existing.driverId) throw new apiError(400, 'No driver assigned to this trip');
    // Claim the rating atomically: a double tap used to pass the
    // isRatedByRider check twice and count the score twice.
    const trip = await Trip.findOneAndUpdate(
        { _id: tripId, userId: req.user._id, status: 'completed', isRatedByRider: { $ne: true } },
        { $set: { isRatedByRider: true } },
        { new: true },
    );
    if (!trip) throw new apiError(400, 'Trip already rated');

    const review = await Review.create({
        tripId,
        fromUser: req.user._id,
        toDriver: trip.driverId,
        rating: score,
        comment: comment || null,
        tags: cleanTags('rider_to_driver', tags),
        reviewType: 'rider_to_driver',
    });

    // Atomic running average update - prevents race condition
    await Driver.findByIdAndUpdate(
        trip.driverId,
        [
            {
                $set: {
                    totalRatings: { $add: ['$totalRatings', 1] },
                    rating: {
                        $round: [
                            {
                                $divide: [
                                    { $add: [{ $multiply: ['$rating', '$totalRatings'] }, score] },
                                    { $add: ['$totalRatings', 1] },
                                ],
                            },
                            2,
                        ],
                    },
                },
            },
        ],
        // Mongoose 9 rejects array (pipeline) updates without this flag, so
        // ratings never reached the averages.
        { updatePipeline: true }
    );

    return res.status(201).json(new apiResponse(201, review, 'Review submitted'));
});

const getMyReviews = asyncHandler(async (req, res) => {
    const reviews = await Review.find({ fromUser: req.user._id })
        .sort({ createdAt: -1 })
        .populate({
            path: 'toDriver',
            select: 'vehicleType rating userId',
            populate: { path: 'userId', select: 'name avatarUrl' },
        })
        .populate('tripId', 'pickup dropoff');
    return res.status(200).json(new apiResponse(200, reviews, 'Reviews fetched'));
});

const driverCreateReview = asyncHandler(async (req, res) => {
    const { tripId, rating, comment, tags } = req.body;
    if (!tripId || !rating) throw new apiError(400, 'Trip ID and rating are required');
    if (rating < 1 || rating > 5) throw new apiError(400, 'Rating must be between 1 and 5');

    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) throw new apiError(404, 'Driver profile not found');

    const score = parseInt(rating);
    if (!Number.isInteger(score) || score < 1 || score > 5) throw new apiError(400, 'Rating must be between 1 and 5');

    const existing = await Trip.exists({ _id: tripId, driverId: driver._id, status: 'completed' });
    if (!existing) throw new apiError(404, 'Completed trip not found');
    const trip = await Trip.findOneAndUpdate(
        { _id: tripId, driverId: driver._id, status: 'completed', isRatedByDriver: { $ne: true } },
        { $set: { isRatedByDriver: true } },
        { new: true },
    );
    if (!trip) throw new apiError(400, 'Trip already rated');

    const review = await Review.create({
        tripId,
        fromUser: req.user._id,
        toUser: trip.userId,
        rating: score,
        comment: comment || null,
        tags: cleanTags('driver_to_rider', tags),
        reviewType: 'driver_to_rider',
    });

    // Update rider's rating atomically
    await User.findByIdAndUpdate(
        trip.userId,
        [
            {
                $set: {
                    'rating.total': { $add: ['$rating.total', 1] },
                    'rating.average': {
                        $round: [
                            {
                                $divide: [
                                    { $add: [{ $multiply: ['$rating.average', '$rating.total'] }, score] },
                                    { $add: ['$rating.total', 1] },
                                ],
                            },
                            2,
                        ],
                    },
                },
            },
        ],
        // Mongoose 9 rejects array (pipeline) updates without this flag, so
        // ratings never reached the averages.
        { updatePipeline: true }
    );

    return res.status(201).json(new apiResponse(201, review, 'Review submitted'));
});

export { createReview, getMyReviews, driverCreateReview };
