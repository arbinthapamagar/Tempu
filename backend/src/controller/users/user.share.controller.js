import crypto from 'crypto';
import mongoose from 'mongoose';
import { Trip } from '../../models/trip.model.js';
import { apiError } from '../../utils/apiError.js';
import { apiResponse } from '../../utils/apiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

// "Share my trip" for safety. The rider gets a link with an unguessable token;
// anyone holding it sees a read-only status page (driver first name, vehicle,
// plate, route, last driver position) while the trip is active. No phone
// numbers, no rider identity, and nothing once the trip has ended.

const ACTIVE = ['accepted', 'arriving', 'started'];

const publicBase = (req) =>
    (process.env.PUBLIC_BASE_URL || process.env.PAYMENT_CALLBACK_BASE_URL || `${req.protocol}://${req.get('host')}`)
        .replace(/\/$/, '');

const createTripShare = asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) throw new apiError(404, 'Trip not found');
    const trip = await Trip.findOne({ _id: req.params.id, userId: req.user._id }).select('+shareToken status');
    if (!trip) throw new apiError(404, 'Trip not found');
    if (!ACTIVE.includes(trip.status)) throw new apiError(400, 'You can share a trip once a driver has accepted it');

    let token = trip.shareToken;
    if (!token) {
        // Set once; a concurrent second tap reuses whichever token won.
        await Trip.updateOne(
            { _id: trip._id, shareToken: { $exists: false } },
            { $set: { shareToken: crypto.randomBytes(18).toString('base64url') } },
        );
        token = (await Trip.findById(trip._id).select('+shareToken')).shareToken;
    }
    return res.status(200).json(new apiResponse(200, { url: `${publicBase(req)}/api/v1/share/${token}` }, 'Share link ready'));
});

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const STATUS_TEXT = {
    accepted: 'Driver is on the way to the pickup',
    arriving: 'Driver is on the way to the pickup',
    started: 'On the trip',
};

const publicTripPage = asyncHandler(async (req, res) => {
    const token = String(req.params.token || '');
    const trip = /^[A-Za-z0-9_-]{20,40}$/.test(token)
        ? await Trip.findOne({ shareToken: token })
            .select('status pickup.address dropoff.address vehicleType startedAt updatedAt driverId')
            .populate({ path: 'driverId', select: 'vehicleModel vehicleColor vehiclePlate currentLocation userId', populate: { path: 'userId', select: 'name' } })
        : null;

    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex');

    const shell = (title, inner, refresh) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">${refresh ? '<meta http-equiv="refresh" content="20">' : ''}
<title>${esc(title)} · Tempu</title>
<style>body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f7f7f7;color:#111}
main{max-width:440px;margin:0 auto;padding:20px 16px}h1{font-size:20px;margin:4px 0 4px}.muted{color:#666;font-size:14px;margin:0}
dl{background:#fff;border:1px solid #e6e6e6;border-radius:12px;margin:16px 0;padding:0 14px}
.row{display:flex;justify-content:space-between;gap:12px;padding:12px 0;border-top:1px solid #eee;font-size:15px}.row:first-child{border-top:0}
dt{color:#666}dd{margin:0;text-align:right;font-weight:600}a{color:#0b6b3a;font-weight:600}.brand{font-weight:800;font-size:15px;color:#0b6b3a}</style></head>
<body><main><div class="brand">Tempu</div>${inner}</main></body></html>`;

    if (!trip || !ACTIVE.includes(trip.status)) {
        return res.status(trip ? 200 : 404).type('html').send(shell('Trip ended',
            `<h1>This trip has ended</h1><p class="muted">Live sharing stops when the ride is over or the link is invalid.</p>`, false));
    }

    const d = trip.driverId || {};
    const firstName = (d.userId?.name || 'Driver').trim().split(/\s+/)[0];
    const vehicle = [d.vehicleColor, d.vehicleModel].filter(Boolean).join(' ') || trip.vehicleType;
    const c = d.currentLocation?.coordinates;
    const hasLoc = Array.isArray(c) && c.length === 2 && (c[0] !== 0 || c[1] !== 0);
    const mapLink = hasLoc ? `https://www.openstreetmap.org/?mlat=${c[1]}&mlon=${c[0]}#map=17/${c[1]}/${c[0]}` : null;

    const rows = [
        ['Driver', firstName],
        ['Vehicle', vehicle],
        ['Plate', d.vehiclePlate || '—'],
        ['From', trip.pickup?.address],
        ['To', trip.dropoff?.address],
    ].map(([k, v]) => `<div class="row"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');

    return res.status(200).type('html').send(shell('Live trip', `
<h1>${esc(STATUS_TEXT[trip.status])}</h1>
<p class="muted">Updates every 20 seconds.</p>
<dl>${rows}</dl>
${mapLink ? `<p><a href="${esc(mapLink)}" rel="noopener noreferrer">See driver's last position on a map</a></p>` : '<p class="muted">Driver position not available yet.</p>'}`, true));
});

export { createTripShare, publicTripPage };
