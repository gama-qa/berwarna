import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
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
import { AiInsightSheet } from '@/components/AiInsightSheet';
import { GuidanceNote, RegionOverlay, RegionPanel, visibleRegions } from '@/components/LiveRegions';
import { useProfile } from '@/components/ProfileProvider';
import { QualityBadge } from '@/components/QualityBadge';
import { ScanModeSwitch } from '@/components/ScanModeSwitch';
import { Screen } from '@/components/Screen';
import { TargetBox } from '@/components/TargetBox';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { EMPTY_DNA } from '@/services/colorDna';
import { analyzeImage } from '@/services/colorEngine';
import { setPersonalNotes, useDna } from '@/services/dna';
import { frameRectFromPoints, isLimitedRange, LIVE_PATCH, sampleYuvGrid, sampleYuvPatch, type YuvFrame } from '@/services/liveFrame';
import { createRegionTracker, GRID_COLS, gridRows, measureRegion, segmentGrid, type LiveRegion } from '@/services/liveRegions';
import {
  analysisShouldRun,
  CAMERA_HANDOVER_MS,
  cameraShouldRun,
  createPerfMeter,
  createStabilizer,
  LIVE_PERF_LOG,
  nextGridIntervalMs,
  nextIntervalMs,
  UNAVAILABLE,
  type LiveLabel,
} from '@/services/liveScan';
import { sceneStillCurrent, type SceneRegion } from '@/services/liveAiCore';
import { buildMemory } from '@/services/personalMemory';
import { useLiveAi } from '@/services/useLiveAi';
import { createGuidanceTracker, evaluateRegions, evaluateSingle, type PersonalColorGuidance } from '@/services/personalGuidance';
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
  // Color regions (several uniform areas at once) are optional; the reticle stays as the fallback.
  const [regionsOn, setRegionsOn] = useState(false);
  const [regions, setRegions] = useState<LiveRegion[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMap, setViewMap] = useState<Point[] | null>(null);
  const tracker = useMemo(() => createRegionTracker(), []);
  // Personal Color Memory for live guidance: rebuilt only when the profile or My Color DNA change, never per frame and
  // never from storage. The "Panduan warna personal" switch is the existing personalization flag (My Color DNA "catatan pribadi").
  const { record } = useProfile();
  const dna = useDna();
  const memory = useMemo(() => buildMemory(record, dna ?? EMPTY_DNA), [record, dna]);
  const personalOn = memory.preferences.personalizationEnabled;
  const guidanceTracker = useMemo(() => createGuidanceTracker(), []);
  const [guidance, setGuidance] = useState<PersonalColorGuidance[]>([]);
  const perf = useMemo(() => createPerfMeter((line) => console.log(`[LiveScan] perf ${line}`)), []);

  // Worklet-visible state: written from JS, read by the frame worklet without touching the JS thread.
  const enabled = useMemo(() => createSynchronizable(false), []);
  const lastRun = useMemo(() => createSynchronizable(0), []);
  const intervalMs = useMemo(() => createSynchronizable(125), []);
  const regionsEnabled = useMemo(() => createSynchronizable(false), []);
  const lastGrid = useMemo(() => createSynchronizable(0), []);
  const gridInterval = useMemo(() => createSynchronizable(300), []);
  const frames = useMemo(() => createSynchronizable(0), []);
  const framesSeen = useRef(0);

  const cameraRuns = cameraShouldRun({ focused, appActive, permitted: permission.hasPermission, hasDevice: device != null });
  const analyzing = analysisShouldRun(cameraRuns && started, paused);
  const analyzingRef = useRef(false);
  const regionsOnRef = useRef(false);
  const gridCols = GRID_COLS;
  const gridRowCount = container ? gridRows(GRID_COLS, container.height / container.width) : 40;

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
        setViewMap(null);
        setRegionsOn(false);
        tracker.clear();
        setRegions([]);
        guidanceTracker.clear();
        setGuidance([]);
        setSelectedId(null);
        stabilizer.clear();
        setLabel(UNAVAILABLE);
        stopSpeaking();
      };
    }, [stabilizer, tracker, guidanceTracker]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    analyzingRef.current = analyzing;
    enabled.setBlocking(analyzing);
  }, [analyzing, enabled]);

  // Regions are analyzed only while the toggle is on and analysis runs; turning them off forgets everything.
  useEffect(() => {
    regionsOnRef.current = regionsOn;
    regionsEnabled.setBlocking(regionsOn && analyzing);
    if (!regionsOn) {
      tracker.clear();
      setRegions([]);
      setSelectedId(null);
    }
  }, [regionsOn, analyzing, regionsEnabled, tracker]);

  // No camera (background, blur, error) = no stale label. A pause keeps the last label on purpose.
  useEffect(() => {
    if (!cameraRuns) {
      setStarted(false);
      stabilizer.clear();
      setLabel(UNAVAILABLE);
      tracker.clear();
      setRegions([]);
      guidanceTracker.clear();
      setGuidance([]);
      setSelectedId(null);
    }
  }, [cameraRuns, stabilizer, tracker, guidanceTracker]);

  // Readings stop arriving (camera interrupted, reticle left the frame): clear labels instead of keeping them.
  useEffect(() => {
    if (!analyzing) return;
    const id = setInterval(() => {
      const now = Date.now();
      const cleared = stabilizer.tick(now);
      if (cleared) setLabel(cleared);
      const expired = tracker.tick(now);
      if (expired) setRegions(expired);
      const faded = guidanceTracker.tick(now);
      if (faded) setGuidance(faded);
      if (LIVE_PERF_LOG) {
        const seen = frames.getDirty();
        perf.record('frames', 0, now, seen - framesSeen.current);
        framesSeen.current = seen;
      }
    }, 400);
    return () => clearInterval(id);
  }, [analyzing, stabilizer, tracker, guidanceTracker, perf, frames]);

  // A selected region that is gone (left the view, expired) is deselected, never kept as a ghost.
  useEffect(() => {
    if (selectedId && !visibleRegions(regions).some((r) => r.trackingId === selectedId)) setSelectedId(null);
  }, [regions, selectedId]);

  // Personal guidance is evaluated when the (already stabilized) regions or the personal data change, at most ~3 times a
  // second, and never in the camera loop. Switching it off or leaving region mode clears it at once.
  useEffect(() => {
    if (!regionsOn || !personalOn) {
      guidanceTracker.clear();
      setGuidance((prev) => (prev.length ? [] : prev));
      return;
    }
    const t0 = performance.now();
    const now = Date.now();
    const next = guidanceTracker.update(evaluateRegions(memory, regions, now), now);
    setGuidance((prev) => (prev.map((g) => g.id + g.message).join('|') === next.map((g) => g.id + g.message).join('|') ? prev : next));
    if (LIVE_PERF_LOG) perf.record('guidance', performance.now() - t0, now);
  }, [regionsOn, personalOn, regions, memory, guidanceTracker, perf]);

  const onPatch = useCallback(
    (data: number[], size: number, workletMs: number) => {
      if (!analyzingRef.current) return; // a reading that was in flight when the user paused or left
      const t0 = Date.now();
      const color = analyzeImage({ width: size, height: size, data: Uint8Array.from(data) }, palette, FULL_ROI);
      setLabel(stabilizer.push(color, t0));
      const ms = workletMs + (Date.now() - t0);
      intervalMs.setBlocking(nextIntervalMs(ms));
      if (LIVE_PERF_LOG) perf.record('reticle', ms, t0);
    },
    [stabilizer, intervalMs, perf],
  );

  // Grid of the whole view -> segmentation -> one Color Engine measurement per region -> tracking.
  const onGrid = useCallback(
    (rgb: number[], cols: number, rows: number, workletMs: number, frameAt: number) => {
      if (!analyzingRef.current || !regionsOnRef.current) return;
      const t0 = Date.now();
      const items = segmentGrid(rgb, cols, rows).map((region) => ({ region, color: measureRegion(rgb, region, palette) }));
      setRegions(tracker.update(items, frameAt));
      const ms = workletMs + (Date.now() - t0);
      gridInterval.setBlocking(nextGridIntervalMs(ms));
      if (LIVE_PERF_LOG) perf.record('regions', ms, t0);
    },
    [tracker, gridInterval, perf],
  );

  const onFrame = useCallback(
    (frame: Frame) => {
      'worklet';
      try {
        frames.setBlocking((n) => n + 1);
        if (!enabled.getDirty()) return;
        const begin = Date.now();
        const doCenter = corners != null && begin - lastRun.getDirty() >= intervalMs.getDirty();
        const doGrid = viewMap != null && regionsEnabled.getDirty() && begin - lastGrid.getDirty() >= gridInterval.getDirty();
        if (!doCenter && !doGrid) return;
        const planes = frame.getPlanes();
        if (planes.length < 3) return;
        const [py, pu, pv] = planes as [(typeof planes)[0], (typeof planes)[0], (typeof planes)[0]];
        const yuv: YuvFrame = {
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
        };
        if (doCenter && corners) {
          lastRun.setBlocking(begin);
          // reticle corners (camera space) -> raw buffer pixels; handles rotation, crop and mirroring
          const rect = frameRectFromPoints(
            corners.map((p) => frame.convertCameraPointToFramePoint(p)),
            frame.width,
            frame.height,
          );
          if (rect) scheduleOnRN(onPatch, sampleYuvPatch(yuv, rect, LIVE_PATCH), LIVE_PATCH, Date.now() - begin);
        }
        if (doGrid && viewMap) {
          lastGrid.setBlocking(begin);
          const t1 = Date.now();
          // view top-left / top-right / bottom-left (camera space) -> buffer: an affine map of the whole view
          const b = viewMap.map((p) => frame.convertCameraPointToFramePoint(p));
          const grid = sampleYuvGrid(yuv, b[0]!, b[1]!, b[2]!, gridCols, gridRowCount);
          scheduleOnRN(onGrid, grid, gridCols, gridRowCount, Date.now() - t1, begin);
        }
      } finally {
        frame.dispose(); // always: an undisposed frame stalls the camera pipeline
      }
    },
    [corners, viewMap, gridCols, gridRowCount, enabled, lastRun, intervalMs, regionsEnabled, lastGrid, gridInterval, frames, onPatch, onGrid],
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
      // Whole view for color regions: top-left, top-right, bottom-left (an affine map is enough for rotation/crop/mirror).
      const whole = [{ x: 0, y: 0 }, { x: container!.width, y: 0 }, { x: 0, y: container!.height }];
      setViewMap(whole.map((p) => cameraRef.current!.convertViewPointToCameraPoint(p)));
    } catch {
      // Preview not ready yet: no reading rather than a wrong one, and try again shortly (max ~10 s).
      setCorners(null);
      setViewMap(null);
      if (cornerTry >= 25) return;
      const timer = setTimeout(() => setCornerTry((n) => n + 1), 400);
      return () => clearTimeout(timer);
    }
  }, [started, box, container, cornerTry]);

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
      tracker.clear();
      setRegions([]);
      guidanceTracker.clear();
      setGuidance([]);
    }
    stopSpeaking();
    setPaused(!paused);
  };

  const result = label.result;
  const shown = visibleRegions(regions);
  // With regions on and at least one stable region, regions replace the reticle; otherwise the reticle is the fallback.
  const showRegions = regionsOn && shown.length > 0;
  const selected = shown.find((r) => r.trackingId === selectedId) ?? null;
  // "Analisis dengan AI" (Phase 3F): one snapshot + one on-device Qwen request per tap, outside the camera loop.
  const reticleRoi = useMemo(
    () => (box && container ? { x: box.x / container.width, y: box.y / container.height, width: box.size / container.width, height: box.size / container.height } : null),
    [box, container],
  );
  // The stabilized live measurements: only used when no snapshot can be taken (then the model gets no image).
  const liveScene = useMemo<SceneRegion[]>(
    () =>
      regionsOn && shown.length
        ? shown.flatMap((r) => (r.label.result ? [{ regionId: r.trackingId, result: r.label.result, bounds: r.bounds, anchor: r.centroid }] : []))
        : result
          ? [{ regionId: 'center', result, anchor: { x: 0.5, y: 0.5 } }]
          : [],
    [regionsOn, shown, result],
  );
  const ai = useLiveAi({ cameraRef, memory, mode: regionsOn ? 'multi' : 'single', reticle: reticleRoi, liveScene, active: cameraRuns });
  // The camera moved away from the analyzed scene: the insight is "previous", never a live overlay.
  const aiStale =
    !!ai.state.context &&
    !!ai.state.insight &&
    !sceneStillCurrent(ai.state.context, {
      centerColorId: result?.color_id ?? null,
      regionColorIds: shown.flatMap((r) => (r.label.result ? [r.label.result.color_id] : [])),
    });
  // One short personal note for the center color (single mode only), from the same engine and the same memory.
  const singleGuidance = useMemo(() => (showRegions ? null : evaluateSingle(memory, label, Date.now())), [memory, label, showRegions]);
  const spokenGuidance = (showRegions ? guidance.map((g) => g.message) : singleGuidance ? [singleGuidance.message] : []).join(' ');
  const baseSpeech = showRegions
    ? selected?.label.result
      ? `${selected.label.result.color_name}. Ini perkiraan dari kamera.`
      : `Wilayah warna: ${shown.map((r) => r.label.result?.color_name).filter(Boolean).join(', ')}. Ini perkiraan dari kamera.`
    : result
      ? `${result.color_name}. Ini perkiraan dari kamera.${label.state === 'uncertain' ? ' Hasil kurang pasti.' : ''}`
      : null;
  // Spoken only when the user taps "Bacakan"; the personal guidance is read after the colors, never on its own.
  const speakText = baseSpeech ? `${baseSpeech} ${spokenGuidance}`.trim() : null;
  const speak = () => {
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    if (!speakText) return;
    setSpeaking(true);
    void speakIndonesian(speakText, { onDone: () => setSpeaking(false), onError: () => setSpeaking(false) });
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
          Live Scan membaca warna langsung dari kamera di ponselmu. Gambar langsung tidak dikirim ke mana pun dan tidak disimpan. Foto hanya dikirim ke laptopmu saat kamu menekan Analisis AI.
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
      {/* The camera fills the whole screen; every control floats over it and stays small. */}
      <View style={styles.stage} onLayout={onLayout}>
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
        {showRegions && container ? (
          <RegionOverlay regions={shown} container={container} selectedId={selected?.trackingId ?? null} onSelect={setSelectedId} guidance={guidance} />
        ) : box ? (
          <TargetBox box={box} />
        ) : null}

        {!started && !problem ? (
          <View style={styles.busy} accessibilityLiveRegion="polite">
            <ActivityIndicator color="#FFFFFF" />
            <Text style={styles.busyText}>Menyiapkan kamera…</Text>
          </View>
        ) : null}

        <View style={styles.top} pointerEvents="box-none">
          <View style={styles.topRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Tutup kamera" onPress={close} hitSlop={4} style={styles.roundButton}>
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </Pressable>
            <ScanModeSwitch mode="live" compact />
            {device?.hasTorch ? (
              <Pressable
                accessibilityRole="switch"
                accessibilityLabel="Senter"
                accessibilityState={{ checked: torch }}
                hitSlop={4}
                onPress={() => {
                  setTorchUsed(true);
                  setTorch((value) => !value);
                }}
                style={[styles.roundButton, torch && styles.roundButtonActive]}
              >
                <Ionicons name={torch ? 'flashlight' : 'flashlight-outline'} size={20} color={torch ? colors.ink : '#FFFFFF'} />
              </Pressable>
            ) : (
              <View style={styles.roundButton} />
            )}
          </View>
          <View style={styles.chipRow} pointerEvents="box-none">
            <Pressable
              accessibilityRole="switch"
              accessibilityLabel="Wilayah warna"
              accessibilityHint="Menampilkan beberapa wilayah warna sekaligus di kamera"
              accessibilityState={{ checked: regionsOn }}
              onPress={() => setRegionsOn((value) => !value)}
              style={[styles.chip, regionsOn && styles.chipOn]}
            >
              <Ionicons name={regionsOn ? 'checkmark' : 'grid-outline'} size={16} color={regionsOn ? colors.ink : '#FFFFFF'} />
              <Text style={[styles.chipText, { color: regionsOn ? colors.ink : '#FFFFFF' }]}>Wilayah</Text>
            </Pressable>
            <Pressable
              accessibilityRole="switch"
              accessibilityLabel="Panduan warna personal"
              accessibilityHint="Menyorot warna yang kamu tandai sulit dibedakan. Sama dengan pengaturan catatan pribadi di My Color DNA."
              accessibilityState={{ checked: personalOn }}
              onPress={() => void setPersonalNotes(!personalOn).catch(() => undefined)}
              style={[styles.chip, personalOn && styles.chipOn]}
            >
              <Ionicons name={personalOn ? 'checkmark' : 'person-circle-outline'} size={16} color={personalOn ? colors.ink : '#FFFFFF'} />
              <Text style={[styles.chipText, { color: personalOn ? colors.ink : '#FFFFFF' }]}>Personal</Text>
            </Pressable>
            {paused ? (
              <View style={styles.pausedChip} accessible accessibilityLabel="Pemindaian dijeda">
                <Ionicons name="pause" size={14} color="#FFFFFF" />
                <Text style={styles.chipText}>Dijeda</Text>
              </View>
            ) : null}
          </View>
        </View>

        <View style={styles.panel}>
          {problem ? (
            <>
              <View style={styles.error} accessibilityLiveRegion="assertive">
                <Ionicons name="alert-circle" size={20} color="#FFFFFF" />
                <Text style={styles.errorText}>
                  {problem}
                  {error && !started ? ` (${error.slice(0, 140)})` : ''}
                </Text>
              </View>
              <Button label="Pakai Focus Scan" icon="camera-outline" variant="secondary" compact onPress={toFocusScan} />
            </>
          ) : (
            <>
              {showRegions ? (
                <ScrollView showsVerticalScrollIndicator={false} style={styles.regionScroll}>
                  <RegionPanel regions={shown} selectedId={selected?.trackingId ?? null} onSelect={setSelectedId} guidance={guidance} />
                </ScrollView>
              ) : (
                <View
                  style={styles.summary}
                  accessible
                  accessibilityLabel={
                    result
                      ? `Warna ${result.color_name}, perkiraan.${label.state === 'uncertain' ? ' Hasil kurang pasti.' : ''}${singleGuidance ? ` ${singleGuidance.message}` : ''}`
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
                          <Text style={type.caption} numberOfLines={1}>
                            Perkiraan · {result.measured_hex} · {result.family}
                          </Text>
                        </View>
                        {label.state === 'uncertain' ? <QualityBadge level="uncertain" /> : null}
                      </View>
                      {label.state === 'uncertain' && label.warning ? <Text style={type.caption}>{label.warning}</Text> : null}
                      <GuidanceNote guidance={singleGuidance ? [singleGuidance] : []} />
                    </>
                  ) : label.state === 'poor' ? (
                    <View style={styles.poorRow}>
                      <Ionicons name="alert-circle-outline" size={22} color={colors.error} />
                      <Text style={[type.body, styles.resultText]}>{label.warning ?? 'Belum bisa mengukur warna.'}</Text>
                    </View>
                  ) : (
                    <View style={styles.poorRow}>
                      {waiting ? <ActivityIndicator color={colors.ink} /> : <Ionicons name="scan-outline" size={22} color={colors.ink} />}
                      <Text style={[type.body, type.strong, styles.resultText]}>
                        {waiting ? 'Mengukur warna…' : regionsOn ? 'Mencari wilayah warna… Titik bidik tetap bisa dipakai.' : 'Arahkan kamera ke warna yang ingin kamu kenali.'}
                      </Text>
                    </View>
                  )}
                </View>
              )}

              <View style={styles.controls}>
                <Button
                  label={
                    ai.state.phase === 'processing'
                      ? 'Menganalisis…'
                      : ai.state.insight
                        ? aiStale
                          ? 'Analisis sebelumnya'
                          : 'Lihat analisis'
                        : 'Analisis AI'
                  }
                  icon="sparkles-outline"
                  variant="dark"
                  compact
                  disabled={!started}
                  onPress={() => (ai.state.phase === 'idle' ? void ai.analyze() : ai.open())}
                  style={styles.flex}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={paused ? 'Lanjutkan pemindaian' : 'Jeda pemindaian'}
                  onPress={togglePause}
                  style={[styles.iconButton, paused && styles.iconButtonOn]}
                >
                  <Ionicons name={paused ? 'play' : 'pause'} size={22} color={colors.ink} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={speaking ? 'Hentikan suara' : 'Bacakan hasil'}
                  accessibilityState={{ disabled: !speakText }}
                  disabled={!speakText}
                  onPress={speak}
                  style={[styles.iconButton, speaking && styles.iconButtonOn, !speakText && styles.iconButtonOff]}
                >
                  <Ionicons name={speaking ? 'stop' : 'volume-high-outline'} size={22} color={colors.ink} />
                </Pressable>
              </View>
            </>
          )}
        </View>
      </View>
      <AiInsightSheet
        state={ai.state}
        stale={aiStale}
        onClose={ai.close}
        onRetry={() => void ai.analyze()}
        onCancel={ai.cancel}
        onAsk={(q) => void ai.ask(q)}
        onOpenSetup={() => {
          ai.close();
          router.push('/model-setup');
        }}
      />
    </SafeAreaView>
  );
}

