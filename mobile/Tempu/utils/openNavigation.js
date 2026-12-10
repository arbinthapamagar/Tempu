import { Linking, Platform } from 'react-native';

// Two-wheelers get Google Maps' two-wheeler routing on Android (mode=l);
// everything else drives.
const TWO_WHEELERS = ['scooter', 'bike'];

function webDirectionsUrl({ to, from }) {
  const q = new URLSearchParams({
    api: '1',
    destination: `${to.lat},${to.lng}`,
    travelmode: 'driving',
  });
  if (from) q.set('origin', `${from.lat},${from.lng}`);
  return `https://www.google.com/maps/dir/?${q.toString()}`;
}

/**
 * Open Google Maps with directions.
 *   to       { lat, lng } destination (required)
 *   from     { lat, lng } start point; omit to start from the phone's location
 *   vehicle  trip vehicleType, picks two-wheeler routing for scooters/bikes
 *   preview  true = show the route instead of starting turn-by-turn (rider view)
 * Falls back to the web link, which opens the Maps app if installed.
 */
export async function openGoogleMaps({ to, from, vehicle, preview = false }) {
  if (!to) return false;
  const web = webDirectionsUrl({ to, from });

  let native = null;
  if (!preview && !from) {
    if (Platform.OS === 'android') {
      const mode = TWO_WHEELERS.includes(vehicle) ? 'l' : 'd';
      native = `google.navigation:q=${to.lat},${to.lng}&mode=${mode}`;
    } else if (Platform.OS === 'ios') {
      native = `comgooglemaps://?daddr=${to.lat},${to.lng}&directionsmode=driving`;
    }
  }

  // Android 11+ answers canOpenURL "false" for schemes the manifest doesn't
  // declare, so just try the native link and fall back if it throws. iOS
  // needs comgooglemaps in LSApplicationQueriesSchemes (app.json) for the check.
  if (native) {
    try {
      if (Platform.OS === 'android' || (await Linking.canOpenURL(native))) {
        await Linking.openURL(native);
        return true;
      }
    } catch {
      // Google Maps not installed: use the web link below.
    }
  }
  try {
    await Linking.openURL(web);
    return true;
  } catch {
    return false;
  }
}
