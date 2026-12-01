import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import { Button } from '@/components/Button';
import { useProfile } from '@/components/ProfileProvider';
import { QualityBadge } from '@/components/QualityBadge';
import { Screen } from '@/components/Screen';
import { PERSONAL_VARIATION_NOTE, PROFILES } from '@/constants/profiles';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { roiToContainBox, type Size } from '@/services/roi';
import { explainColor, measureColor, ScanError } from '@/services/scan';
import { getCurrentPhoto } from '@/services/session';
import { findIndonesianVoice, speakIndonesian, stopSpeaking } from '@/services/speech';
import { addHistoryItem } from '@/services/storage';
import type { ColorResult, ExplainResponse, ScanResponse } from '@/types';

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
        scan = await measureColor(photo, profile);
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
        const result = await explainColor(photo, scan.color, profile);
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
  const explanation =
    explainState.kind === 'done' ? explainState.result.explanation : color ? localExplanation(color) : '';
  const note = explainState.kind === 'done' ? explainState.result.personalized_note : null;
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
  }, [color, speaking, explanation, note, recommendation, explainState.kind]);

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

  const goHome = () => {
    abortRef.current?.abort();
    router.replace('/home');
  };

  if (!photo) {
    return (
      <Screen footer={<Button label="Pindai Warna" icon="scan-outline" onPress={() => router.replace('/scanner')} />}>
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
            <Button
              label={speaking ? 'Hentikan suara' : 'Dengarkan'}
              icon={speaking ? 'stop-circle-outline' : 'volume-high-outline'}
              variant="secondary"
              onPress={speak}
            />
            <View style={styles.row}>
              <Button label="Pindai ulang" icon="camera-outline" onPress={rescan} style={styles.flex} />
              <Button
                label={saved ? 'Tersimpan' : 'Simpan'}
                icon={saved ? 'checkmark' : 'bookmark-outline'}
                variant="secondary"
                disabled={saved || explainState.kind === 'loading'}
                onPress={save}
                style={styles.flex}
              />
            </View>
          </>
        ) : scanState.kind === 'error' ? (
          <View style={styles.row}>
            <Button label="Coba lagi" icon="refresh" onPress={() => setAttempt((n) => n + 1)} style={styles.flex} />
            <Button label="Pindai ulang" variant="secondary" onPress={rescan} style={styles.flex} />
          </View>
        ) : undefined
      }
    >
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Kembali ke beranda" onPress={goHome} style={styles.back}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>
        <Text style={type.heading} accessibilityRole="header">
          Hasil pindai
        </Text>
      </View>

      <View style={styles.photo} onLayout={onImageLayout}>
        <Image
          source={{ uri: photo.uri }}
          style={StyleSheet.absoluteFill}
          resizeMode="contain"
          accessibilityLabel="Foto benda yang dipindai, dengan kotak area warna"
        />
        {roiBox ? <View pointerEvents="none" style={[styles.roi, roiBox]} /> : null}
      </View>

      {scanState.kind === 'loading' ? (
        <View style={styles.loading} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.text} />
          <Text style={type.body}>Mengukur warna…</Text>
        </View>
      ) : null}

      {scanState.kind === 'error' ? (
        <View style={styles.errorBox} accessibilityLiveRegion="assertive">
          <Ionicons name="alert-circle-outline" size={22} color={colors.danger} />
          <Text style={[type.body, styles.flex]}>{scanState.message}</Text>
        </View>
      ) : null}

      {color ? (
        <>
          <View style={styles.colorBlock} accessible accessibilityLiveRegion="polite"
            accessibilityLabel={`Warna terukur: ${color.color_name}. Kelompok warna ${color.family}. Kode ${color.measured_hex}.${objectName ? ` Objek: ${objectName}.` : ''}`}
          >
            <Text style={type.label}>WARNA TERUKUR</Text>
            <Text style={styles.colorName}>{color.color_name}</Text>
            {objectName ? <Text style={type.bodySecondary}>Objek: {objectName}</Text> : null}
          </View>

          <View style={styles.swatchRow}>
            <View style={[styles.swatch, { backgroundColor: color.measured_hex }]} />
            <View style={styles.flex}>
              <Text style={type.body}>Kelompok warna: {color.family}</Text>
              <Text style={type.caption}>Kode warna {color.measured_hex}</Text>
            </View>
          </View>

          <View style={styles.qualityBlock}>
            <QualityBadge level={color.quality.level} />
            {color.quality.warnings.map((warning) => (
              <Text key={warning.code} style={type.bodySecondary}>
                • {warning.message}
              </Text>
            ))}
          </View>

          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={type.label}>PENJELASAN</Text>
              <SourceTag state={explainState} />
            </View>

            {explainState.kind === 'loading' ? (
              <View style={styles.loading} accessibilityLiveRegion="polite">
                <ActivityIndicator color={colors.text} />
                <Text style={[type.bodySecondary, styles.flex]}>
                  AI di ponselmu sedang mengenali objek. Ini bisa memakan waktu beberapa puluh detik. Nama warna di atas
                  sudah bisa digunakan.
                </Text>
              </View>
            ) : (
              <View style={styles.explanation} accessibilityLiveRegion="polite">
                <Text style={styles.explanationText}>{explanation}</Text>
                {note ? (
                  <View style={styles.noteBox}>
                    <Text style={type.label}>UNTUK PROFIL {PROFILES[profile].shortLabel.toUpperCase()}</Text>
                    <Text style={type.body}>{note}</Text>
                    <Text style={type.caption}>{PERSONAL_VARIATION_NOTE}</Text>
                  </View>
                ) : null}
                {recommendation ? (
                  <View style={styles.recommendation}>
                    <Ionicons name="bulb-outline" size={20} color={colors.text} />
                    <Text style={[type.body, styles.flex]}>{recommendation}</Text>
                  </View>
                ) : null}
                {explainState.kind === 'done' && explainState.result.source === 'fallback' ? (
                  <View style={styles.fallbackNote}>
                    <Text style={type.caption}>
                      Penjelasan di atas dibuat dari templat otomatis, bukan oleh AI ({explainState.result.fallback_reason}).
                    </Text>
                    {explainState.result.fallback_reason === 'AI di perangkat belum dipasang' ? (
                      <Pressable accessibilityRole="button" onPress={() => router.push('/settings')} style={styles.linkButton}>
                        <Text style={styles.link}>Pasang AI di perangkat</Text>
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

          {color.alternatives.length > 0 ? (
            <View style={styles.section}>
              <Text style={type.label}>WARNA TERDEKAT LAINNYA</Text>
              <Text style={type.body}>{color.alternatives.map((alt) => alt.name_id).join(', ')}</Text>
            </View>
          ) : null}

          <Text style={type.caption}>
            Warna dari kamera dipengaruhi pencahayaan dan bisa sedikit berbeda dari warna asli benda. Nama warna adalah
            perkiraan terdekat.
          </Text>
          {speechNote ? <Text style={type.caption}>{speechNote}</Text> : null}
        </>
      ) : null}
    </Screen>
  );
}

function SourceTag({ state }: { state: ExplainState }) {
  if (state.kind === 'done' && state.result.source === 'ai') {
    return (
      <View style={styles.tag}>
        <Ionicons name="sparkles-outline" size={14} color={colors.text} />
        <Text style={styles.tagText}>AI di perangkat · {state.result.model}</Text>
      </View>
    );
  }
  if (state.kind === 'done' || state.kind === 'local') {
    return (
      <View style={styles.tag}>
        <Ionicons name="document-text-outline" size={14} color={colors.text} />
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
    height: 220,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: '#1A1A1A',
  },
  roi: { position: 'absolute', borderWidth: 3, borderColor: '#FFFFFF', borderRadius: 6 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  errorBox: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  colorBlock: { gap: spacing.xs },
  colorName: { ...type.display, fontSize: 44, lineHeight: 52 },
  swatchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  swatch: { width: 64, height: 64, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  qualityBlock: { gap: spacing.sm },
  section: { gap: spacing.md, paddingTop: spacing.lg, borderTopWidth: 1, borderTopColor: colors.border },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  explanation: { gap: spacing.md },
  explanationText: { ...type.body, fontSize: 18, lineHeight: 27 },
  noteBox: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  recommendation: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
  },
  tagText: { fontSize: 12, fontWeight: '600', color: colors.text },
  row: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
  fallbackNote: { gap: spacing.xs },
  linkButton: { minHeight: MIN_TOUCH, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { fontSize: 15, fontWeight: '600', textDecorationLine: 'underline', color: colors.text },
});
