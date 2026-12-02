import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Camera,
  useCameraDevice,
  useCameraPermission,
  useFrameOutput,
  type CameraRef,
  type Frame,
  type Point,
} from 'react-native-vision-camera';
import { createSynchronizable, scheduleOnRN } from 'react-native-worklets';

import { Button } from '@/components/Button';
import { Illustration } from '@/components/Illustration';
import { QualityBadge } from '@/components/QualityBadge';
import { ScanModeSwitch } from '@/components/ScanModeSwitch';
import { Screen } from '@/components/Screen';
import { TargetBox } from '@/components/TargetBox';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { analyzeImage } from '@/services/colorEngine';
import { frameRectFromPoints, isLimitedRange, LIVE_PATCH, sampleYuvPatch } from '@/services/liveFrame';
import {
  analysisShouldRun,
  CAMERA_HANDOVER_MS,
  cameraShouldRun,
  createStabilizer,
  nextIntervalMs,
  UNAVAILABLE,
  type LiveLabel,
} from '@/services/liveScan';
import type { Box, Size } from '@/services/roi';
import { palette } from '@/services/scan';
import { speakIndonesian, stopSpeaking } from '@/services/speech';

const GUIDE_FRACTION = 0.26;
const FULL_ROI = { x: 0, y: 0, width: 1, height: 1 };
const noop = () => undefined;

/**
 * Live Scan: continuous color name from the camera preview's own frames (Vision Camera frame output, YUV).
 * Per analyzed frame only a LIVE_PATCH x LIVE_PATCH RGB patch under the reticle leaves the camera thread; the
 * existing Color Engine measures it. No photo is taken, nothing is stored, no AI or network is involved.
 */
