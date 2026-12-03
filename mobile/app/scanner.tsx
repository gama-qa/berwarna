import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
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
import { ScanModeSwitch } from '@/components/ScanModeSwitch';
import { TargetBox } from '@/components/TargetBox';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { CAMERA_HANDOVER_MS } from '@/services/liveScan';
import { boxToRoi, centerBoxAt, type Box, type Size } from '@/services/roi';
import { useProfile } from '@/components/ProfileProvider';
import { measureSubject } from '@/services/scan';
import { isCompareSlot, setCompareSlot, setCurrentPhoto } from '@/services/session';

const GUIDE_FRACTION = 0.3; // guide side as a fraction of the shorter container side
const MAX_ANALYSIS_SIDE = 1280;

interface Photo {
  uri: string;
  width: number;
  height: number;
}

export default function ScannerScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  // ?target=a|b: measure for Color Compare and go back, instead of opening the result screen.
  // ?switched=1: arrived from Pindai Objek, whose camera session is still closing (see CAMERA_HANDOVER_MS).
  const { target, switched } = useLocalSearchParams<{ target?: string; switched?: string }>();
  const { profile } = useProfile();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [focused, setFocused] = useState(!switched);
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
      // Never two camera sessions at once: after a mode switch wait for the other screen to release its camera.
      const timer = switched ? setTimeout(() => setFocused(true), CAMERA_HANDOVER_MS) : undefined;
      if (!switched) setFocused(true);
      return () => {
        clearTimeout(timer);
        setFocused(false);
        setCameraReady(false);
        setTorch(false);
      };
    }, [switched]),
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

  const analyze = async () => {
    if (!photo || !box || !container || capturing) return;
    const roi = boxToRoi(box, container, { width: photo.width, height: photo.height });
    const captured = { uri: photo.uri, width: photo.width, height: photo.height, roi, source: 'camera' as const };
    if (isCompareSlot(target)) {
      setCapturing(true);
      try {
        const subject = await measureSubject(captured, profile);
        // Closed while measuring: don't fill the slot, and don't pop a second screen.
        if (!navigation.isFocused()) return;
        setCompareSlot(target, subject);
        router.back();
      } catch {
        setError('Warna tidak dapat diukur dari foto ini. Coba ambil foto lagi.');
      } finally {
        setCapturing(false);
      }
      return;
    }
    setCurrentPhoto(captured);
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
        <ActivityIndicator color={colors.ink} />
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
        <Illustration name="onboardingScan" size={240} />
        <Text style={type.title} accessibilityRole="header">
          Berwarna membutuhkan akses kamera
        </Text>
        <Text style={type.bodySecondary}>
          Kamera dipakai untuk memotret benda yang ingin kamu ketahui warnanya. Warna diukur langsung di ponselmu. Untuk
          penjelasan AI, foto kecil dikirim ke laptopmu di jaringan yang sama (bukan ke internet). Foto tidak disimpan permanen kecuali kamu
          menyimpan benda ke koleksi.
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
        <Text style={styles.topTitle} accessibilityRole="header">
          {photo ? 'Pilih area warna' : 'Pindai presisi'}
        </Text>
        {!photo ? (
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Senter"
            accessibilityState={{ checked: torch }}
            onPress={() => setTorch((value) => !value)}
            style={[styles.roundButton, torch && styles.roundButtonActive]}
          >
            <Ionicons name={torch ? 'flashlight' : 'flashlight-outline'} size={22} color={torch ? colors.ink : '#FFFFFF'} />
          </Pressable>
        ) : (
          <View style={styles.roundPlaceholder} />
        )}
      </View>
      {!photo && !isCompareSlot(target) ? <ScanModeSwitch mode="precise" /> : null}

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

        {box ? <TargetBox box={box} /> : null}

        {!photo && focused && !cameraReady && !error ? (
          <View style={styles.busy} accessibilityLiveRegion="polite">
            <ActivityIndicator color="#FFFFFF" />
            <Text style={styles.busyText}>Menyiapkan kamera…</Text>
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
          <View style={styles.error} accessibilityLiveRegion="assertive">
            <Ionicons name="alert-circle" size={20} color="#FFFFFF" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : photo ? (
          <Text style={styles.hint}>Ketuk foto untuk memindahkan kotak ke bagian warna yang ingin dikenali.</Text>
        ) : (
          <View style={styles.hintBlock}>
            <Text style={styles.hintStrong}>Arahkan kamera ke warna yang ingin kamu kenali.</Text>
            <Text style={styles.hint}>Letakkan warnanya di dalam kotak. Gunakan cahaya yang cukup.</Text>
          </View>
        )}

        {photo ? (
          <View style={styles.reviewActions}>
            <Button label="Ambil ulang" variant="inverse" icon="camera-reverse-outline" onPress={retake} style={styles.flex} />
            <Button
              label={isCompareSlot(target) ? `Pakai untuk benda ${target.toUpperCase()}` : 'Kenali warna'}
              icon="color-palette-outline"
              onPress={analyze}
              loading={capturing}
              style={styles.flex}
            />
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  dark: { flex: 1, backgroundColor: colors.camera },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  topTitle: { ...type.button, color: '#FFFFFF' },
  roundButton: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  roundPlaceholder: { width: MIN_TOUCH, height: MIN_TOUCH },
  roundButtonActive: { backgroundColor: colors.primary },
  viewport: { flex: 1, overflow: 'hidden', backgroundColor: '#000000', marginHorizontal: spacing.sm, borderRadius: radius.lg },
  busy: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  busyText: { ...type.body, color: '#FFFFFF' },
  bottom: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.lg, gap: spacing.md, alignItems: 'center' },
  hintBlock: { gap: spacing.xs, alignItems: 'center' },
  hintStrong: { ...type.body, ...type.strong, color: '#FFFFFF', textAlign: 'center' },
  hint: { ...type.caption, color: 'rgba(255,255,255,0.82)', textAlign: 'center' },
  error: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.error,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  errorText: { ...type.body, color: '#FFFFFF', flexShrink: 1 },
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
