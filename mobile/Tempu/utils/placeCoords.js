// Coordinates for a typed or saved place, so a ride never goes out with
// only a name (the device geocoder put different places on one city point).
import * as Location from 'expo-location';
import { userApi } from '../api/user.api';

const valid = (c) =>
  c && Number.isFinite(Number(c.lat)) && Number.isFinite(Number(c.lng)) &&
  !(Number(c.lat) === 0 && Number(c.lng) === 0)
    ? { lat: Number(c.lat), lng: Number(c.lng) }
    : null;

// Saved address → {lat, lng} from its GeoJSON [lng, lat], or null.
export function savedPlaceCoords(saved) {
  const c = saved?.location?.coordinates;
  if (!Array.isArray(c) || c.length !== 2) return null;
  return valid({ lat: c[1], lng: c[0] });
}

// MapPicker gives {latitude, longitude}; the ride flow uses {lat, lng}.
export function fromMapPoint(p) {
  return p ? valid({ lat: p.latitude ?? p.lat, lng: p.longitude ?? p.lng }) : null;
}

// Text → {lat, lng} via the server place search (first result). Null when
// nothing matches or the lookup fails.
export async function resolvePlaceCoords(text) {
  const q = (text || '').trim();
  if (q.length < 2) return null;
  try {
    const res = await userApi.geoAutocomplete(q);
    const list = res?.data?.predictions || [];
    const first = list[0];
    if (!first) return null;
    if (valid(first.coords)) return valid(first.coords);
    if (!first.placeId) return null;
    const place = await userApi.geoPlace(first.placeId);
    return valid(place?.data?.coords);
  } catch {
    return null;
  }
}

// {lat, lng} → place name ("Baneshwar, Kathmandu Metropolitan City").
// Server first; the device geocoder only if that fails. Null if neither.
// accuracy (metres, from GPS): a rough fix gets an area name, not a shop.
export async function placeNameFor(coords, accuracy = null) {
  const c = valid(coords);
  if (!c) return null;
  try {
    const res = await userApi.geoReverse(c.lat, c.lng, accuracy);
    const name = res?.data?.address || res?.data?.name;
    if (name) return name;
  } catch {}
  try {
    const r = await Location.reverseGeocodeAsync({ latitude: c.lat, longitude: c.lng });
    const f = r?.[0];
    const parts = f ? [f.name, f.street, f.district, f.city].filter(Boolean) : [];
    return parts.length ? [...new Set(parts)].slice(0, 2).join(', ') : null;
  } catch {
    return null;
  }
}
