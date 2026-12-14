// Warm, subtle shadows. Cards mostly rely on a hairline border.
const WARM = '#3A2A1C';

export const shadow = {
  card: {
    shadowColor: WARM,
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 0,
  },
  sheet: {
    shadowColor: WARM,
    shadowOpacity: 0.08,
    shadowOffset: { width: 0, height: -4 },
    shadowRadius: 16,
    elevation: 12,
  },
  fab: {
    shadowColor: WARM,
    shadowOpacity: 0.12,
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 8,
    elevation: 4,
  },
};
