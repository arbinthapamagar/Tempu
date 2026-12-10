// Too many cancellations -> a short block. Counts only cancellations that hurt
// the other side: a customer cancelling after a driver accepted, or a driver
// cancelling an accepted ride.
export const CANCEL_POLICY = {
    windowMs: 24 * 60 * 60 * 1000, // look back 24 h
    limit: 3,                      // this many cancellations in the window...
    blockMs: 30 * 60 * 1000,       // ...blocks for 30 min after the last one
};

// cancelTimes: Date[] of the person's counted cancellations (any order).
// -> { recent, limit, left, blocked, blockedUntil }
export function cancelStanding(cancelTimes = [], now = new Date(), policy = CANCEL_POLICY) {
    const t = now.getTime();
    const recent = cancelTimes
        .map((d) => new Date(d).getTime())
        .filter((x) => Number.isFinite(x) && t - x <= policy.windowMs && x <= t)
        .sort((a, b) => a - b);
    let blockedUntil = null;
    if (recent.length >= policy.limit) {
        const until = recent[recent.length - 1] + policy.blockMs;
        if (until > t) blockedUntil = new Date(until);
    }
    return {
        recent: recent.length,
        limit: policy.limit,
        left: Math.max(0, policy.limit - recent.length),
        blocked: !!blockedUntil,
        blockedUntil,
    };
}

export function blockMessage(standing, who = 'customer') {
    const mins = Math.max(1, Math.ceil((standing.blockedUntil - Date.now()) / 60000));
    return who === 'driver'
        ? `You cancelled ${standing.recent} rides in 24 hours, so you can't take rides for ${mins} more min.`
        : `You cancelled ${standing.recent} rides in 24 hours, so you can't book for ${mins} more min.`;
}
