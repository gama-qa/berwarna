import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { type ComponentProps, useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { DifficultyFeedback } from '@/components/DifficultyFeedback';
import { PhotoWithRoi } from '@/components/PhotoWithRoi';
import { useProfile } from '@/components/ProfileProvider';
import { Screen } from '@/components/Screen';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { CATEGORY_LABELS, COMPARE_THRESHOLDS, compareColors } from '@/services/compareColors';
import { useDna } from '@/services/dna';
import { useLibrary } from '@/services/library';
import { type CompareSlot, getCompareSlots, setCompareSlot, setSaveDraft } from '@/services/session';
import type { ColorSubject, ComparisonCategory } from '@/types';

const CATEGORY_ICON: Record<ComparisonCategory, ComponentProps<typeof Ionicons>['name']> = {
  very_similar: 'checkmark-done-circle-outline',
  similar: 'contrast-outline',
  different: 'git-compare-outline',
  uncertain: 'help-circle-outline',
};

const fmt = (n: number) => n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function CompareScreen() {
  const router = useRouter();
  const { profile } = useProfile();
  const library = useLibrary();
  const personalNotes = useDna()?.preferences.includePersonalNotes ?? true;
  const [slots, setSlots] = useState(getCompareSlots);
  const [stage, setStage] = useState<'setup' | 'result'>('setup');
  const [detailsOpen, setDetailsOpen] = useState(false);

  // Slots are filled by the scanner, the inspector and the object picker, then we come back here.
  useFocusEffect(useCallback(() => setSlots(getCompareSlots()), []));

  const result = useMemo(
    () => (slots.a && slots.b ? compareColors(slots.a.measurement, slots.b.measurement, profile) : null),
    [slots, profile],
  );
  const hasSaved = (library?.objects.length ?? 0) > 0;

  const replace = (slot: CompareSlot) => {
    setCompareSlot(slot, null);
    setSlots(getCompareSlots());
    setStage('setup');
  };

  const again = () => {
    setCompareSlot('a', null);
    setCompareSlot('b', null);
    setSlots(getCompareSlots());
    setStage('setup');
  };

  const save = (subject: ColorSubject) => {
    setSaveDraft(subject);
    router.push('/save-object');
  };

  const back = () => (stage === 'result' ? setStage('setup') : router.canGoBack() ? router.back() : router.replace('/home'));

  const header = (
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="Kembali" onPress={back} style={styles.back}>
        <Ionicons name="arrow-back" size={24} color={colors.ink} />
      </Pressable>
      <Text style={type.heading} accessibilityRole="header">
        Bandingkan warna
      </Text>
    </View>
  );

  if (stage === 'result' && result && slots.a && slots.b) {
    const pair = [
      ['A', slots.a],
      ['B', slots.b],
    ] as const;
    return (
      <Screen
        footer={
          <>
            <Button label="Bandingkan lagi" icon="refresh" onPress={again} />
            <Button label="Kembali" variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />
          </>
        }
      >
        {header}
        <View style={styles.pair}>
          {pair.map(([label, s]) => (
            <View
              key={label}
              style={styles.pairItem}
              accessible
              accessibilityLabel={`Benda ${label}${s.objectName ? `, ${s.objectName}` : ''}: ${s.measurement.name}, kelompok warna ${s.measurement.family}.`}
            >
              <Text style={styles.slotTag}>Benda {label}</Text>
              <PhotoWithRoi uri={s.imageUri} roi={s.roi} hex={s.measurement.hex} label="" style={styles.pairPhoto} />
              <View style={styles.nameRow}>
                <View style={[styles.dot, { backgroundColor: s.measurement.hex }]} />
                <Text style={[type.heading, styles.flex]}>{s.measurement.name}</Text>
              </View>
              <Text style={type.caption}>
                Kelompok {s.measurement.family}
                {s.objectName ? ` · ${s.objectName}` : ''}
              </Text>
            </View>
          ))}
        </View>

        <View style={styles.conclusion} accessible accessibilityLiveRegion="polite">
          <View style={styles.conclusionTitle}>
            <Ionicons name={CATEGORY_ICON[result.category]} size={28} color={colors.ink} />
            <Text style={[type.title, styles.flex]} accessibilityRole="header">
              {CATEGORY_LABELS[result.category]}
            </Text>
          </View>
          <Text style={styles.explanation}>{result.explanation}</Text>
        </View>

        {result.warnings.length > 0 ? (
          <View style={styles.warning} accessible>
            <Ionicons name="alert-circle-outline" size={22} color={colors.error} />
            <View style={styles.flex}>
              {result.warnings.map((w) => (
                <Text key={w} style={type.body}>
                  {w}
                </Text>
              ))}
            </View>
          </View>
        ) : null}

        {personalNotes && result.personalNote ? (
          <View style={styles.note}>
            <Text style={type.label}>Untuk profilmu</Text>
            <Text style={type.body}>{result.personalNote}</Text>
          </View>
        ) : null}

        <DifficultyFeedback a={slots.a.measurement} b={slots.b.measurement} />

        <View style={styles.actions}>
          {pair.map(([label, s]) =>
            s.savedObjectId ? null : (
              <Button key={label} label={`Simpan benda ${label} ke koleksi`} icon="albums-outline" variant="secondary" onPress={() => save(s)} />
            ),
          )}
          <View style={styles.row}>
            <Button label="Ganti benda A" variant="secondary" onPress={() => replace('a')} style={styles.flex} />
            <Button label="Ganti benda B" variant="secondary" onPress={() => replace('b')} style={styles.flex} />
          </View>
        </View>

        <View>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: detailsOpen }}
            accessibilityLabel="Detail pengukuran"
            onPress={() => setDetailsOpen((o) => !o)}
            style={styles.detailsToggle}
          >
            <Text style={[type.body, type.strong, styles.flex]}>Detail pengukuran</Text>
            <Ionicons name={detailsOpen ? 'chevron-up' : 'chevron-down'} size={20} color={colors.ink} />
          </Pressable>
          {detailsOpen ? (
            <View style={styles.details}>
              <Detail label="Selisih warna (ΔE 2000)" value={result.deltaE === null ? '–' : fmt(result.deltaE)} />
              {pair.map(([label, s]) => (
                <Detail key={label} label={`Benda ${label}`} value={`${s.measurement.hex} · RGB ${s.measurement.rgb.join(', ')}`} />
              ))}
              <Text style={type.caption}>
                Sangat mirip: ΔE ≤ {COMPARE_THRESHOLDS.verySimilar}. Mirip: ΔE ≤ {COMPARE_THRESHOLDS.similar}. Di atas itu: berbeda.
                Batas ini adalah perkiraan untuk prototipe, bukan standar klinis, dan tidak menggambarkan cara setiap orang
                melihat warna.
              </Text>
            </View>
          ) : null}
        </View>

        <Text style={type.caption}>
          Perbandingan memakai warna yang terukur dari foto. Pencahayaan yang berbeda bisa membuat benda yang sama terlihat
          berbeda.
        </Text>
      </Screen>
    );
  }

  const ready = Boolean(slots.a && slots.b);
  return (
    <Screen
      footer={
        <Button
          label="Bandingkan warna"
          icon="git-compare-outline"
          disabled={!ready}
          onPress={() => setStage('result')}
          accessibilityHint={ready ? undefined : 'Pilih benda A dan benda B terlebih dahulu'}
        />
      }
    >
      {header}
      <Text style={type.hero}>Bandingkan warna</Text>
      <Text style={type.bodySecondary}>Pilih dua benda untuk mengetahui apakah warnanya mirip atau berbeda.</Text>
      {(['a', 'b'] as const).map((slot) => (
        <SlotCard
          key={slot}
          label={slot.toUpperCase()}
          subject={slots[slot]}
          hasSaved={hasSaved}
          onCamera={() => router.push({ pathname: '/scanner', params: { target: slot } })}
          onGallery={() => router.push({ pathname: '/inspect', params: { target: slot } })}
          onLibrary={() => router.push({ pathname: '/pick-object', params: { target: slot } })}
          onReplace={() => replace(slot)}
        />
      ))}
    </Screen>
  );
}

