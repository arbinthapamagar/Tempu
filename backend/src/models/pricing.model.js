import mongoose from 'mongoose';

// EV dynamic-pricing configuration (single global document, key: 'global').
// The admin panel reads/writes this whole object; the passenger fare simulator
// and analytics are computed client-side from it. See utils/fareCalc on the
// frontend for the exact formula.

// Booking vehicle types - these match the trip/driver `vehicleType` enum so the
// pricing config maps 1:1 to what riders actually book.
export const VEHICLE_TYPES = ['tuktuk', 'scooter', 'bike', 'comfort'];

export const PREMIUM_LABELS = [
  'Normal', 'Light Rain', 'Heavy Rain', 'Peak Hour', 'Festival', 'Strike', 'Bandh',
];

const vehicleSchema = new mongoose.Schema(
  {
    efficiency: { type: Number, default: 0 },        // km per kWh
    maintenancePerKm: { type: Number, default: 0 },  // Rs / km
    baseFare: { type: Number, default: 0 },          // Rs
    perMinuteRate: { type: Number, default: 0 },     // Rs / min (Uber-style time charge)
  },
  { _id: false }
);

const timeSlotSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    startHour: { type: Number, required: true }, // 0-23
    endHour: { type: Number, required: true },   // 0-23 (may wrap past midnight)
    multiplier: { type: Number, default: 1 },
  },
  { _id: false }
);

const locationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    microZoneMultiplier: { type: Number, default: 1 }, // 1.0 - 1.5
  },
  { _id: false }
);

const distanceSchema = new mongoose.Schema(
  {
    from: { type: String, required: true },
    to: { type: String, required: true },
    km: { type: Number, default: 0 },
  },
  { _id: false }
);

const cityVehicleOverrideSchema = new mongoose.Schema(
  {
    override: { type: Boolean, default: false },
    baseFare: { type: Number, default: 0 },
  },
  { _id: false }
);

const citySchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    zoneMultiplier: { type: Number, default: 1 },        // 1.0 - 2.0
    premiumOverride: { type: Boolean, default: false },
    premiumMultiplier: { type: Number, default: 1 },     // used when override on
    vehicleOverrides: Object.fromEntries(
      VEHICLE_TYPES.map((k) => [k, { type: cityVehicleOverrideSchema, default: () => ({}) }])
    ),
    locations: { type: [locationSchema], default: [] },
    distances: { type: [distanceSchema], default: [] },
  },
  { _id: false }
);

const pricingSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'global', unique: true },

    // Global controls
    electricityCost: { type: Number, default: 17 },       // Rs / kWh (NEA)
    vatPercent: { type: Number, default: 13 },
    commissionPercent: { type: Number, default: 10 },     // 0-30
    profitMarginPercent: { type: Number, default: 20 },   // 0-50
    // Floor for the final per-km rate (Rs). The cost-based rate alone came
    // out at Rs 4-7/km, below what a ride is worth to the driver.
    // Fair price: Rs per km A -> B (by road). fareMode 'cost' = older formula.
    fareMode: { type: String, enum: ['fair', 'cost'], default: 'fair' },
    fairPerKm: { type: Number, default: 10 },
    minPerKm: { type: Number, default: 15 },

    // Weather / event premium
    premium: {
      multiplier: { type: Number, default: 1 },           // 1.0 - 3.0
      label: { type: String, default: 'Normal' },
      applyToAllCities: { type: Boolean, default: true },
      // Rain/event boost ends by itself at this time (null = until turned off).
      until: { type: Date, default: null },
    },

    // Night rate for every ride, automatic. Replaces the time-slot rate
    // during these hours (so night isn't charged twice).
    night: {
      enabled: { type: Boolean, default: true },
      startHour: { type: Number, default: 20 }, // 0-23, wraps past midnight
      endHour: { type: Number, default: 6 },
      multiplier: { type: Number, default: 1.3 },
    },

    // Demand zones (more requests than free drivers nearby).
    demand: {
      busyExtra: { type: Number, default: 2 },        // requests over drivers
      busyMultiplier: { type: Number, default: 1.5 },
      massiveExtra: { type: Number, default: 5 },
      massiveMultiplier: { type: Number, default: 2 },
    },

    // Monthly plans: daily standby drivers who cover absent drivers.
    subscriptionStandby: {
        enabled: { type: Boolean, default: true },
        perDrivers: { type: Number, default: 8 },   // 1 standby per this many monthly drivers in an area
        fee: { type: Number, default: 75 },         // Rs per standby day, to the driver's wallet
        areaKm: { type: Number, default: 3 },       // size of an area square
        strikeLimit: { type: Number, default: 3 },  // "driver didn't come" reports in a month
        suspendDays: { type: Number, default: 30 }, // off monthly work after too many strikes
    },

    // Cap on night x weather x demand together, so they can't stack wildly.
    maxCombinedMultiplier: { type: Number, default: 3 },

    // Time-based pricing slots
    timeSlots: { type: [timeSlotSchema], default: [] },

    // Extra toggles
    longDistanceDiscount: {
      enabled: { type: Boolean, default: false },
      percent: { type: Number, default: 0 },
      thresholdKm: { type: Number, default: 10 },
    },

    // Flat per-ride platform fee charged to the driver (deducted from their
    // prepaid top-up balance). NOT a percentage. Two amounts by fare band, with
    // a cheaper tier once the driver passes `introRides` completed rides.
    driverFee: {
      threshold: { type: Number, default: 80 },   // fare band boundary (Rs)
      introRides: { type: Number, default: 10 },  // first N rides use the intro amounts
      introBelow: { type: Number, default: 5 },   // rides 1..introRides, fare < threshold
      introAbove: { type: Number, default: 10 },  // rides 1..introRides, fare >= threshold
      laterBelow: { type: Number, default: 3 },   // after introRides, fare < threshold
      laterAbove: { type: Number, default: 6 },   // after introRides, fare >= threshold
      // Tempu's cut of each fare, taken from the driver's top-up balance.
      // When set (> 0) it replaces the flat amounts above.
      percent: { type: Number, default: 5 },
      // Drivers need at least this much top-up to go online.
      minBalance: { type: Number, default: 50 },
    },

    // Per-vehicle global defaults
    vehicles: Object.fromEntries(VEHICLE_TYPES.map((k) => [k, { type: vehicleSchema, default: () => ({}) }])),

    cities: { type: [citySchema], default: [] },

    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
  },
  { timestamps: true }
);

