import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Image, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import { Button } from '@/components/Button';
import { useProfile } from '@/components/ProfileProvider';
import { SurfaceEstimateCard } from '@/components/SurfaceEstimateCard';
import { QualityBadge } from '@/components/QualityBadge';
import { Screen } from '@/components/Screen';
import { useReducedMotion } from '@/components/useReducedMotion';
import { DIGITAL_IMAGE_NOTE } from '@/constants/notes';
import { PERSONAL_VARIATION_NOTE, PROFILES } from '@/constants/profiles';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { roiToContainBox, type Size } from '@/services/roi';
import { explainColor, measureColor, ScanError } from '@/services/scan';
import { statementFor } from '@/services/colorDna';
import { measurementFromResult } from '@/services/compareColors';
import { paletteColor, useDna } from '@/services/dna';
import { getAiContext } from '@/services/personalContext';
import { getCurrentPhoto, setSaveDraft, startCompare } from '@/services/session';
import { findIndonesianVoice, speakIndonesian, stopSpeaking } from '@/services/speech';
import { addHistoryItem } from '@/services/storage';
import type { ColorResult, ColorSubject, ExplainResponse, ScanResponse } from '@/types';

type ScanState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'done'; scan: ScanResponse };

type ExplainState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'done'; result: ExplainResponse }
  /** Unexpected failure; we show a local template, clearly labelled. */
  | { kind: 'local'; reason: string };

function localExplanation(color: ColorResult): string {
  const name = color.color_name.toLowerCase();
  const family = name.includes(color.family) ? '' : `, yang termasuk kelompok warna ${color.family}`;
  return `Objek ini diperkirakan berwarna ${name}${family}.`;
}