function SlotCard({
  label,
  subject,
  hasSaved,
  onCamera,
  onGallery,
  onLibrary,
  onReplace,
}: {
  label: string;
  subject: ColorSubject | null;
  hasSaved: boolean;
  onCamera: () => void;
  onGallery: () => void;
  onLibrary: () => void;
  onReplace: () => void;
}) {
  if (subject) {
    return (
      <View style={[styles.slot, styles.slotFilled]}>
        <View
          style={styles.slotRow}
          accessible
          accessibilityLabel={`Benda ${label} sudah dipilih: ${subject.objectName ? `${subject.objectName}, ` : ''}${subject.measurement.name}.${subject.measurement.quality === 'good' ? '' : subject.measurement.quality === 'poor' ? ' Kualitas gambar buruk.' : ' Hasil kurang pasti.'}`}
        >
          <PhotoWithRoi uri={subject.imageUri} hex={subject.measurement.hex} label="" style={styles.slotPhoto} />
          <View style={styles.flex}>
            <Text style={styles.slotTag}>Benda {label}</Text>
            <View style={styles.nameRow}>
              <View style={[styles.dot, { backgroundColor: subject.measurement.hex }]} />
              <Text style={[type.heading, styles.flex]}>{subject.measurement.name}</Text>
            </View>
            {subject.measurement.quality === 'good' ? (
              <Text style={type.caption}>
                <Ionicons name="checkmark-circle" size={14} color={colors.success} /> Siap dibandingkan
                {subject.objectName ? ` · ${subject.objectName}` : ''}
              </Text>
            ) : (
              <Text style={[type.caption, { color: colors.error }]}>
                <Ionicons name="alert-circle" size={14} color={colors.error} />{' '}
                {subject.measurement.quality === 'poor' ? 'Kualitas gambar buruk' : 'Hasil kurang pasti'}
                {subject.objectName ? ` · ${subject.objectName}` : ''}
              </Text>
            )}
          </View>
        </View>
        <Button label={`Ganti benda ${label}`} variant="ghost" icon="swap-horizontal" onPress={onReplace} />
      </View>
    );
  }
  return (
    <View style={styles.slot}>
      <Text style={styles.slotTag}>Benda {label}</Text>
      <Text style={type.bodySecondary}>Belum dipilih.</Text>
      <View style={styles.sources}>
        <Button label="Ambil foto" icon="camera-outline" variant="secondary" onPress={onCamera} />
        <Button label="Pilih dari galeri" icon="images-outline" variant="secondary" onPress={onGallery} />
        <Button
          label="Pilih dari koleksi"
          icon="albums-outline"
          variant="secondary"
          disabled={!hasSaved}
          onPress={onLibrary}
          accessibilityHint={hasSaved ? undefined : 'Koleksimu masih kosong'}
        />
        {!hasSaved ? <Text style={type.caption}>Koleksimu masih kosong, jadi belum ada benda yang bisa dipilih.</Text> : null}
      </View>
    </View>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[type.caption, styles.detailLabel]}>{label}</Text>
      <Text style={[type.body, type.strong, styles.detailValue]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  back: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', marginLeft: -spacing.sm },
  slot: { gap: spacing.ms, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  slotFilled: { borderWidth: 2, borderColor: colors.ink },
  slotRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  slotPhoto: { width: 88, height: 88, borderRadius: radius.md },
  slotTag: {
    ...type.label,
    alignSelf: 'flex-start',
    color: colors.ink,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.canvas,
    overflow: 'hidden',
  },
  sources: { gap: spacing.sm },
  pair: { flexDirection: 'row', gap: spacing.ms },
  pairItem: { flex: 1, gap: spacing.sm },
  pairPhoto: { height: 170 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(0,0,0,0.2)' },
  conclusion: { gap: spacing.sm, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface },
  conclusionTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  explanation: { ...type.body, fontSize: 18, lineHeight: 28 },
  warning: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.warningSurface },
  note: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  actions: { gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm },
  detailsToggle: { flexDirection: 'row', alignItems: 'center', minHeight: MIN_TOUCH, gap: spacing.sm },
  details: { gap: spacing.ms, paddingTop: spacing.sm },
  detailRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.md },
  detailLabel: { width: '40%' },
  detailValue: { flex: 1, textAlign: 'right' },
  flex: { flex: 1 },
});
