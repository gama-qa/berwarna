import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { HistoryRow } from '@/components/HistoryRow';
import { Illustration } from '@/components/Illustration';
import { useProfile } from '@/components/ProfileProvider';
import { Screen } from '@/components/Screen';
import { Wordmark } from '@/components/Wordmark';
import { PROFILES } from '@/constants/profiles';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { statusLabel, useModelState, type ModelState } from '@/services/modelManager';
import { getHistory } from '@/services/storage';
import type { HistoryItem } from '@/types';

const STEPS = [
  'Arahkan kotak bidik ke bagian benda yang ingin dikenali.',
  'Ambil foto, lalu ketuk foto bila ingin memindahkan kotak.',
  'Baca atau dengarkan nama warna dan penjelasannya.',
];

export default function HomeScreen() {
  const router = useRouter();
  const { profile } = useProfile();
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const model = useModelState();

  useFocusEffect(
    useCallback(() => {
      getHistory().then(setHistory).catch(() => setHistory([]));
    }, []),
  );

  const profileInfo = PROFILES[profile];

  return (
    <Screen>
      <View style={styles.header}>
        <Wordmark size={28} />
        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Riwayat pindai"
            onPress={() => router.push('/history')}
            style={styles.iconButton}
            hitSlop={8}
          >
            <Ionicons name="time-outline" size={26} color={colors.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Pengaturan"
            onPress={() => router.push('/settings')}
            style={styles.iconButton}
            hitSlop={8}
          >
            <Ionicons name="settings-outline" size={26} color={colors.text} />
          </Pressable>
        </View>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Profil penglihatan warna: ${profileInfo.shortLabel}. Ketuk untuk mengubah.`}
        onPress={() => router.push({ pathname: '/profile', params: { stage: 'select' } })}
        style={styles.profileChip}
      >
        <Ionicons name="eye-outline" size={18} color={colors.text} />
        <Text style={styles.profileText}>
          Profil: <Text style={styles.profileStrong}>{profileInfo.shortLabel}</Text>
        </Text>
        <Text style={styles.change}>Ubah</Text>
      </Pressable>

      <View style={styles.hero}>
        <Text style={type.display} accessibilityRole="header">
          Ingin tahu warna sebuah benda?
        </Text>
        <Text style={type.bodySecondary}>
          Arahkan kamera ke pakaian, sepatu, perabot, kemasan, atau barang apa pun di sekitarmu.
        </Text>
        <Button
          label="Pindai Warna"
          icon="scan-outline"
          onPress={() => router.push('/scanner')}
          accessibilityHint="Membuka kamera untuk memindai warna benda"
          style={styles.cta}
        />
      </View>

      <View style={styles.section}>
        <Text style={type.label}>CARA KERJA</Text>
        <Illustration name="cameraGuide" size={200} />
        {STEPS.map((step, index) => (
          <View key={step} style={styles.step}>
            <Text style={styles.stepNumber}>{index + 1}</Text>
            <Text style={[type.body, styles.flex]}>{step}</Text>
          </View>
        ))}
      </View>

      {history.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={type.label}>PINDAIAN TERAKHIR</Text>
            <Pressable accessibilityRole="button" onPress={() => router.push('/history')} style={styles.linkButton}>
              <Text style={styles.link}>Lihat semua</Text>
            </Pressable>
          </View>
          {history.slice(0, 3).map((item) => (
            <HistoryRow key={item.id} item={item} compact />
          ))}
        </View>
      ) : (
        <View style={styles.section}>
          <Text style={type.label}>CONTOH HASIL</Text>
          <Illustration name="exampleResult" size={180} />
          <Text style={type.bodySecondary}>
            Setelah memindai, kamu akan melihat nama warna benda, contoh warnanya, kualitas gambar, dan penjelasan
            singkat. Hasil pindaianmu bisa disimpan dan muncul di sini.
          </Text>
        </View>
      )}

      <View style={styles.section}>
        <Text style={type.label}>AI DI PERANGKAT</Text>
        <AiStatus state={model} />
        {model.status === 'ready' ? null : (
          <Button
            label={model.status === 'not_installed' ? 'Instal AI' : 'Lihat status AI'}
            variant="secondary"
            icon={model.status === 'not_installed' ? 'download-outline' : 'information-circle-outline'}
            onPress={() =>
              model.status === 'not_installed' || model.status === 'downloading' || model.status === 'paused'
                ? router.push({ pathname: '/model-setup', params: { from: 'settings' } })
                : router.push('/settings')
            }
          />
        )}
      </View>
    </Screen>
  );
}

function AiStatus({ state }: { state: ModelState }) {
  const ready = state.status === 'ready';
  return (
    <View style={styles.statusRow} accessible>
      <Ionicons name={ready ? 'sparkles-outline' : 'color-palette-outline'} size={20} color={colors.text} />
      <Text style={[type.body, styles.flex]}>
        {ready
          ? 'AI siap dan berjalan di ponselmu, juga tanpa internet.'
          : `${statusLabel(state)}. Warna tetap bisa dikenali tanpa AI dan tanpa internet.`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerActions: { flexDirection: 'row', gap: spacing.xs },
  iconButton: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  profileChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: MIN_TOUCH,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignSelf: 'flex-start',
  },
  profileText: { ...type.body, fontSize: 15 },
  profileStrong: { fontWeight: '700' },
  change: { fontSize: 15, fontWeight: '600', textDecorationLine: 'underline', color: colors.text },
  hero: { gap: spacing.md, paddingVertical: spacing.md },
  cta: { marginTop: spacing.sm, minHeight: 64 },
  section: { gap: spacing.md, paddingTop: spacing.lg, borderTopWidth: 1, borderTopColor: colors.border },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  step: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  stepNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    textAlign: 'center',
    textAlignVertical: 'center',
    lineHeight: 28,
    fontWeight: '700',
    backgroundColor: colors.accent,
    color: colors.text,
    overflow: 'hidden',
  },
  flex: { flex: 1 },
  linkButton: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  link: { fontSize: 15, fontWeight: '600', textDecorationLine: 'underline', color: colors.text },
  statusRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
});
