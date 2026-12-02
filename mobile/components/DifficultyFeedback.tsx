import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { findPair } from '@/services/colorDna';
import { paletteColorByName, recordPair, useDna } from '@/services/dna';
import type { ColorMeasurement, DifficultyStatus } from '@/types';

/**
 * Optional, skippable question after a comparison. Shown only when both colors are identifiable
 * palette colors, different from each other, and measured reliably; nothing is recorded unless the user answers.
 */
export function DifficultyFeedback({ a, b }: { a: ColorMeasurement; b: ColorMeasurement }) {
  const router = useRouter();
  const dna = useDna();
  const [skipped, setSkipped] = useState(false);
  const ca = paletteColorByName(a.name);
  const cb = paletteColorByName(b.name);
  if (!dna || !ca || !cb || ca.colorId === cb.colorId || a.quality === 'poor' || b.quality === 'poor') return null;

  const existing = findPair(dna, ca.colorId, cb.colorId);
  if (existing) {
    const hard = existing.status === 'difficult';
    return (
      <View style={styles.card} accessible accessibilityLiveRegion="polite">
        <Ionicons name={hard ? 'alert-circle-outline' : 'checkmark-circle-outline'} size={22} color={colors.ink} />
        <View style={styles.flex}>
          <Text style={type.body}>
            Tersimpan di My Color DNA: kamu menandai {ca.name} dan {cb.name} {hard ? 'sebagai warna yang sulit dibedakan' : 'tidak terlalu sulit dibedakan'}.
          </Text>
          <Pressable accessibilityRole="button" onPress={() => router.push('/dna')} style={styles.link}>
            <Text style={[type.body, type.strong, styles.underline]}>Lihat My Color DNA</Text>
          </Pressable>
        </View>
      </View>
    );
  }
  if (skipped) return null;

  const answer = (status: DifficultyStatus) =>
    recordPair(ca, cb, status, 'comparison_feedback').catch(() => Alert.alert('Gagal menyimpan', 'Jawabanmu belum tersimpan. Coba lagi.'));

  return (
    <View style={styles.askCard}>
      <Text style={type.heading}>Apakah kedua warna ini sulit kamu bedakan?</Text>
      <Text style={type.caption}>Jawabanmu hanya disimpan di ponsel ini dan dipakai untuk catatan pribadi. Boleh dilewati.</Text>
      <Button label="Ya, sulit dibedakan" variant="secondary" onPress={() => void answer('difficult')} />
      <Button label="Tidak terlalu sulit" variant="secondary" onPress={() => void answer('not_difficult')} />
      <Button label="Lewati" variant="ghost" onPress={() => setSkipped(true)} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', gap: spacing.ms, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  askCard: { gap: spacing.sm, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface },
  flex: { flex: 1 },
  link: { minHeight: MIN_TOUCH, justifyContent: 'center', alignSelf: 'flex-start' },
  underline: { textDecorationLine: 'underline' },
});
