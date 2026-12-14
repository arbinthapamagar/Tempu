// Quick tags a rider or driver can tap after a ride. Keep in sync with
// mobile/Tempu/utils/reviewTags.js.
export const REVIEW_TAGS = {
    // Rider rating the driver.
    rider_to_driver: {
        good: ['Polite', 'Safe driving', 'On time', 'Clean vehicle', 'Knew the route', 'Fair price'],
        bad: ['Late', 'Rude', 'Unsafe driving', 'Dirty vehicle', 'Long route', 'Asked for more money'],
    },
    // Driver rating the rider.
    driver_to_rider: {
        good: ['Polite', 'Ready on time', 'Exact pickup point', 'Paid quickly'],
        bad: ['Kept me waiting', 'Rude', 'Wrong pickup point', 'Payment problem'],
    },
};

// Keeps only known tags for this review type, without repeats.
export function cleanTags(reviewType, tags) {
    if (!Array.isArray(tags)) return [];
    const set = REVIEW_TAGS[reviewType];
    if (!set) return [];
    const allowed = new Set([...set.good, ...set.bad]);
    return [...new Set(tags.filter((t) => allowed.has(t)))];
}
