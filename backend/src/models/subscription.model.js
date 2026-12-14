import mongoose from 'mongoose';

const subscriptionSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },

        // 'parent' = a child's school run (older plans), 'daily' = any
        // regular route: work, hospital, school, other.
        plan: {
            type: String,
            enum: ['parent', 'daily'],
            default: 'daily',
        },
        purpose: {
            type: String,
            enum: ['school', 'work', 'hospital', 'other'],
            default: 'school',
        },
        // Who rides, when it's not the account holder (a child, a patient...).
        riderName: { type: String, default: null },
        riderPhone: { type: String, default: null },
        // Days it runs: 0 = Sunday ... 6 = Saturday. Default Sunday-Friday.
        days: { type: [Number], default: [0, 1, 2, 3, 4, 5] },

        childName: {
            type: String,
            default: null,
        },
        childPhoto: {
            type: String,
            default: null,
        },
        childAge: {
            type: Number,
            default: null,
        },
        schoolName: {
            type: String,
            default: null,
        },

        pickup: {
            address: {
                type: String,
                required: true,
            },
            location: {
                type: {
                    type: String,
                    enum: ['Point'],
                    default: 'Point',
                },
                coordinates: {
                    type: [Number],
                    required: true,
                },
            },
        },
        dropoff: {
            address: {
                type: String,
                required: true,
            },
            location: {
                type: {
                    type: String,
                    enum: ['Point'],
                    default: 'Point',
                },
                coordinates: {
                    type: [Number],
                    required: true,
                },
            },
        },
        pickupTime: {
            type: String,
            default: null,
        }, // "07:00" going: pickup -> drop-off
        dropoffTime: {
            type: String,
            default: null,
        }, // "13:00" coming back: drop-off -> pickup (none = one way)

        primaryDriver: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Driver',
            default: null,
        },
        backupDrivers: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Driver',
            },
        ],

        // Days another driver covers because the assigned one is off.
        // coverDriver null = nobody free yet (admins are told).
        dayCovers: [
            {
                _id: false,
                date: { type: String, required: true }, // YYYY-MM-DD, Nepal time
                offDriver: { type: mongoose.Schema.Types.ObjectId, ref: 'Driver', required: true },
                coverDriver: { type: mongoose.Schema.Types.ObjectId, ref: 'Driver', default: null },
                reason: { type: String, default: 'sick' },
                // Where the cover came from: the plan's backup, the day's
                // standby, another free driver, or an admin.
                source: { type: String, enum: ['backup', 'standby', 'other', 'admin', null], default: null },
                shortNotice: { type: Boolean, default: false },
            },
        ],
        assignedAt: { type: Date, default: null },
        // What happened to this plan, newest last: sign-up, drivers assigned,
        // days off and covers, status changes. Shown in the admin plan detail.
        history: [
            {
                _id: false,
                at: { type: Date, default: Date.now },
                action: { type: String, required: true },
                by: { type: String, enum: ['passenger', 'driver', 'admin', 'system'], default: 'system' },
                byName: { type: String, default: null },
            },
        ],
        monthlyPrice: {
            type: Number,
            required: true,
        },
        // Days the passenger said "no ride" (sick, holiday...). legs: both, go or return.
        // extended: the plan's end date was pushed back a day for it.
        skips: [
            {
                _id: false,
                date: { type: String, required: true }, // YYYY-MM-DD, Nepal time
                legs: { type: String, enum: ['both', 'go', 'return'], default: 'both' },
                reason: { type: String, enum: ['sick', 'holiday', 'other'], default: 'other' },
                extended: { type: Boolean, default: false },
                at: { type: Date, default: Date.now },
            },
        ],
        // Rides where someone didn't turn up. who: 'rider' (driver reported) or
        // 'driver' (passenger reported; plan gets a free day).
        noShows: [
            {
                _id: false,
                date: { type: String, required: true },
                leg: { type: String, enum: ['go', 'return'], required: true },
                who: { type: String, enum: ['rider', 'driver'], required: true },
                driver: { type: mongoose.Schema.Types.ObjectId, ref: 'Driver', default: null },
                at: { type: Date, default: Date.now },
            },
        ],
        // Each ride's progress, marked by the driver: picked up / dropped.
        rideLog: [
            {
                _id: false,
                date: { type: String, required: true },
                leg: { type: String, enum: ['go', 'return'], required: true },
                driver: { type: mongoose.Schema.Types.ObjectId, ref: 'Driver', default: null },
                pickedAt: { type: Date, default: null },
                droppedAt: { type: Date, default: null },
            },
        ],
        missedDays: {
            type: [Date],
            default: [],
        }, // for billing deduction

        status: {
            type: String,
            enum: ['active', 'paused', 'cancelled', 'expired'],
            default: 'active',
        },
        startDate: {
            type: Date,
            required: true,
        },
        endDate: {
            type: Date,
            required: true,
        },

        vehicleType: {
            type: String,
            enum: ['tuktuk', 'tuktuk_delivery', 'scooter', 'bike', 'comfort'],
            default: 'tuktuk', // new plans are Tempu only
        },
    },
    { timestamps: true }
);

subscriptionSchema.index({ userId: 1 });
subscriptionSchema.index({ status: 1 });
subscriptionSchema.index({ primaryDriver: 1 });
subscriptionSchema.index({ 'pickup.location': '2dsphere' });

export const Subscription = mongoose.model('Subscription', subscriptionSchema);
