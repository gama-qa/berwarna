import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Illustration } from '@/components/Illustration';
import { Screen } from '@/components/Screen';
import { ScanModeSwitch } from '@/components/ScanModeSwitch';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { CAMERA_HANDOVER_MS } from '@/services/liveScan';
import { TargetBox } from '@/components/TargetBox';
import { boxToRoi, type Box, type Size } from '@/services/roi';
import { setCurrentPhoto } from '@/services/session';

const GUIDE_FRACTION = 0.72; // large framing guide: one object should fill it (it is not a detected box)
const MAX_ANALYSIS_SIDE = 1280;

interface Photo {
  uri: string;
  width: number;
  height: number;
}

export default function ObjectScanScreen() {
  const router = useRouter();
  // ?switched=1: arrived from Pindai Presisi, whose camera session is still closing (see CAMERA_HANDOVER_MS).
  const { switched } = useLocalSearchParams<{ switched?: string }>();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [focused, setFocused] = useState(!switched);
  const [cameraReady, setCameraReady] = useState(false);
  const [torch, setTorch] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [container, setContainer] = useState<Size | null>(null);
  const [box, setBox] = useState<Box | null>(null);

  // Only one camera preview may be active; unmount it when this screen loses focus.
  useFocusEffect(
    useCallback(() => {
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

  // One photo per tap. The whole scene goes to the AI; the target is described as "near the centre", so no preview-to-photo
  // mapping is claimed. The result screen does the analysis (one request, cancellable, stale-safe).
  const capture = async () => {
    if (!cameraRef.current || !cameraReady || capturing || !container || !box) return;
    setCapturing(true);
    setError(null);
    try {
      const shot = await cameraRef.current.takePictureAsync({ quality: 0.9, exif: false });
      if (!shot?.uri) throw new Error('no photo');
      const longest = Math.max(shot.width, shot.height);
      const context = ImageManipulator.manipulate(shot.uri);
      if (longest > MAX_ANALYSIS_SIDE) {
        context.resize(shot.width >= shot.height ? { width: MAX_ANALYSIS_SIDE, height: null } : { width: null, height: MAX_ANALYSIS_SIDE });
      }
      const rendered = await context.renderAsync();
      const saved = await rendered.saveAsync({ compress: 0.88, format: SaveFormat.JPEG });
      const roi = boxToRoi(box, container, { width: saved.width, height: saved.height });
      setCurrentPhoto({ uri: saved.uri, width: saved.width, height: saved.height, roi, source: 'camera' });
      setTorch(false);
      router.push('/object-result');
    } catch {
      setError('Gagal mengambil foto. Coba lagi.');
    } finally {
      setCapturing(false);
    }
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
          Kamera dipakai untuk memotret satu benda yang ingin kamu ketahui warnanya. Setiap kali kamu menekan tombol foto, satu foto kecil
          dikirim ke laptopmu di jaringan yang sama (bukan ke internet) agar AI bisa menjelaskan warnanya. Tidak ada yang dikirim terus-menerus,
          dan foto tidak disimpan permanen.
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
          Pindai objek
        </Text>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="Senter"
          accessibilityState={{ checked: torch }}
          onPress={() => setTorch((value) => !value)}
          style={[styles.roundButton, torch && styles.roundButtonActive]}
        >
          <Ionicons name={torch ? 'flashlight' : 'flashlight-outline'} size={22} color={torch ? colors.ink : '#FFFFFF'} />
        </Pressable>
      </View>
      <ScanModeSwitch mode="object" />

      <View style={styles.viewport} onLayout={onLayout}>
        {focused ? (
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

        {focused && !cameraReady && !error ? (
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
        ) : (
          <View style={styles.hintBlock}>
            <Text style={styles.hintStrong}>Arahkan kamera ke benda yang ingin kamu kenali.</Text>
            <Text style={styles.hint}>Letakkan satu benda di tengah kotak, sebisa mungkin memenuhi kotak. Gunakan cahaya yang cukup.</Text>
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Ambil foto benda"
          accessibilityHint="Mengambil satu foto lalu mengirimnya ke AI untuk dikenali"
          accessibilityState={{ disabled: !cameraReady || capturing }}
          disabled={!cameraReady || capturing}
          onPress={capture}
          style={({ pressed }) => [styles.shutter, (!cameraReady || capturing) && { opacity: 0.5 }, pressed && { transform: [{ scale: 0.96 }] }]}
        >
          <View style={styles.shutterInner} />
        </Pressable>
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
});
