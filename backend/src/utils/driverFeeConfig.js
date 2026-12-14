import { Pricing } from '../models/pricing.model.js';
import { feePercent, minTopup } from './rideFee.js';

// The admin's driverFee block from the global Pricing doc ({} if none).
export async function loadDriverFee() {
    const doc = await Pricing.findOne({ key: 'global' }).select('driverFee').lean();
    return doc?.driverFee || {};
}

// Fee facts the driver app shows next to the balance.
export function feeInfo(cfg, topupBalance) {
    const minBalance = minTopup(cfg);
    const balance = Number(topupBalance) || 0;
    return { feePercent: feePercent(cfg), minBalance, topupBalance: balance, canGoOnline: balance >= minBalance };
}
