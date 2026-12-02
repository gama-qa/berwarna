import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { CollectionCard } from '@/components/CollectionCard';
import { HistoryRow } from '@/components/HistoryRow';
import { Illustration } from '@/components/Illustration';
import { Screen } from '@/components/Screen';
import { TextPromptModal } from '@/components/TextPromptModal';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { createCollection, useLibrary } from '@/services/library';
import { SUGGESTED_COLLECTIONS } from '@/services/libraryData';
import { startCompare } from '@/services/session';
import { clearHistory, getHistory } from '@/services/storage';
import type { HistoryItem, SavedObject } from '@/types';

const ACCENTS = [colors.lavender, colors.sage, colors.sky, colors.peach];

/** "Koleksi" tab: saved objects grouped in collections, plus the chronological scan history. */
export default function LibraryScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ view?: string }>();
  const view = params.view === 'history' ? 'history' : 'collections';

  return (
    <Screen edges={['top', 'left', 'right']}>
      <View style={styles.segment} accessibilityRole="tablist">
        {(
          [
            ['collections', 'Koleksi'],
            ['history', 'Riwayat'],
          ] as const
        ).map(([key, label]) => {
          const active = view === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => router.setParams({ view: key })}
              style={[styles.segmentItem, active && styles.segmentActive]}
            >
              <Text style={[type.body, type.strong, { color: active ? '#FFFFFF' : colors.ink }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      {view === 'collections' ? <Collections /> : <History />}
    </Screen>
  );
}

function Collections() {
  const router = useRouter();
  const library = useLibrary();
  const [creating, setCreating] = useState(false);

  if (!library) return <Text style={type.bodySecondary}>Memuat…</Text>;

  const create = (
    <TextPromptModal
      visible={creating}
      title="Koleksi baru"
      suggestions={SUGGESTED_COLLECTIONS.filter((s) => !library.collections.some((c) => c.name === s))}
      confirmLabel="Buat"
      onCancel={() => setCreating(false)}
      onSubmit={async (name) => {
        setCreating(false);
        try {
          const id = await createCollection(name);
          router.push(`/collection/${id}`);
        } catch {
          Alert.alert('Koleksi gagal dibuat', 'Coba lagi.');
        }
      }}
    />
  );

  if (library.objects.length === 0 && library.collections.length === 0) {
    return (
      <View style={styles.empty}>
        <Illustration name="onboardingPersonal" size={240} />
        <Text style={type.display} accessibilityRole="header">
          Mulai koleksi pertamamu.
        </Text>
        <Text style={type.bodySecondary}>Simpan warna benda yang ingin kamu ingat dan gunakan kembali saat dibutuhkan.</Text>
        <Button label="Pindai benda" icon="scan" onPress={() => router.push('/scanner')} />
        <Button label="Buat koleksi" icon="add" variant="secondary" onPress={() => setCreating(true)} />
        {create}
      </View>
    );
  }

  const entries: { id: string; name: string; items: SavedObject[] }[] = [
    { id: 'all', name: 'Semua benda', items: library.objects },
    ...library.collections.map((c) => ({ id: c.id, name: c.name, items: library.objects.filter((o) => o.collectionId === c.id) })),
  ];
  const loose = library.objects.filter((o) => o.collectionId === null);
  if (loose.length > 0 && library.collections.length > 0) entries.push({ id: 'none', name: 'Tanpa koleksi', items: loose });

  return (
    <>
      <View style={styles.intro}>
        <Text style={type.display} accessibilityRole="header">
          Koleksi warnamu.
        </Text>
        <Text style={type.bodySecondary}>Ingat warna benda yang penting buatmu.</Text>
      </View>
      <View style={styles.row}>
        <Button label="Buat koleksi" icon="add" variant="secondary" onPress={() => setCreating(true)} style={styles.flex} />
        <Button
          label="Bandingkan"
          icon="git-compare-outline"
          variant="secondary"
          onPress={() => {
            startCompare();
            router.push('/compare');
          }}
          style={styles.flex}
        />
      </View>
      <View style={styles.cards}>
        {entries.map((entry, i) => (
          <CollectionCard key={entry.id} name={entry.name} items={entry.items} accent={ACCENTS[i % ACCENTS.length]!} onPress={() => router.push(`/collection/${entry.id}`)} />
        ))}
      </View>
      {create}
    </>
  );
}

function History() {
  const router = useRouter();
  const [items, setItems] = useState<HistoryItem[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      getHistory().then(setItems).catch(() => setItems([]));
    }, []),
  );

  const confirmClear = () => {
    Alert.alert('Hapus riwayat?', 'Semua hasil pindai yang tersimpan di riwayat akan dihapus. Benda di koleksi tidak ikut terhapus.', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          await clearHistory();
          setItems([]);
        },
      },
    ]);
  };

  return (
    <>
      <View style={styles.intro}>
        <Text style={type.title} accessibilityRole="header">
          Riwayat
        </Text>
        <Text style={type.caption}>Hanya disimpan di ponsel ini. Foto tidak ikut disimpan.</Text>
      </View>
      {items === null ? (
        <Text style={type.bodySecondary}>Memuat…</Text>
      ) : items.length === 0 ? (
        <View style={styles.empty}>
          <Illustration name="exampleResult" size={200} />
          <Text style={[type.section, styles.center]}>Belum ada warna yang dipindai.</Text>
          <Text style={[type.bodySecondary, styles.center]}>Hasil pindai yang kamu simpan ke riwayat akan muncul di sini.</Text>
          <Button label="Pindai warna" icon="scan" onPress={() => router.push('/scanner')} />
        </View>
      ) : (
        <>
          <View style={styles.list}>
            {items.map((item) => (
              <View key={item.id} style={styles.item}>
                <HistoryRow item={item} />
              </View>
            ))}
          </View>
          <Button label="Hapus riwayat" variant="ghost" icon="trash-outline" onPress={confirmClear} />
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', padding: 4, gap: 4, borderRadius: radius.pill, backgroundColor: colors.surface, alignSelf: 'flex-start' },
  segmentItem: { minHeight: MIN_TOUCH - 4, minWidth: 104, paddingHorizontal: spacing.md, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  segmentActive: { backgroundColor: colors.ink },
  intro: { gap: spacing.xs },
  empty: { gap: spacing.md, paddingTop: spacing.sm },
  center: { textAlign: 'center' },
  row: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
  cards: { gap: spacing.ms },
  list: { gap: spacing.ms },
  item: { padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
});
