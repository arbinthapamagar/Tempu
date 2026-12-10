// Member levels by completed rides (customers and drivers alike).
export const LEVELS = [
    { id: 'basic', name: 'Basic', min: 0 },
    { id: 'gold', name: 'Gold', min: 20 },
    { id: 'platinum', name: 'Platinum', min: 60 },
    { id: 'diamond', name: 'Diamond', min: 150 },
];

// { id, name, rides, next: {id,name,min}|null, toNext, progress 0..1 }
export function levelFor(rides) {
    const n = Math.max(0, Math.floor(Number(rides) || 0));
    let i = 0;
    for (let k = 0; k < LEVELS.length; k++) if (n >= LEVELS[k].min) i = k;
    const cur = LEVELS[i];
    const next = LEVELS[i + 1] || null;
    return {
        id: cur.id,
        name: cur.name,
        rides: n,
        next,
        toNext: next ? next.min - n : 0,
        progress: next ? (n - cur.min) / (next.min - cur.min) : 1,
    };
}