export default function LiveScanScreen() {
  const router = useRouter();
  const permission = useCameraPermission();
  const device = useCameraDevice('back');
  const cameraRef = useRef<CameraRef>(null);
  const stabilizer = useMemo(() => createStabilizer(), []);

  const [focused, setFocused] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [paused, setPaused] = useState(false);
  const [torch, setTorch] = useState(false);
  // torchMode is sent only once the torch was used: a constant 'off' makes CameraX reject while the session reconfigures.
  const [torchUsed, setTorchUsed] = useState(false);
  const [started, setStarted] = useState(false);
  // Last camera error. Not fatal on its own: the camera stays mounted and the banner shows only if the preview never starts.
  const [error, setError] = useState<string | null>(null);
  const [cornerTry, setCornerTry] = useState(0);
  const [container, setContainer] = useState<Size | null>(null);
  const [corners, setCorners] = useState<Point[] | null>(null);
  const [label, setLabel] = useState<LiveLabel>(UNAVAILABLE);
  const [speaking, setSpeaking] = useState(false);

  // Worklet-visible state: written from JS, read by the frame worklet without touching the JS thread.
  const enabled = useMemo(() => createSynchronizable(false), []);
  const lastRun = useMemo(() => createSynchronizable(0), []);
  const intervalMs = useMemo(() => createSynchronizable(125), []);

  const cameraRuns = cameraShouldRun({ focused, appActive, permitted: permission.hasPermission, hasDevice: device != null });
  const analyzing = analysisShouldRun(cameraRuns && started, paused);
  const analyzingRef = useRef(false);

  // The camera is released as soon as this screen loses focus (other scanner, result, background).
  useFocusEffect(
    useCallback(() => {
      // After a mode switch the other screen's camera session is still closing: wait before opening ours.
      const timer = setTimeout(() => setFocused(true), CAMERA_HANDOVER_MS);
      return () => {
        clearTimeout(timer);
        setFocused(false);
        setStarted(false);
        setPaused(false);
        setTorch(false);
        setTorchUsed(false);
        setError(null);
        setCorners(null);
        stabilizer.clear();
        setLabel(UNAVAILABLE);
        stopSpeaking();
      };
    }, [stabilizer]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    analyzingRef.current = analyzing;
    enabled.setBlocking(analyzing);
  }, [analyzing, enabled]);

  // No camera (background, blur, error) = no stale label. A pause keeps the last label on purpose.
  useEffect(() => {
    if (!cameraRuns) {
      setStarted(false);
      stabilizer.clear();
      setLabel(UNAVAILABLE);
    }
  }, [cameraRuns, stabilizer]);

  // Readings stop arriving (camera interrupted, reticle left the frame): clear the label instead of keeping it.
  useEffect(() => {
    if (!analyzing) return;
    const id = setInterval(() => {
      const cleared = stabilizer.tick(Date.now());
      if (cleared) setLabel(cleared);
    }, 400);
    return () => clearInterval(id);
  }, [analyzing, stabilizer]);

  const onPatch = useCallback(
    (data: number[], size: number, workletMs: number) => {
      if (!analyzingRef.current) return; // a reading that was in flight when the user paused or left
      const t0 = Date.now();
      const color = analyzeImage({ width: size, height: size, data: Uint8Array.from(data) }, palette, FULL_ROI);
      setLabel(stabilizer.push(color, t0));
      intervalMs.setBlocking(nextIntervalMs(workletMs + (Date.now() - t0)));
    },
    [stabilizer, intervalMs],
  );

  const onFrame = useCallback(
    (frame: Frame) => {
      'worklet';
      try {
        if (!corners || !enabled.getDirty()) return;
        const begin = Date.now();
        if (begin - lastRun.getDirty() < intervalMs.getDirty()) return;
        lastRun.setBlocking(begin);
        const planes = frame.getPlanes();
        if (planes.length < 3) return;
        // reticle corners (camera space) -> raw buffer pixels; handles rotation, crop and mirroring
        const rect = frameRectFromPoints(
          corners.map((p) => frame.convertCameraPointToFramePoint(p)),
          frame.width,
          frame.height,
        );
        if (!rect) return;
        const [py, pu, pv] = planes as [(typeof planes)[0], (typeof planes)[0], (typeof planes)[0]];
        const patch = sampleYuvPatch(
          {
            y: new Uint8Array(py.getPixelBuffer()),
            u: new Uint8Array(pu.getPixelBuffer()),
            v: new Uint8Array(pv.getPixelBuffer()),
            yRow: py.bytesPerRow,
            uRow: pu.bytesPerRow,
            vRow: pv.bytesPerRow,
            yPx: Math.round(py.bytesPerRow / py.width),
            uPx: Math.round(pu.bytesPerRow / pu.width),
            vPx: Math.round(pv.bytesPerRow / pv.width),
            width: frame.width,
            height: frame.height,
            limitedRange: isLimitedRange(frame.pixelFormat),
          },
          rect,
          LIVE_PATCH,
        );
        scheduleOnRN(onPatch, patch, LIVE_PATCH, Date.now() - begin);
      } finally {
        frame.dispose(); // always: an undisposed frame stalls the camera pipeline
      }
    },
    [corners, enabled, lastRun, intervalMs, onPatch],
  );

  const frameOutput = useFrameOutput({ pixelFormat: 'yuv', targetResolution: { width: 640, height: 480 }, onFrame, onFrameDropped: noop });
  const outputs = useMemo(() => [frameOutput], [frameOutput]);

  // The reticle: same box drawn on screen and mapped to the frame, so what you see is what is measured.
  const box = useMemo<Box | null>(() => {
    if (!container) return null;
    const size = Math.round(Math.min(container.width, container.height) * GUIDE_FRACTION);
    return { x: (container.width - size) / 2, y: (container.height - size) / 2, size };
  }, [container]);

  useEffect(() => {
    if (!started || !box || !cameraRef.current) return;
    try {
      const s = box.size;
      const view = [
        { x: box.x, y: box.y },
        { x: box.x + s, y: box.y },
        { x: box.x + s, y: box.y + s },
        { x: box.x, y: box.y + s },
      ];
      setCorners(view.map((p) => cameraRef.current!.convertViewPointToCameraPoint(p)));
    } catch {
      // Preview not ready yet: no reading rather than a wrong one, and try again shortly (max ~10 s).
      setCorners(null);
      if (cornerTry >= 25) return;
      const timer = setTimeout(() => setCornerTry((n) => n + 1), 400);
      return () => clearTimeout(timer);
    }
  }, [started, box, cornerTry]);

  // A running preview means any earlier error was transient.
  useEffect(() => {
    if (started) setError(null);
  }, [started]);

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setContainer({ width, height });
  };

  const close = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const toFocusScan = () => router.replace({ pathname: '/scanner', params: { switched: '1' } });

  const togglePause = () => {
    if (paused) {
      stabilizer.clear(); // fresh readings after resuming, never the label from before the pause
      setLabel(UNAVAILABLE);
    }
    stopSpeaking();
    setPaused(!paused);
  };

  const result = label.result;
  const speak = () => {
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    if (!result) return;
    setSpeaking(true);
    void speakIndonesian(`${result.color_name}. Ini perkiraan dari kamera.${label.state === 'uncertain' ? ' Hasil kurang pasti.' : ''}`, {
      onDone: () => setSpeaking(false),
      onError: () => setSpeaking(false),
    });
  };

  if (!permission.hasPermission) {
    return (
      <Screen
        footer={
          <>
            {permission.canRequestPermission ? (
              <Button label="Izinkan kamera" icon="camera-outline" onPress={() => void permission.requestPermission()} />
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
          Live Scan membaca warna langsung dari kamera di ponselmu. Gambar tidak dikirim ke mana pun dan tidak disimpan.
        </Text>
        {!permission.canRequestPermission ? (
          <Text style={type.bodySecondary}>Izin kamera ditolak. Aktifkan izin kamera untuk Berwarna di pengaturan ponsel.</Text>
        ) : null}
      </Screen>
    );
  }

  const problem = !device
    ? 'Kamera belakang tidak ditemukan di perangkat ini.'
    : error && !started
      ? 'Kamera tidak dapat dibuka. Tutup aplikasi kamera lain lalu coba lagi.'
      : null;
  const waiting = !problem && analyzing && label.state === 'unavailable';

  return (
    <SafeAreaView style={styles.dark} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Tutup kamera" onPress={close} style={styles.roundButton}>
          <Ionicons name="close" size={26} color="#FFFFFF" />
        </Pressable>
        <Text style={styles.topTitle} accessibilityRole="header">
          Pindai warna
        </Text>
        {device?.hasTorch ? (
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Senter"
            accessibilityState={{ checked: torch }}
            onPress={() => {
              setTorchUsed(true);
              setTorch((value) => !value);
            }}
            style={[styles.roundButton, torch && styles.roundButtonActive]}
          >
            <Ionicons name={torch ? 'flashlight' : 'flashlight-outline'} size={22} color={torch ? colors.ink : '#FFFFFF'} />
          </Pressable>
        ) : (
          <View style={styles.roundPlaceholder} />
        )}
      </View>
      <ScanModeSwitch mode="live" />

      <View style={styles.viewport} onLayout={onLayout}>
        {focused && device ? (
          <Camera
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            device={device}
            isActive={cameraRuns}
            outputs={outputs}
            resizeMode="cover"
            torchMode={torchUsed ? (torch ? 'on' : 'off') : undefined}
            onPreviewStarted={() => setStarted(true)}
            onStarted={() => setStarted(true)}
            onPreviewStopped={() => setStarted(false)}
            onError={(e) => {
              console.warn('[LiveScan] camera error:', e?.message ?? e);
              setError(e?.message ?? 'unknown');
            }}
          />
        ) : null}
        {box ? <TargetBox box={box} /> : null}

        <View style={styles.statusChip} accessible accessibilityLabel={paused ? 'Pemindaian dijeda' : analyzing ? 'Pemindaian langsung aktif' : 'Kamera belum aktif'}>
          <Ionicons name={paused ? 'pause' : analyzing ? 'radio-outline' : 'time-outline'} size={16} color="#FFFFFF" />
          <Text style={styles.statusText}>{paused ? 'Dijeda' : analyzing ? 'Langsung' : 'Menyiapkan'}</Text>
        </View>

        {!started && !problem ? (
          <View style={styles.busy} accessibilityLiveRegion="polite">
            <ActivityIndicator color="#FFFFFF" />
            <Text style={styles.busyText}>Menyiapkan kamera…</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.bottom}>
        {problem ? (
          <View style={styles.error} accessibilityLiveRegion="assertive">
            <Ionicons name="alert-circle" size={20} color="#FFFFFF" />
            <Text style={styles.errorText}>
              {problem}
              {error && !started ? ` (${error.slice(0, 140)})` : ''}
            </Text>
          </View>
        ) : (
          <View
            style={styles.card}
            accessible
            accessibilityLabel={
              result
                ? `Warna ${result.color_name}, perkiraan.${label.state === 'uncertain' ? ' Hasil kurang pasti.' : ''}`
                : label.state === 'poor'
                  ? (label.warning ?? 'Belum bisa mengukur warna.')
                  : waiting
                    ? 'Mengukur warna'
                    : 'Arahkan kamera ke warna yang ingin kamu kenali.'
            }
          >
            {result ? (
              <>
                <View style={styles.resultRow}>
                  <View style={[styles.swatch, { backgroundColor: result.measured_hex }]} />
                  <View style={styles.resultText}>
                    <Text style={styles.colorName} numberOfLines={2}>
                      {result.color_name}
                    </Text>
                    <Text style={type.caption}>
                      Perkiraan · {result.measured_hex} · kelompok {result.family}
                    </Text>
                  </View>
                </View>
                {label.state === 'uncertain' ? (
                  <>
                    <QualityBadge level="uncertain" />
                    {label.warning ? <Text style={type.caption}>{label.warning}</Text> : null}
                  </>
                ) : null}
              </>
            ) : label.state === 'poor' ? (
              <View style={styles.poorRow}>
                <Ionicons name="alert-circle-outline" size={24} color={colors.error} />
                <Text style={[type.body, styles.resultText]}>{label.warning ?? 'Belum bisa mengukur warna.'}</Text>
              </View>
            ) : (
              <View style={styles.poorRow}>
                {waiting ? <ActivityIndicator color={colors.ink} /> : <Ionicons name="scan-outline" size={24} color={colors.ink} />}
                <Text style={[type.body, type.strong, styles.resultText]}>
                  {waiting ? 'Mengukur warna…' : 'Arahkan kamera ke warna yang ingin kamu kenali.'}
                </Text>
              </View>
            )}
          </View>
        )}

        <View style={styles.actions}>
          <Button
            label={paused ? 'Lanjutkan' : 'Jeda'}
            icon={paused ? 'play' : 'pause'}
            variant="inverse"
            disabled={!!problem}
            onPress={togglePause}
            style={styles.flex}
          />
          <Button
            label={speaking ? 'Hentikan' : 'Bacakan'}
            icon={speaking ? 'stop' : 'volume-high-outline'}
            disabled={!result}
            onPress={speak}
            style={styles.flex}
          />
        </View>
        {problem ? <Button label="Pakai Focus Scan" icon="camera-outline" variant="secondary" onPress={toFocusScan} /> : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  dark: { flex: 1, backgroundColor: colors.camera },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  topTitle: { ...type.button, color: '#FFFFFF' },
  roundButton: { width: MIN_TOUCH, height: MIN_TOUCH, borderRadius: MIN_TOUCH / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  roundPlaceholder: { width: MIN_TOUCH, height: MIN_TOUCH },
  roundButtonActive: { backgroundColor: colors.primary },
  viewport: { flex: 1, overflow: 'hidden', backgroundColor: '#000000', marginHorizontal: spacing.sm, marginTop: spacing.sm, borderRadius: radius.lg },
  statusChip: { position: 'absolute', top: spacing.sm, left: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.ms, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.scrim },
  statusText: { ...type.caption, ...type.strong, color: '#FFFFFF' },
  busy: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  busyText: { ...type.body, color: '#FFFFFF' },
  bottom: { paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.md, gap: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm, minHeight: 88, justifyContent: 'center' },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  resultText: { flex: 1, gap: 2 },
  poorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  swatch: { width: 56, height: 56, borderRadius: radius.md, borderWidth: 2, borderColor: colors.ink },
  colorName: { ...type.title, color: colors.ink },
  error: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.error, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.md },
  errorText: { ...type.body, color: '#FFFFFF', flexShrink: 1 },
  actions: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
});
