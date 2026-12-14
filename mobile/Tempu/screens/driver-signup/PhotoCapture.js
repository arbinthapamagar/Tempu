import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '../../components/ui';
import { colors } from '../../theme/colors';
import { fonts, type } from '../../theme/type';
import { DOCS } from './guides';

const LINE = 'rgba(255,255,255,0.95)';

// The shape the photo should fill, drawn with plain Views inside a w x h box.
export function GuideFrame({ frame, plate, width: w, height: h }) {
  if (frame === 'face') {
    const d = w * 0.5;
    return (
      <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
        <View style={{ width: d, height: d, borderRadius: d / 2, borderWidth: 2, borderColor: LINE, transform: [{ scaleY: 1.3 }] }} />
      </View>
    );
  }
  if (frame === 'vehicle') {
    const fw = w * 0.86;
    const fh = Math.min(fw * 0.62, h * 0.8);
    const wheel = fh * 0.22;
    return (
      <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
        <View style={{ width: fw, height: fh, borderRadius: 18, borderWidth: 2, borderColor: LINE }}>
          {plate ? (
            <View style={[styles.plate, { width: fw * 0.3, height: fh * 0.14, left: fw * 0.35 - 2, bottom: fh * 0.1 }]}>
              <Text style={styles.plateText}>plate here</Text>
            </View>
          ) : (
            <>
              <View style={[styles.wheel, { width: wheel, height: wheel, borderRadius: wheel / 2, left: fw * 0.14, bottom: -wheel / 2 }]} />
              <View style={[styles.wheel, { width: wheel, height: wheel, borderRadius: wheel / 2, right: fw * 0.14, bottom: -wheel / 2 }]} />
            </>
          )}
        </View>
      </View>
    );
  }
  if (frame === 'card') {
    const fw = w * 0.84;
    const fh = fw / 1.586;
    return (
      <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
        <View style={{ width: fw, height: fh, borderRadius: 12, borderWidth: 2, borderColor: LINE, padding: fh * 0.12, flexDirection: 'row', gap: fw * 0.06 }}>
          <View style={{ width: fh * 0.45, height: fh * 0.55, borderRadius: 6, borderWidth: 1.5, borderColor: LINE, opacity: 0.6 }} />
          <View style={{ flex: 1, gap: fh * 0.1, paddingTop: 4 }}>
            {[0.9, 0.7, 0.8].map((p) => <View key={p} style={[styles.textLine, { width: `${p * 100}%` }]} />)}
          </View>
        </View>
      </View>
    );
  }
  // page
  const fh = h * 0.84;
  const fw = Math.min(fh * 0.7, w * 0.8);
  return (
    <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
      <View style={{ width: fw, height: fh, borderRadius: 6, borderWidth: 2, borderColor: LINE, padding: fw * 0.12, gap: fh * 0.06 }}>
        {[0.6, 0.9, 0.8, 0.9, 0.5].map((p, i) => <View key={i} style={[styles.textLine, { width: `${p * 100}%` }]} />)}
      </View>
    </View>
  );
}

