// Keep in sync with backend/src/utils/levels.js.
export const LEVEL_MIN = { basic: 0, gold: 20, platinum: 60, diamond: 150 };

export function levelIdFor(rides) {
  const n = Number(rides) || 0;
  if (n >= LEVEL_MIN.diamond) return 'diamond';
  if (n >= LEVEL_MIN.platinum) return 'platinum';
  if (n >= LEVEL_MIN.gold) return 'gold';
  return 'basic';
}
