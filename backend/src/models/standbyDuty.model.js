import mongoose from 'mongoose';

// One driver on standby for monthly plans in one area for one day. They take
// no monthly riders that day and cover any absent driver nearby.
const standbyDutySchema = new mongoose.Schema(
    {
        date: { type: String, required: true }, // YYYY-MM-DD, Nepal time
        areaKey: { type: String, required: true },
        areaName: { type: String, default: '' },
        center: {
            type: { type: String, enum: ['Point'], default: 'Point' },
            coordinates: { type: [Number], required: true }, // [lng, lat]
        },
        driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'Driver', required: true },
        // on: waiting; covering: took at least one ride; released: went off or replaced.
        status: { type: String, enum: ['on', 'covering', 'released'], default: 'on' },
        coverFor: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Subscription' }],
        feePaid: { type: Boolean, default: false },
        fee: { type: Number, default: 0 },
    },
    { timestamps: true }
);

standbyDutySchema.index({ date: 1, driverId: 1 }, { unique: true });
standbyDutySchema.index({ date: 1, areaKey: 1 });

export const StandbyDuty = mongoose.model('StandbyDuty', standbyDutySchema);
