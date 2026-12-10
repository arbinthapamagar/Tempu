// "Busy areas" for drivers: zones where ride requests outnumber free drivers.
// Fares starting there are higher (up to 2x), so it's worth heading over.
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Circle, Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import { userApi } from '../../api/user.api';
import { colors } from '../../theme';
import { fonts } from '../../theme/type';

const REFRESH_MS = 30000;
const fmtX = (m) => String(Math.round(m * 100) / 100);

// 1.0x yellow -> 2.0x red
function heat(m) {
  if (m >= 1.75) return { fill: 'rgba(220,38,38,0.28)', stroke: '#dc2626', text: '#b91c1c' };
  if (m >= 1.4) return { fill: 'rgba(234,88,12,0.26)', stroke: '#ea580c', text: '#c2410c' };
  return { fill: 'rgba(234,179,8,0.24)', stroke: '#eab308', text: '#a16207' };
}

export default function DemandMap({ coords }) {
  const mapRef = useRef(null);
  const [zones, setZones] = useState([]);
  const fitted = useRef(false);

  useEffect(() => {
    let alive = true;
    const load = () => userApi.getDemand()
      .then((r) => { if (alive) setZones(r?.data?.zones || []); })
      .catch(() => {});
    load();
    const id = setInterval(load, REFRESH_MS);
    return () => { alive = false; clearInterval(id); };
  }, []);

  const hot = zones.filter((z) => z.multiplier > 1);

  // Frame me + the busy areas once.
  useEffect(() => {
    if (fitted.current || !mapRef.current) return;
    const pts = hot.map((z) => ({ latitude: z.lat, longitude: z.lng }));
    if (coords) pts.push({ latitude: coords.lat, longitude: coords.lng });
    if (pts.length < 2) return;
    fitted.current = true;
    setTimeout(() => mapRef.current?.fitToCoordinates(pts, {
      edgePadding: { top: 40, right: 40, bottom: 40, left: 40 }, animated: false,
    }), 100);
  }, [hot.length, coords]); // eslint-disable-line react-hooks/exhaustive-deps

  const top = hot.reduce((m, z) => Math.max(m, z.multiplier), 1);
  const center = coords || (hot[0] && { lat: hot[0].lat, lng: hot[0].lng }) || { lat: 27.7172, lng: 85.324 };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="flame" size={17} color={hot.length ? '#ea580c' : colors.textMuted} />
        <Text style={styles.title}>Busy areas</Text>
        <Text style={styles.sub}>
          {hot.length ? `Up to ${fmtX(top)}x fares` : 'Normal demand right now'}
        </Text>
      </View>
      <View style={styles.mapBox}>
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
          initialRegion={{ latitude: center.lat, longitude: center.lng, latitudeDelta: 0.06, longitudeDelta: 0.06 }}
          showsUserLocation
          showsMyLocationButton={false}
          showsCompass={false}
          toolbarEnabled={false}
        >
          {hot.map((z) => {
            const h = heat(z.multiplier);
            return (
              <Circle
                key={z.id}
                center={{ latitude: z.lat, longitude: z.lng }}
                radius={z.radiusM}
                fillColor={h.fill}
                strokeColor={h.stroke}
                strokeWidth={2}
              />
            );
          })}
          {hot.map((z) => {
            const h = heat(z.multiplier);
            return (
              <Marker key={`l-${z.id}`} coordinate={{ latitude: z.lat, longitude: z.lng }} anchor={{ x: 0.5, y: 0.5 }}>
                <View style={[styles.label, { borderColor: h.stroke }]}>
                  <Text style={[styles.labelText, { color: h.text }]}>{fmtX(z.multiplier)}x</Text>
                </View>
              </Marker>
            );
          })}
        </MapView>
      </View>
      <Text style={styles.hint}>
        More requests than drivers in an area raises fares there, up to 2x. Updates every 30 s.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 12,
    marginBottom: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  title: { fontFamily: fonts.bodyBold, fontSize: 14, color: colors.text },
  sub: { flex: 1, textAlign: 'right', fontFamily: fonts.bodySemibold, fontSize: 12, color: colors.textMuted },
  mapBox: { height: 190, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.border },
  label: {
    paddingHorizontal: 7, paddingVertical: 2, borderRadius: 10,
    backgroundColor: '#ffffff', borderWidth: 1.5,
  },
  labelText: { fontFamily: fonts.bodyBold, fontSize: 12 },
  hint: { fontFamily: fonts.body, fontSize: 11, color: colors.textMuted, marginTop: 8 },
});