const SCRIM = 'rgba(0,0,0,0.5)';
const BUTTON = 44;

const styles = StyleSheet.create({
  dark: { flex: 1, backgroundColor: colors.camera },
  stage: { flex: 1, overflow: 'hidden', backgroundColor: '#000000' },
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: spacing.sm, paddingTop: spacing.sm, gap: spacing.sm },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roundButton: { width: BUTTON, height: BUTTON, borderRadius: BUTTON / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: SCRIM },
  roundButtonActive: { backgroundColor: colors.primary },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: spacing.ms, borderRadius: radius.pill, backgroundColor: SCRIM },
  chipOn: { backgroundColor: colors.primary },
  chipText: { ...type.caption, ...type.strong, color: '#FFFFFF' },
  pausedChip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: spacing.ms, borderRadius: radius.pill, backgroundColor: colors.error },
  busy: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  busyText: { ...type.body, color: '#FFFFFF' },
  // One compact card at the bottom: the result, then a single row of controls.
  panel: { position: 'absolute', left: spacing.sm, right: spacing.sm, bottom: spacing.sm, gap: spacing.sm, padding: spacing.ms, borderRadius: radius.lg, backgroundColor: 'rgba(255,255,255,0.96)' },
  summary: { gap: spacing.xs, justifyContent: 'center', minHeight: 52 },
  regionScroll: { maxHeight: 190, flexGrow: 0 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.ms },
  resultText: { flex: 1, gap: 2 },
  poorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  swatch: { width: 44, height: 44, borderRadius: radius.sm, borderWidth: 2, borderColor: colors.ink },
  colorName: { ...type.section, color: colors.ink },
  error: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.error, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.md },
  errorText: { ...type.body, color: '#FFFFFF', flexShrink: 1 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  iconButton: { width: MIN_TOUCH, height: MIN_TOUCH, borderRadius: MIN_TOUCH / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  iconButtonOn: { backgroundColor: colors.primary },
  iconButtonOff: { opacity: 0.4 },
  flex: { flex: 1 },
});
