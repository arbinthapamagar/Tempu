// Quick tags for the post-ride rating. Keep in sync with
// backend/src/utils/reviewTags.js (the server drops unknown tags).
export const REVIEW_TAGS = {
  // Rider rating the driver.
  driver: {
    good: ['Polite', 'Safe driving', 'On time', 'Clean vehicle', 'Knew the route', 'Fair price'],
    bad: ['Late', 'Rude', 'Unsafe driving', 'Dirty vehicle', 'Long route', 'Asked for more money'],
  },
  // Driver rating the rider.
  rider: {
    good: ['Polite', 'Ready on time', 'Exact pickup point', 'Paid quickly'],
    bad: ['Kept me waiting', 'Rude', 'Wrong pickup point', 'Payment problem'],
  },
};
