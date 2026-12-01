import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/Button';
import { HistoryRow } from '@/components/HistoryRow';
import { useProfile } from '@/components/ProfileProvider';
import { Screen } from '@/components/Screen';
import { Wordmark } from '@/components/Wordmark';
import { PROFILES } from '@/constants/profiles';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { getBaseUrl, getDefaultBaseUrl, getHealth, normalizeBaseUrl } from '@/services/api';
import { getHistory, setServerUrlOverride } from '@/services/storage';
import type { HealthResponse, HistoryItem } from '@/types';

type ServerState =
  | { kind: 'checking' }
  | { kind: 'online'; health: HealthResponse }
  | { kind: 'offline'; message: string };

const STEPS = [
  'Arahkan kotak bidik ke bagian benda yang ingin dikenali.',
  'Ambil foto, lalu ketuk foto bila ingin memindahkan kotak.',
  'Baca atau dengarkan nama warna dan penjelasannya.',
];

export default function HomeScreen() {
  const router = useRouter();
  const { profile } = useProfile();
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [server, setServer] = useState<ServerState>({ kind: 'checking' });
  const [editingUrl, setEditingUrl] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');

  const checkServer = useCallback(async () => {
    setServer({ kind: 'checking' });
    try {
      const health = await getHealth();
      setServer({ kind: 'online', health });
    } catch (error) {
      setServer({ kind: 'offline', message: error instanceof Error ? error.message : 'Server tidak dapat dihubungi.' });
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      getHistory().then(setHistory).catch(() => setHistory([]));
      void checkServer();
    }, [checkServer]),
  );

  const openUrlEditor = async () => {
    setUrlDraft(await getBaseUrl());
    setEditingUrl(true);
  };

  const saveUrl = async (value: string | null) => {
    await setServerUrlOverride(value ? normalizeBaseUrl(value) : null);
    setEditingUrl(false);
    void checkServer();
  };

  const profileInfo = PROFILES[profile];

  return (
    <Screen>
      <View style={styles.header}>
        <Wordmark size={28} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Riwayat pindai"
          onPress={() => router.push('/history')}
          style={styles.iconButton}
          hitSlop={8}
        >
          <Ionicons name="time-outline" size={26} color={colors.text} />
        </Pressable>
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
      ) : null}

      <View style={styles.section}>
        <Text style={type.label}>STATUS SERVER</Text>
        <ServerStatus state={server} />
        {editingUrl ? (
          <View style={styles.urlEditor}>
            <Text style={type.caption}>Alamat server (contoh: http://192.168.1.10:8000)</Text>
            <TextInput
              value={urlDraft}
              onChangeText={setUrlDraft}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              accessibilityLabel="Alamat server"
              style={styles.input}
              placeholder={getDefaultBaseUrl() || 'http://192.168.x.x:8000'}
              placeholderTextColor={colors.textSecondary}
            />
            <View style={styles.row}>
              <Button label="Simpan" onPress={() => saveUrl(urlDraft)} style={styles.flex} />
              <Button label="Bawaan" variant="secondary" onPress={() => saveUrl(null)} style={styles.flex} />
            </View>
          </View>
        ) : (
          <View style={styles.row}>
            <Button label="Periksa ulang" variant="secondary" icon="refresh" onPress={checkServer} style={styles.flex} />
            <Button label="Ubah alamat" variant="secondary" onPress={openUrlEditor} style={styles.flex} />
          </View>
        )}
      </View>
    </Screen>
  );
}

function ServerStatus({ state }: { state: ServerState }) {
  if (state.kind === 'checking') {
    return <Text style={type.bodySecondary}>Memeriksa koneksi…</Text>;
  }
  if (state.kind === 'offline') {
    return (
      <View style={styles.statusRow} accessible>
        <Ionicons name="cloud-offline-outline" size={20} color={colors.danger} />
        <Text style={[type.body, styles.flex]}>{state.message}</Text>
      </View>
    );
  }
  const ai = state.health.ai;
  return (
    <View style={styles.statusList}>
      <View style={styles.statusRow} accessible>
        <Ionicons name="checkmark-circle-outline" size={20} color={colors.text} />
        <Text style={[type.body, styles.flex]}>Server terhubung. Pengenalan warna siap.</Text>
      </View>
      <View style={styles.statusRow} accessible>
        <Ionicons name={ai?.ready ? 'sparkles-outline' : 'remove-circle-outline'} size={20} color={colors.text} />
        <Text style={[type.body, styles.flex]}>
          {ai?.ready
            ? `AI lokal siap (${ai.model}).`
            : `AI lokal belum tersedia${ai?.detail ? `: ${ai.detail}` : '.'} Warna tetap bisa dikenali.`}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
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
  row: { flexDirection: 'row', gap: spacing.sm },
  statusList: { gap: spacing.sm },
  statusRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  urlEditor: { gap: spacing.sm },
  input: {
    minHeight: MIN_TOUCH,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.surface,
  },
});
