import { User } from '../../models/user.model.js';
import { Transaction } from '../../models/transaction.model.js';
import { apiError } from '../../utils/apiError.js';
import { apiResponse } from '../../utils/apiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

const getWallet = asyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id).select('walletBalance preferredPaymentMethod');
    return res.status(200).json(new apiResponse(200, user, 'Wallet fetched'));
});

const getTransactions = asyncHandler(async (req, res) => {
    const { limit = 20, type, scope } = req.query;
    const pageNum = Math.max(1, parseInt(req.query.page) || 1);
    const limitNum = Math.min(Math.max(1, parseInt(limit) || 20), 100);
    const skip = (pageNum - 1) * limitNum;

    const filter = { userId: req.user._id };
    if (type) filter.type = type;
    // scope=wallet: only rows that moved wallet money. A cash trip is
    // recorded as a trip_payment too, but never touched the wallet.
    if (scope === 'wallet') filter.$or = [{ type: { $ne: 'trip_payment' } }, { method: 'wallet' }];

    const [transactions, total] = await Promise.all([
        Transaction.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limitNum)
            .populate('tripId', 'pickup dropoff vehicleType'),
        Transaction.countDocuments(filter),
    ]);

    return res.status(200).json(
        new apiResponse(200, {
            transactions,
            pagination: { total, page: pageNum, limit: limitNum, pages: Math.ceil(total / limitNum) },
        }, 'Transactions fetched')
    );
});

export { getWallet, getTransactions };
