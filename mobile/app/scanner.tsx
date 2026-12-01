import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Illustration } from '@/components/Illustration';
import { Screen } from '@/components/Screen';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { boxToRoi, centerBoxAt, type Box, type Size } from '@/services/roi';
import { setCurrentPhoto } from '@/services/session';

const GUIDE_FRACTION = 0.3; // guide side as a fraction of the shorter container side
const MAX_ANALYSIS_SIDE = 1280;

interface Photo {
  uri: string;
  width: number;
  height: number;
}

export default function ScannerScreen() {
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [focused, setFocused] = useState(true);
  const [cameraReady, setCameraReady] = useState(false);
  const [torch, setTorch] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [container, setContainer] = useState<Size | null>(null);
  const [box, setBox] = useState<Box | null>(null);

  // Only one camera preview may be active; unmount it when this screen loses focus.
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => {
        setFocused(false);
        setCameraReady(false);
        setTorch(false);
      };
    }, []),
  );

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setContainer({ width, height });
    const size = Math.round(Math.min(width, height) * GUIDE_FRACTION);
    setBox({ x: (width - size) / 2, y: (height - size) / 2, size });
  };

  const capture = async () => {
    if (!cameraRef.current || !cameraReady || capturing) return;
    setCapturing(true);
    setError(null);
    try {
      const shot = await cameraRef.current.takePictureAsync({ quality: 0.9, exif: false });
      if (!shot?.uri) throw new Error('no photo');
      // Downscale before on-device analysis. Rendering also bakes in orientation.
      const longest = Math.max(shot.width, shot.height);
      const context = ImageManipulator.manipulate(shot.uri);
      if (longest > MAX_ANALYSIS_SIDE) {
        context.resize(shot.width >= shot.height ? { width: MAX_ANALYSIS_SIDE, height: null } : { width: null, height: MAX_ANALYSIS_SIDE });
      }
      const rendered = await context.renderAsync();
      const saved = await rendered.saveAsync({ compress: 0.88, format: SaveFormat.JPEG });
      setPhoto({ uri: saved.uri, width: saved.width, height: saved.height });
      setTorch(false);
      if (container) {
        const size = Math.round(Math.min(container.width, container.height) * GUIDE_FRACTION);
        setBox({ x: (container.width - size) / 2, y: (container.height - size) / 2, size });
      }
    } catch {
      setError('Gagal mengambil foto. Coba lagi.');
    } finally {
      setCapturing(false);
    }
  };

  const moveBox = (event: GestureResponderEvent) => {
    if (!container || !box) return;
    const { locationX, locationY } = event.nativeEvent;
    setBox(centerBoxAt(locationX, locationY, box.size, container));
  };

  const analyze = () => {
    if (!photo || !box || !container) return;
    const roi = boxToRoi(box, container, { width: photo.width, height: photo.height });
    setCurrentPhoto({ uri: photo.uri, width: photo.width, height: photo.height, roi });
    router.push('/result');
  };

  const retake = () => {
    setPhoto(null);
    setError(null);
  };

  const close = () => (router.canGoBack() ? router.back() : router.replace('/home'));

  if (!permission) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.text} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <Screen
        footer={
          <>
            {permission.canAskAgain ? (
              <Button label="Izinkan kamera" icon="camera-outline" onPress={requestPermission} />
            ) : (
              <Button label="Buka pengaturan" icon="settings-outline" onPress={() => Linking.openSettings()} />
            )}
            <Button label="Kembali" variant="secondary" onPress={close} />
          </>
        }
      >
        <Illustration name="cameraGuide" size={220} />
        <Text style={type.title} accessibilityRole="header">
          Berwarna membutuhkan akses kamera
        </Text>
        <Text style={type.bodySecondary}>
          Kamera dipakai untuk memotret benda yang ingin kamu ketahui warnanya. Foto dianalisis langsung di ponselmu,
          tidak dikirim ke mana pun, dan tidak disimpan permanen.
        </Text>
        {!permission.canAskAgain ? (
          <Text style={type.bodySecondary}>Izin kamera ditolak. Aktifkan izin kamera untuk Berwarna di pengaturan ponsel.</Text>
        ) : null}
      </Screen>
    );
  }

  return (
    <SafeAreaView style={styles.dark} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Tutup kamera" onPress={close} style={styles.roundButton}>
          <Ionicons name="close" size={26} color="#FFFFFF" />
        </Pressable>
        <Text style={styles.topTitle}>{photo ? 'Pilih area warna' : 'Pindai warna'}</Text>
        {!photo ? (
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Senter"
            accessibilityState={{ checked: torch }}
            onPress={() => setTorch((value) => !value)}
            style={[styles.roundButton, torch && styles.roundButtonActive]}
          >
            <Ionicons name={torch ? 'flashlight' : 'flashlight-outline'} size={22} color={torch ? colors.text : '#FFFFFF'} />
          </Pressable>
        ) : (
          <View style={styles.roundButton} />
        )}
      </View>

      <View style={styles.viewport} onLayout={onLayout}>
        {photo ? (
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={moveBox}
            accessibilityRole="adjustable"
            accessibilityLabel="Foto hasil kamera. Ketuk untuk memindahkan kotak bidik."
          >
            <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          </Pressable>
        ) : focused ? (
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torch}
            onCameraReady={() => setCameraReady(true)}
            onMountError={() => setError('Kamera tidak dapat dibuka. Tutup aplikasi kamera lain lalu coba lagi.')}
          />
        ) : null}

        {box ? (
          <View
            pointerEvents="none"
            style={[styles.guide, { left: box.x, top: box.y, width: box.size, height: box.size }]}
          >
            <View style={styles.guideInner} />
          </View>
        ) : null}

        {capturing ? (
          <View style={styles.busy}>
            <ActivityIndicator size="large" color="#FFFFFF" />
            <Text style={styles.busyText}>Memproses foto…</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.bottom}>
        {error ? (
          <Text style={styles.error} accessibilityLiveRegion="assertive">
            {error}
          </Text>
        ) : (
          <Text style={styles.hint}>
            {photo
              ? 'Ketuk foto untuk memindahkan kotak ke bagian warna yang ingin dikenali.'
              : 'Posisikan satu bagian warna benda di dalam kotak. Gunakan cahaya yang cukup.'}
          </Text>
        )}

        {photo ? (
          <View style={styles.reviewActions}>
            <Button label="Ambil ulang" variant="inverse" icon="camera-reverse-outline" onPress={retake} style={styles.flex} />
            <Button label="Analisis" variant="secondary" icon="color-palette-outline" onPress={analyze} style={styles.flex} />
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Ambil foto"
            accessibilityState={{ disabled: !cameraReady || capturing }}
            disabled={!cameraReady || capturing}
            onPress={capture}
            style={({ pressed }) => [styles.shutter, (!cameraReady || capturing) && { opacity: 0.5 }, pressed && { transform: [{ scale: 0.96 }] }]}
          >
            <View style={styles.shutterInner} />
          </Pressable>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  dark: { flex: 1, backgroundColor: '#0E0E0E' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  topTitle: { color: '#FFFFFF', fontSize: 17, fontWeight: '600' },
  roundButton: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundButtonActive: { backgroundColor: colors.accent },
  viewport: { flex: 1, overflow: 'hidden', backgroundColor: '#000000' },
  guide: { position: 'absolute', borderWidth: 3, borderColor: '#FFFFFF', borderRadius: radius.md },
  guideInner: { flex: 1, margin: 2, borderWidth: 1, borderColor: '#000000', borderRadius: radius.md - 3, opacity: 0.6 },
  busy: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  busyText: { color: '#FFFFFF', fontSize: 16 },
  bottom: { padding: spacing.lg, gap: spacing.md, alignItems: 'center' },
  hint: { color: '#FFFFFF', fontSize: 15, lineHeight: 22, textAlign: 'center' },
  error: { color: '#FFFFFF', backgroundColor: colors.danger, padding: spacing.sm, borderRadius: radius.sm, fontSize: 15, textAlign: 'center' },
  shutter: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: { width: 62, height: 62, borderRadius: 31, backgroundColor: '#FFFFFF' },
  reviewActions: { flexDirection: 'row', gap: spacing.sm, alignSelf: 'stretch' },
  flex: { flex: 1 },
});
