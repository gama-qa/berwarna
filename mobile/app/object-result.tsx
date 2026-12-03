import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { QualityBadge } from '@/components/QualityBadge';
import { Screen } from '@/components/Screen';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { cancelAi } from '@/services/aiSource';
import { statementFor } from '@/services/colorDna';
import { paletteColorByName, useDna } from '@/services/dna';
import { analyzeObject, type ObjectOutcome } from '@/services/objectScan';
import { getCurrentPhoto } from '@/services/session';
import { findIndonesianVoice, speakIndonesian, stopSpeaking } from '@/services/speech';

type State = { kind: 'loading' } | { kind: 'ready'; outcome: Exclude<ObjectOutcome, { kind: 'stale' }> };

const sentence = (text: string) => (text ? `${text.charAt(0).toUpperCase()}${text.slice(1).toLowerCase()}` : text);
const place = (b: { x: number; y: number; width: number; height: number }) => {
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const h = cx < 0.34 ? 'kiri' : cx > 0.66 ? 'kanan' : 'tengah';
  const v = cy < 0.34 ? 'atas' : cy > 0.66 ? 'bawah' : 'tengah';
  return h === v ? 'tengah foto' : `${v} ${h}`;
};

/** Pindai Objek result: the AI's reading of ONE captured photo. Measured regions are supporting detail, never the object's color. */
export default function ObjectResultScreen() {
  const router = useRouter();
  const photo = useMemo(() => getCurrentPhoto(), []);
  const dna = useDna();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [speechNote, setSpeechNote] = useState<string | null>(null);
  const run = useRef(0);

  useEffect(() => {
    if (!photo) return;
    const mine = ++run.current;
    setState({ kind: 'loading' });
    (async () => {
      const outcome = await analyzeObject(photo, () => run.current === mine);
      if (outcome.kind === 'stale' || run.current !== mine) return; // recaptured or left: never show it for another photo
      setState({ kind: 'ready', outcome });
    })();
    return () => {
      run.current++; // invalidates this request
      cancelAi();
    };
  }, [photo, attempt]);

  useEffect(() => {
    findIndonesianVoice().then((choice) => {
      if (!choice.hasIndonesian) setSpeechNote('Suara bahasa Indonesia tidak ditemukan di ponsel ini. Teks akan dibacakan dengan suara bawaan.');
    });
    return () => stopSpeaking();
  }, []);

  const done = state.kind === 'ready' && state.outcome.kind === 'done' ? state.outcome : null;
  const primary = done?.result.primary ?? null;
  const showColor = !!done && !!primary && done.result.status !== 'insufficient';
  const objectName = done?.result.estimatedObjectName ?? null;
  // personal guidance only for an exact palette color name; never a guessed pair
  const dnaStatement = dna && showColor ? statementFor(dna, paletteColorByName(sentence(primary!.label))) : null;

  const speech = useCallback(() => {
    if (!done) return '';
    const r = done.result;
    return [
      showColor ? `Perkiraan warna benda: ${r.primary!.label}.` : 'Warna benda belum dapat dipastikan.',
      r.secondary.length ? `Warna tambahan: ${r.secondary.map((s) => s.label).join(', ')}.` : '',
      r.explanation,
      ...done.notes,
      dnaStatement ?? '',
    ].filter(Boolean).join(' ');
  }, [done, showColor, dnaStatement]);

  const speak = async () => {
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    setSpeaking(true);
    await speakIndonesian(speech(), {
      onDone: () => setSpeaking(false),
      onError: () => {
        setSpeaking(false);
        setSpeechNote('Suara tidak dapat diputar di ponsel ini.');
      },
    });
  };

  const leave = (path: '/object-scan' | '/scanner' | '/home') => {
    run.current++;
    cancelAi();
    stopSpeaking();
    router.replace(path);
  };

  if (!photo) {
    return (
      <Screen footer={<Button label="Pindai objek" icon="scan" onPress={() => leave('/object-scan')} />}>
        <Text style={type.title}>Belum ada foto untuk dikenali</Text>
        <Text style={type.bodySecondary}>Ambil foto benda terlebih dahulu.</Text>
      </Screen>
    );
  }

  const failed = state.kind === 'ready' && state.outcome.kind !== 'done' ? state.outcome : null;

  return (
    <Screen
      footer={
        state.kind === 'loading' ? (
          <Button label="Batal" variant="secondary" icon="close" onPress={() => leave('/object-scan')} />
        ) : done ? (
          <>
            <View style={styles.row}>
              <Button
                label={speaking ? 'Hentikan' : 'Dengarkan'}
                icon={speaking ? 'stop-circle-outline' : 'volume-high-outline'}
                variant="secondary"
                onPress={speak}
                accessibilityHint="Membacakan warna benda dan penjelasannya"
                style={styles.flex}
              />
              <Button label="Pindai presisi" icon="locate-outline" variant="secondary" onPress={() => leave('/scanner')} accessibilityHint="Mengukur warna area yang kamu pilih" style={styles.flex} />
            </View>
            <Button label="Pindai lagi" icon="scan" onPress={() => leave('/object-scan')} />
          </>
        ) : (
          <>
            <View style={styles.row}>
              <Button label="Coba lagi" icon="refresh" onPress={() => setAttempt((n) => n + 1)} style={styles.flex} />
              <Button label="Pindai presisi" icon="locate-outline" variant="secondary" onPress={() => leave('/scanner')} style={styles.flex} />
            </View>
            <Button label="Pindai lagi" variant="secondary" icon="scan" onPress={() => leave('/object-scan')} />
          </>
        )
      }
    >
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Kembali ke beranda" onPress={() => leave('/home')} style={styles.back}>
          <Ionicons name="arrow-back" size={24} color={colors.ink} />
        </Pressable>
        <Text style={type.heading} accessibilityRole="header">
          Hasil pindai objek
        </Text>
      </View>

      <View style={styles.photo}>
        <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} resizeMode="contain" accessibilityLabel="Foto benda yang dipindai" />
      </View>

      {state.kind === 'loading' ? (
        <View style={styles.loading} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.ink} />
          <Text style={[type.body, styles.flex]}>
            AI sedang mengenali benda dan warnanya. Ini bisa memakan waktu beberapa detik sampai puluhan detik.
          </Text>
        </View>
      ) : null}

      {failed ? (
        <View style={styles.errorBox} accessibilityLiveRegion="assertive">
          <Ionicons name="alert-circle-outline" size={22} color={colors.error} />
          <View style={styles.flex}>
            <Text style={[type.body, type.strong]}>Analisis AI tidak tersedia</Text>
            <Text style={type.bodySecondary}>
              {failed.kind === 'failed'
                ? failed.message
                : 'Laptop dengan AI tidak terjangkau dan model di ponsel belum terpasang. Kamu tetap bisa mengukur warna dengan Pindai presisi.'}
            </Text>
          </View>
        </View>
      ) : null}

      {done ? (
        <View style={styles.result}>
          <View style={styles.block} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${objectName ?? 'Benda'}. ${showColor ? `Perkiraan warna benda: ${primary!.label}` : 'Warna belum dapat dipastikan'}.`}>
            <Text style={type.bodySecondary}>
              {done.result.status === 'insufficient' ? 'Benda belum jelas' : objectName ? `${sentence(objectName)}${done.result.status === 'uncertain' ? ' (kurang pasti)' : ''}` : 'Benda'}
            </Text>
            <Text style={type.label}>Perkiraan warna benda</Text>
            <Text style={styles.colorName}>{showColor ? sentence(primary!.label) : 'Warna belum dapat dipastikan'}</Text>
            {showColor && primary!.alias && colorsDiffer(primary!.label, primary!.alias) ? <Text style={type.bodySecondary}>Dikenal juga sebagai {primary!.alias.toLowerCase()}.</Text> : null}
          </View>

          {done.result.status !== 'supported' || done.notes.length ? (
            <View style={styles.warning} accessible accessibilityLiveRegion="polite">
              <QualityBadge level="uncertain" />
              {done.notes.map((note) => (
                <Text key={note} style={type.body}>
                  {note}
                </Text>
              ))}
            </View>
          ) : null}

          {showColor && done.result.secondary.length ? (
            <View style={styles.block}>
              <Text style={type.label}>Warna tambahan</Text>
              <Text style={type.section}>{done.result.secondary.map((s) => sentence(s.label)).join(', ')}</Text>
            </View>
          ) : null}

          <View style={styles.card}>
            <View style={styles.sectionHeader}>
              <Text style={type.section} accessibilityRole="header">
                Penjelasan AI
              </Text>
              <View style={styles.tag}>
                <Ionicons name="sparkles-outline" size={14} color={colors.ink} />
                <Text style={styles.tagText}>
                  {done.via === 'local' ? 'AI di ponsel' : 'AI di laptop'}
                  {done.model ? ` · ${done.model}` : ''}
                </Text>
              </View>
            </View>
            <Text style={styles.explanationText} accessibilityLiveRegion="polite">
              {done.result.explanation || 'AI tidak memberi penjelasan yang dapat dipakai untuk foto ini.'}
            </Text>
            <Text style={type.caption}>Ini perkiraan AI dari foto, bukan hasil ukur. Untuk kode warna yang terukur, pakai Pindai presisi.</Text>
          </View>

          {dnaStatement ? (
            <View style={styles.dnaNote} accessible accessibilityLabel={`Catatan pribadimu. ${dnaStatement}`}>
              <Ionicons name="person-circle-outline" size={22} color={colors.ink} />
              <View style={styles.flex}>
                <Text style={type.label}>Catatan pribadimu</Text>
                <Text style={type.body}>{dnaStatement}</Text>
              </View>
            </View>
          ) : null}

          <View>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: detailsOpen }}
              accessibilityLabel="Detail pengukuran"
              onPress={() => setDetailsOpen((open) => !open)}
              style={styles.detailsToggle}
            >
              <Text style={[type.body, type.strong, styles.flex]}>Detail pengukuran</Text>
              <Ionicons name={detailsOpen ? 'chevron-up' : 'chevron-down'} size={20} color={colors.ink} />
            </Pressable>
            {detailsOpen ? (
              <View style={styles.details}>
                {done.regions.length ? (
                  <>
                    <Text style={type.caption}>
                      Wilayah warna yang diukur dari foto yang sama. Ini ukuran piksel wilayah (bisa berupa latar), bukan warna benda.
                    </Text>
                    {done.regions.map((r) => (
                      <View key={r.id} style={styles.detailRow} accessible accessibilityLabel={`Wilayah di ${place(r.bounds)}: ${r.name}, ${r.hex}`}>
                        <Text style={[type.caption, styles.detailLabel]}>Wilayah di {place(r.bounds)}</Text>
                        <Text style={[type.body, type.strong, styles.detailValue]}>
                          {r.name} · {r.hex}
                        </Text>
                      </View>
                    ))}
                  </>
                ) : (
                  <Text style={type.caption}>Tidak ada wilayah warna yang dapat diukur dengan andal dari foto ini.</Text>
                )}
              </View>
            ) : null}
          </View>
          {speechNote ? <Text style={type.caption}>{speechNote}</Text> : null}
        </View>
      ) : null}
    </Screen>
  );
}

const colorsDiffer = (a: string, b: string) => a.trim().toLowerCase() !== b.trim().toLowerCase();

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  back: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', marginLeft: -spacing.sm },
  photo: { height: 280, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: '#1A1A1A' },
  loading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  errorBox: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.warningSurface },
  result: { gap: spacing.lg },
  block: { gap: spacing.xs },
  colorName: { ...type.display, fontSize: 40, lineHeight: 46 },
  warning: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.warningSurface },
  card: { gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface },
  sectionHeader: { gap: spacing.sm, alignItems: 'flex-start' },
  explanationText: { ...type.body, fontSize: 18, lineHeight: 28 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: colors.canvas },
  tagText: { ...type.caption, fontSize: 12, lineHeight: 16, ...type.strong, color: colors.ink },
  dnaNote: { flexDirection: 'row', gap: spacing.ms, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  detailsToggle: { flexDirection: 'row', alignItems: 'center', minHeight: MIN_TOUCH, gap: spacing.sm },
  details: { gap: spacing.ms, paddingTop: spacing.sm },
  detailRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.md },
  detailLabel: { width: '40%' },
  detailValue: { flex: 1, textAlign: 'right' },
  row: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
});