export default function ResultScreen() {
  const router = useRouter();
  const { profile } = useProfile();
  const photo = useMemo(() => getCurrentPhoto(), []);
  const [scanState, setScanState] = useState<ScanState>({ kind: 'loading' });
  const [explainState, setExplainState] = useState<ExplainState>({ kind: 'idle' });
  const [attempt, setAttempt] = useState(0);
  const [saved, setSaved] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [speechNote, setSpeechNote] = useState<string | null>(null);
  const [imageBox, setImageBox] = useState<Size | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const reducedMotion = useReducedMotion();
  const appear = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!photo) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setScanState({ kind: 'loading' });
    setExplainState({ kind: 'idle' });
    setSaved(false);

    (async () => {
      let scan: ScanResponse;
      try {
        // Let the loading state render before the (synchronous) color math runs.
        await new Promise((resolve) => setTimeout(resolve, 16));
        scan = await measureColor(photo, profile, true);
      } catch (error) {
        if (controller.signal.aborted) return;
        setScanState({
          kind: 'error',
          message: error instanceof ScanError ? error.message : 'Analisis warna gagal. Coba pindai ulang.',
        });
        return;
      }
      if (controller.signal.aborted) return;
      // The measured color is shown immediately; the AI explanation follows independently.
      setScanState({ kind: 'done', scan });
      setExplainState({ kind: 'loading' });
      try {
        // Fresh profile + only the colors the user reported as hard to tell apart from this one (if personal notes are on).
        const ctx = await getAiContext(scan.color.color_id).catch(() => ({ profile: 'unknown' as const, difficultWith: [] }));
        const result = await explainColor(photo, scan.color, ctx.profile, ctx.difficultWith);
        if (!controller.signal.aborted) setExplainState({ kind: 'done', result });
      } catch {
        if (controller.signal.aborted) return;
        setExplainState({ kind: 'local', reason: 'analisis AI gagal' });
      }
    })();

    return () => controller.abort();
  }, [photo, profile, attempt]);

  useEffect(() => {
    findIndonesianVoice().then((choice) => {
      if (!choice.hasIndonesian) {
        setSpeechNote('Suara bahasa Indonesia tidak ditemukan di ponsel ini. Teks akan dibacakan dengan suara bawaan.');
      }
    });
    return () => stopSpeaking();
  }, []);

  const color = scanState.kind === 'done' ? scanState.scan.color : null;

  useEffect(() => {
    if (!color) return appear.setValue(0);
    if (reducedMotion) appear.setValue(1);
    else Animated.timing(appear, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [color, appear, reducedMotion]);
  const explanation =
    explainState.kind === 'done' ? explainState.result.explanation : color ? localExplanation(color) : '';
  const dna = useDna();
  const personalNotes = dna?.preferences.includePersonalNotes ?? true;
  const dnaStatement = dna && color ? statementFor(dna, paletteColor(color.color_id)) : null;
  const note = personalNotes && explainState.kind === 'done' ? explainState.result.personalized_note : null;
  const recommendation =
    explainState.kind === 'done'
      ? explainState.result.recommendation
      : color && color.quality.level !== 'good'
        ? color.quality.warnings[0]?.message ?? null
        : null;
  const objectName = explainState.kind === 'done' ? explainState.result.object_name : null;

  const speak = useCallback(async () => {
    if (!color) return;
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    const parts = [
      `Warna terukur: ${color.color_name}.`,
      explainState.kind === 'loading' ? '' : explanation,
      dnaStatement ?? '',
      note ?? '',
      recommendation ?? '',
    ].filter(Boolean);
    setSpeaking(true);
    await speakIndonesian(parts.join(' '), {
      onDone: () => setSpeaking(false),
      onError: () => {
        setSpeaking(false);
        setSpeechNote('Suara tidak dapat diputar di ponsel ini.');
      },
    });
  }, [color, speaking, explanation, note, dnaStatement, recommendation, explainState.kind]);

  const save = async () => {
    if (scanState.kind !== 'done' || !color) return;
    await addHistoryItem({
      id: scanState.scan.scan_id,
      objectName,
      colorName: color.color_name,
      hex: color.measured_hex,
      family: color.family,
      timestamp: Date.now(),
      explanation,
      personalizedNote: note,
      explanationSource: explainState.kind === 'done' ? explainState.result.source : 'fallback',
    });
    setSaved(true);
  };

  const rescan = () => {
    abortRef.current?.abort();
    stopSpeaking();
    router.replace('/scanner');
  };

  const source = photo?.source ?? 'camera';

  /** What "Simpan ke koleksi" and "Bandingkan warna" carry: the measured color, never recomputed. */
  const subject = (): ColorSubject | null =>
    photo && scanState.kind === 'done'
      ? {
          measurement: measurementFromResult(scanState.scan.color),
          imageUri: photo.uri,
          roi: photo.roi,
          source,
          objectName,
          aiExplanation: explainState.kind === 'done' && explainState.result.source === 'ai' ? explainState.result.explanation : null,
          originalScanId: scanState.scan.scan_id,
          scannedAt: Date.now(),
        }
      : null;

  const saveToCollection = () => {
    const s = subject();
    if (!s) return;
    stopSpeaking();
    setSaveDraft(s);
    router.push('/save-object');
  };

  const compare = () => {
    const s = subject();
    if (!s) return;
    stopSpeaking();
    startCompare(s);
    router.push('/compare');
  };

  const pickAnother = () => {
    abortRef.current?.abort();
    stopSpeaking();
    router.replace('/inspect');
  };

  const goHome = () => {
    abortRef.current?.abort();
    router.replace('/home');
  };

  if (!photo) {
    return (
      <Screen footer={<Button label="Pindai warna" icon="scan" onPress={() => router.replace('/scanner')} />}>
        <Text style={type.title}>Belum ada foto untuk dianalisis</Text>
        <Text style={type.bodySecondary}>Ambil foto benda terlebih dahulu.</Text>
      </Screen>
    );
  }

  const onImageLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setImageBox({ width, height });
  };
  const roiBox = imageBox ? roiToContainBox(photo.roi, imageBox, { width: photo.width, height: photo.height }) : null;

  return (
    <Screen
      footer={
        scanState.kind === 'done' ? (
          <>
            <View style={styles.row}>
              <Button
                label={speaking ? 'Hentikan' : 'Dengarkan'}
                icon={speaking ? 'stop-circle-outline' : 'volume-high-outline'}
                variant="secondary"
                onPress={speak}
                accessibilityHint="Membacakan nama warna dan penjelasannya"
                style={styles.flex}
              />
              <Button
                label="Bandingkan"
                icon="git-compare-outline"
                variant="secondary"
                onPress={compare}
                accessibilityHint="Membandingkan warna ini dengan benda lain"
                style={styles.flex}
              />
            </View>
            {source === 'gallery' ? (
              <Button label="Pilih gambar lain" icon="images-outline" onPress={pickAnother} />
            ) : (
              <Button label="Pindai lagi" icon="scan" onPress={rescan} />
            )}
          </>
        ) : scanState.kind === 'error' ? (
          <View style={styles.row}>
            <Button label="Coba lagi" icon="refresh" onPress={() => setAttempt((n) => n + 1)} style={styles.flex} />
            <Button label="Pindai lagi" variant="secondary" onPress={rescan} style={styles.flex} />
          </View>
        ) : undefined
      }
    >
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Kembali ke beranda" onPress={goHome} style={styles.back}>
          <Ionicons name="arrow-back" size={24} color={colors.ink} />
        </Pressable>
        <Text style={type.heading} accessibilityRole="header">
          Hasil pindai
        </Text>
      </View>

      <View>
        <View style={styles.photo} onLayout={onImageLayout}>
          <Image
            source={{ uri: photo.uri }}
            style={StyleSheet.absoluteFill}
            resizeMode="contain"
            accessibilityLabel="Foto benda yang dipindai, dengan kotak area warna"
          />
          {roiBox ? <View pointerEvents="none" style={[styles.roi, roiBox]} /> : null}
        </View>
        {color ? (
          <View
            style={[styles.bigSwatch, { backgroundColor: color.measured_hex }]}
            accessible={false}
            importantForAccessibility="no"
          />
        ) : null}
      </View>

      {scanState.kind === 'loading' ? (
        <View style={styles.loading} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.ink} />
          <Text style={type.body}>Mengukur warna…</Text>
        </View>
      ) : null}

      {scanState.kind === 'error' ? (
        <View style={styles.errorBox} accessibilityLiveRegion="assertive">
          <Ionicons name="alert-circle-outline" size={22} color={colors.error} />
          <Text style={[type.body, styles.flex]}>{scanState.message}</Text>
        </View>
      ) : null}

      {color ? (
        <Animated.View style={[styles.result, { opacity: appear }]}>
          <View
            style={styles.colorBlock}
            accessible
            accessibilityLiveRegion="polite"
            accessibilityLabel={`Warna terukur: ${color.color_name}. Kelompok warna ${color.family}.${objectName ? ` Objek: ${objectName}.` : ''}`}
          >
            <Text style={type.label}>{source === 'gallery' ? 'Warna terukur dari gambar' : 'Warna terukur'}</Text>
            <Text style={styles.colorName}>{color.color_name}</Text>
            <Text style={type.bodySecondary}>
              Kelompok warna {color.family}
              {objectName ? ` · ${objectName}` : ''}
            </Text>
          </View>

          {source === 'gallery' ? (
            <View style={styles.digitalNote}>
              <Ionicons name="image-outline" size={20} color={colors.ink} />
              <Text style={[type.caption, styles.flex]}>{DIGITAL_IMAGE_NOTE}</Text>
            </View>
          ) : null}

          {color.quality.level !== 'good' ? (
            <View style={styles.warning} accessible accessibilityLiveRegion="polite">
              <QualityBadge level={color.quality.level} />
              {color.quality.warnings.map((warning) => (
                <Text key={warning.code} style={type.body}>
                  {warning.message}
                </Text>
              ))}
              <Text style={type.caption}>
                {source === 'gallery'
                  ? 'Ketuk “Pilih gambar lain” untuk memilih gambar atau bagian warna yang lain.'
                  : 'Ketuk “Pindai lagi” untuk memotret ulang.'}
              </Text>
            </View>
          ) : null}

          {scanState.kind === 'done' ? <SurfaceEstimateCard recognition={scanState.scan.recognition} /> : null}

          {dnaStatement ? (
            <View style={styles.dnaNote} accessible accessibilityLabel={`Catatan pribadimu. ${dnaStatement}`}>
              <Ionicons name="person-circle-outline" size={22} color={colors.ink} />
              <View style={styles.flex}>
                <Text style={type.label}>Catatan pribadimu</Text>
                <Text style={type.body}>{dnaStatement}</Text>
              </View>
            </View>
          ) : null}

          <View style={styles.explainCard}>
            <View style={styles.sectionHeader}>
              <Text style={type.section} accessibilityRole="header">
                Penjelasan untukmu
              </Text>
              <SourceTag state={explainState} />
            </View>

            {explainState.kind === 'loading' ? (
              <View style={styles.loading} accessibilityLiveRegion="polite">
                <ActivityIndicator color={colors.ink} />
                <Text style={[type.bodySecondary, styles.flex]}>
                  AI sedang mengenali objek. Ini bisa memakan waktu beberapa detik sampai puluhan detik. Nama warna di atas
                  sudah bisa digunakan.
                </Text>
              </View>
            ) : (
              <View style={styles.explanation} accessibilityLiveRegion="polite">
                <Text style={styles.explanationText}>{explanation}</Text>
                {note ? (
                  <View style={styles.noteBox}>
                    <Text style={type.label}>Untuk profil {PROFILES[profile].shortLabel}</Text>
                    <Text style={type.body}>{note}</Text>
                    <Text style={type.caption}>{PERSONAL_VARIATION_NOTE}</Text>
                  </View>
                ) : null}
                {recommendation ? (
                  <View style={styles.recommendation}>
                    <Ionicons name="bulb-outline" size={20} color={colors.ink} />
                    <Text style={[type.body, styles.flex]}>{recommendation}</Text>
                  </View>
                ) : null}
                {explainState.kind === 'done' && explainState.result.source === 'fallback' ? (
                  <View style={styles.fallbackNote}>
                    <Text style={type.caption}>
                      Penjelasan di atas dibuat dari templat otomatis, bukan oleh AI ({explainState.result.fallback_reason}).
                    </Text>
                    {explainState.result.fallback_reason?.startsWith('AI di laptop tidak terjangkau') ? (
                      <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/model-setup', params: { from: 'settings' } })} style={styles.linkButton}>
                        <Text style={styles.link}>Pasang AI di ponsel</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
                {explainState.kind === 'local' ? (
                  <Text style={type.caption}>
                    Penjelasan di atas dibuat dari templat otomatis, bukan oleh AI ({explainState.reason}).
                  </Text>
                ) : null}
              </View>
            )}
          </View>

          {color.quality.level !== 'poor' ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/dna-pair', params: { a: color.color_id, source: 'scan_feedback' } })}
              style={styles.dnaLink}
            >
              <Text style={[type.body, type.strong, styles.underline]}>Sering tertukar dengan warna lain? Tandai di My Color DNA</Text>
            </Pressable>
          ) : null}

          <View style={styles.actions}>
            <Button label="Simpan ke koleksi" icon="albums-outline" variant="dark" onPress={saveToCollection} />
            <Button
              label={saved ? 'Tersimpan di riwayat' : 'Simpan ke riwayat'}
              icon={saved ? 'checkmark' : 'time-outline'}
              variant="ghost"
              disabled={saved || explainState.kind === 'loading'}
              onPress={save}
              accessibilityHint="Menyimpan nama warna dan penjelasan ke riwayat, tanpa foto"
            />
            {source === 'gallery' ? <Button label="Pindai dengan kamera" icon="scan" variant="ghost" onPress={rescan} /> : null}
          </View>

          <View>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: detailsOpen }}
              accessibilityLabel="Detail warna"
              onPress={() => setDetailsOpen((open) => !open)}
              style={styles.detailsToggle}
            >
              <Text style={[type.body, type.strong, styles.flex]}>Detail warna</Text>
              <Ionicons name={detailsOpen ? 'chevron-up' : 'chevron-down'} size={20} color={colors.ink} />
            </Pressable>
            {detailsOpen ? (
              <View style={styles.details}>
                <DetailRow label="Kode HEX" value={color.measured_hex} />
                <DetailRow label="RGB" value={color.measured_rgb.join(', ')} />
                <DetailRow label="Kelompok warna" value={color.family} />
                {color.alternatives.length > 0 ? (
                  <DetailRow label="Warna terdekat lainnya" value={color.alternatives.map((alt) => alt.name_id).join(', ')} />
                ) : null}
                <QualityBadge level={color.quality.level} />
              </View>
            ) : null}
          </View>

          {source === 'camera' ? (
            <Text style={type.caption}>
              Warna dari kamera dipengaruhi pencahayaan dan bisa sedikit berbeda dari warna asli benda. Nama warna adalah
              perkiraan terdekat.
            </Text>
          ) : null}
          {speechNote ? <Text style={type.caption}>{speechNote}</Text> : null}
        </Animated.View>
      ) : null}
    </Screen>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[type.caption, styles.detailLabel]}>{label}</Text>
      <Text style={[type.body, type.strong, styles.detailValue]}>{value}</Text>
    </View>
  );
}