// Guide first (frame + tips), then camera/gallery/PDF, then a preview with the
// same frame drawn over it: Retake or Use photo. onPicked gets { uri, name, mimeType, size }.
export default function PhotoCapture({ type, visible, onClose, onPicked }) {
  const guide = DOCS[type] || {};
  const { width } = useWindowDimensions();
  const boxW = width - 40;
  const boxH = boxW * (guide.frame === 'page' ? 1.25 : 0.8);
  const [shot, setShot] = useState(null);
  const [error, setError] = useState('');
  const [source, setSource] = useState('camera');

  useEffect(() => { if (visible) { setShot(null); setError(''); } }, [visible, type]);

  const fromAsset = (a) => ({
    uri: a.uri,
    name: a.fileName || `${type}.jpg`,
    mimeType: a.mimeType || 'image/jpeg',
    size: a.fileSize,
    width: a.width,
    height: a.height,
  });

  const openCamera = async () => {
    setError('');
    setSource('camera');
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') { setError('Allow camera access to take this photo, or choose one from your gallery.'); return; }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.7,
        allowsEditing: false,
        cameraType: guide.camera === 'front' ? ImagePicker.CameraType.front : ImagePicker.CameraType.back,
      });
      if (res.canceled || !res.assets?.[0]?.uri) return;
      setShot(fromAsset(res.assets[0]));
    } catch (e) {
      setError(e?.message || 'Could not open the camera.');
    }
  };

  const openGallery = async () => {
    setError('');
    setSource('gallery');
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') { setError('Allow photo access to choose a picture.'); return; }
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, allowsEditing: false });
      if (res.canceled || !res.assets?.[0]?.uri) return;
      setShot(fromAsset(res.assets[0]));
    } catch (e) {
      setError(e?.message || 'Could not open your gallery.');
    }
  };

  const openPdf = async () => {
    setError('');
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
      if (res.canceled || !res.assets?.[0]) return;
      const a = res.assets[0];
      onPicked({ uri: a.uri, name: a.name || `${type}.pdf`, mimeType: 'application/pdf', size: a.size });
    } catch (e) {
      setError(e?.message || 'Could not open your files.');
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.top}>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close">
            <Ionicons name="close" size={26} color={colors.text} />
          </Pressable>
          <Text style={styles.topTitle} numberOfLines={1}>{guide.label}</Text>
          <View style={{ width: 26 }} />
        </View>

        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          {shot ? (
            <>
              <Text style={styles.eyebrow}>Check your photo</Text>
              <View style={[styles.box, { width: boxW, height: boxH }]}>
                <Image source={{ uri: shot.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                <GuideFrame frame={guide.frame} plate={guide.plate} width={boxW} height={boxH} />
              </View>
              <Text style={styles.check}>Does it fit the frame and is everything readable?</Text>
              <View style={styles.row}>
                <Button
                  label={source === 'gallery' ? 'Choose again' : 'Retake'}
                  variant="secondary"
                  style={{ flex: 1 }}
                  leftIcon={<Ionicons name="refresh" size={18} color={colors.text} />}
                  onPress={source === 'gallery' ? openGallery : openCamera}
                />
                <Button
                  label="Use photo"
                  style={{ flex: 1 }}
                  leftIcon={<Ionicons name="checkmark" size={18} color="#fff" />}
                  onPress={() => onPicked(shot)}
                />
              </View>
            </>
          ) : (
            <>
              <Text style={styles.eyebrow}>How to take it</Text>
              <View style={[styles.box, styles.boxGuide, { width: boxW, height: boxH }]}>
                <GuideFrame frame={guide.frame} plate={guide.plate} width={boxW} height={boxH} />
              </View>
              <View style={styles.tips}>
                {(guide.tips || []).map((t) => (
                  <View key={t} style={styles.tip}>
                    <Ionicons name="checkmark-circle" size={18} color={colors.success} />
                    <Text style={styles.tipText}>{t}</Text>
                  </View>
                ))}
              </View>
              <Button
                label={guide.camera === 'front' ? 'Take selfie' : 'Take photo'}
                leftIcon={<Ionicons name="camera" size={18} color="#fff" />}
                onPress={openCamera}
              />
              <View style={[styles.row, { marginTop: 10 }]}>
                <Button
                  label="Choose from gallery"
                  variant="secondary"
                  size="sm"
                  style={{ flex: 1 }}
                  leftIcon={<Ionicons name="images-outline" size={16} color={colors.text} />}
                  onPress={openGallery}
                />
                {guide.pdf ? (
                  <Button
                    label="PDF"
                    variant="secondary"
                    size="sm"
                    style={{ flex: 0.6 }}
                    leftIcon={<Ionicons name="document-attach-outline" size={16} color={colors.text} />}
                    onPress={openPdf}
                  />
                ) : null}
              </View>
            </>
          )}
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  top: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingTop: 48, paddingBottom: 12,
  },
  topTitle: { flex: 1, textAlign: 'center', color: colors.text, fontSize: 17, fontFamily: fonts.displayBold },
  scroll: { paddingHorizontal: 20, paddingBottom: 40 },
  eyebrow: { ...type.eyebrow, color: colors.textMuted, marginBottom: 10 },
  center: { alignItems: 'center', justifyContent: 'center' },
  box: { borderRadius: 16, overflow: 'hidden', backgroundColor: colors.surfaceDark, marginBottom: 16 },
  boxGuide: { backgroundColor: '#3A332D' },
  plate: {
    position: 'absolute', borderWidth: 1.5, borderColor: colors.primary, borderRadius: 4,
    backgroundColor: 'rgba(242,101,34,0.25)', alignItems: 'center', justifyContent: 'center',
  },
  plateText: { color: '#fff', fontSize: 10, fontFamily: fonts.bodyBold },
  wheel: { position: 'absolute', borderWidth: 2, borderColor: LINE },
  textLine: { height: 4, borderRadius: 2, backgroundColor: LINE, opacity: 0.45 },
  tips: {
    backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border,
    padding: 14, gap: 10, marginBottom: 18,
  },
  tip: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tipText: { flex: 1, color: colors.text, fontSize: 14, fontFamily: fonts.bodySemibold },
  check: { color: colors.textMuted, fontSize: 14, fontFamily: fonts.body, marginBottom: 16, textAlign: 'center' },
  row: { flexDirection: 'row', gap: 10 },
  error: { color: colors.danger, fontSize: 13, fontFamily: fonts.body, marginTop: 12 },
});