export const Pricing = mongoose.model('Pricing', pricingSchema);

// Seed defaults
const CITY_LANDMARKS = {
  Kathmandu: ['Thamel', 'Boudha', 'Koteshwor', 'Ratnapark', 'Baneshwor', 'Balaju', 'Kalanki', 'Gongabu'],
  Lalitpur: ['Pulchowk', 'Jawalakhel', 'Satdobato', 'Kumaripati', 'Lagankhel'],
  Bhaktapur: ['Durbar Square', 'Kamal Binayak', 'Suryabinayak', 'Sallaghari'],
  Pokhara: ['Lakeside', 'Mahendrapul', 'Chipledhunga', 'New Bus Park', 'Prithvi Chowk'],
  Chitwan: ['Bharatpur Airport', 'Narayanghat', 'Sauraha', 'Ratnanagar'],
  Biratnagar: ['Traffic Chowk', 'Buddha Chowk', 'Airport Road', 'Rangeli Chowk'],
  Butwal: ['Traffic Chowk', 'Butwal Bus Park', 'Kalikanagar', 'Devinagar'],
  Dharan: ['BP Chowk', 'Bhanu Chowk', 'Putali Line', 'Forest Camp'],
};

const CITY_ZONE = {
  Kathmandu: 1.4, Lalitpur: 1.3, Bhaktapur: 1.2, Pokhara: 1.2,
  Chitwan: 1.1, Biratnagar: 1.1, Butwal: 1.0, Dharan: 1.0,
};

export function defaultPricing() {
  return {
    key: 'global',
    electricityCost: 17,
    vatPercent: 13,
    commissionPercent: 10,
    profitMarginPercent: 20,
    fareMode: 'fair',
    fairPerKm: 10,
    minPerKm: 15,
    premium: { multiplier: 1, label: 'Normal', applyToAllCities: true },
    timeSlots: [
      { name: 'Early Morning', startHour: 5, endHour: 7, multiplier: 0.9 },
      { name: 'Morning Peak', startHour: 7, endHour: 10, multiplier: 1.3 },
      { name: 'Daytime Normal', startHour: 10, endHour: 16, multiplier: 1.0 },
      { name: 'Evening Peak', startHour: 16, endHour: 20, multiplier: 1.4 },
      { name: 'Night', startHour: 20, endHour: 23, multiplier: 1.2 },
      { name: 'Late Night', startHour: 23, endHour: 5, multiplier: 1.5 },
    ],
    longDistanceDiscount: { enabled: false, percent: 10, thresholdKm: 10 },
    driverFee: { threshold: 80, introRides: 10, introBelow: 5, introAbove: 10, laterBelow: 3, laterAbove: 6, percent: 5, minBalance: 50 },
    night: { enabled: true, startHour: 20, endHour: 6, multiplier: 1.3 },
    demand: { busyExtra: 2, busyMultiplier: 1.5, massiveExtra: 5, massiveMultiplier: 2 },
    maxCombinedMultiplier: 3,
    subscriptionStandby: { enabled: true, perDrivers: 8, fee: 75, areaKm: 3, strikeLimit: 3, suspendDays: 30 },
    vehicles: {
      tuktuk: { efficiency: 12, maintenancePerKm: 2, baseFare: 30 },
      scooter: { efficiency: 35, maintenancePerKm: 1, baseFare: 20 },
      bike: { efficiency: 40, maintenancePerKm: 1, baseFare: 15 },
      comfort: { efficiency: 6, maintenancePerKm: 4, baseFare: 90 },
    },
    cities: Object.entries(CITY_LANDMARKS).map(([name, landmarks]) => ({
      name,
      zoneMultiplier: CITY_ZONE[name] ?? 1,
      premiumOverride: false,
      premiumMultiplier: 1,
      vehicleOverrides: Object.fromEntries(VEHICLE_TYPES.map((k) => [k, { override: false, baseFare: 0 }])),
      locations: landmarks.map((n) => ({ name: n, microZoneMultiplier: 1 })),
      distances: [],
    })),
  };
}