function SourceTag({ state }: { state: ExplainState }) {
  if (state.kind === 'done' && state.result.source === 'ai') {
    return (
      <View style={styles.tag}>
        <Ionicons name="sparkles-outline" size={14} color={colors.ink} />
        <Text style={styles.tagText}>
          {state.result.via === 'laptop' ? 'AI di laptop' : 'AI di ponsel'} · {state.result.model}
        </Text>
      </View>
    );
  }
  if (state.kind === 'done' || state.kind === 'local') {
    return (
      <View style={styles.tag}>
        <Ionicons name="document-text-outline" size={14} color={colors.ink} />
        <Text style={styles.tagText}>Templat otomatis</Text>
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  back: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', marginLeft: -spacing.sm },
  photo: {
    height: 280,
    borderRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: '#1A1A1A',
  },
  roi: { position: 'absolute', borderWidth: 3, borderColor: '#FFFFFF', borderRadius: 6, boxShadow: '0 0 0 1.5px rgba(0,0,0,0.55)' },
  bigSwatch: {
    position: 'absolute',
    right: spacing.lg,
    bottom: -36,
    width: 80,
    height: 80,
    borderRadius: radius.lg,
    borderWidth: 4,
    borderColor: colors.canvas,
  },
  result: { gap: spacing.lg },
  actions: { gap: spacing.xs },
  dnaNote: { flexDirection: 'row', gap: spacing.ms, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  dnaLink: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  underline: { textDecorationLine: 'underline' },
  digitalNote: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  loading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  errorBox: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.warningSurface,
  },
  colorBlock: { gap: spacing.xs, paddingRight: 96 },
  colorName: { ...type.display, fontSize: 40, lineHeight: 46 },
  warning: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.warningSurface },
  explainCard: { gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface },
  sectionHeader: { gap: spacing.sm, alignItems: 'flex-start' },
  explanation: { gap: spacing.md },
  explanationText: { ...type.body, fontSize: 18, lineHeight: 28 },
  noteBox: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.canvas },
  recommendation: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.canvas,
  },
  tagText: { ...type.caption, fontSize: 12, lineHeight: 16, ...type.strong, color: colors.ink },
  detailsToggle: { flexDirection: 'row', alignItems: 'center', minHeight: MIN_TOUCH, gap: spacing.sm },
  details: { gap: spacing.ms, paddingTop: spacing.sm },
  detailRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.md },
  detailLabel: { width: '40%' },
  detailValue: { flex: 1, textAlign: 'right' },
  row: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
  fallbackNote: { gap: spacing.xs },
  linkButton: { minHeight: MIN_TOUCH, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { ...type.body, ...type.strong, textDecorationLine: 'underline' },
});
