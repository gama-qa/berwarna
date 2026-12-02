import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { ObjectTile } from '@/components/ObjectTile';
import { Screen } from '@/components/Screen';
import { matchesQuery, SearchField } from '@/components/SearchField';
import { TextPromptModal } from '@/components/TextPromptModal';
import { colors, MIN_TOUCH, spacing, type } from '@/constants/theme';
import { deleteCollection, renameCollection, useLibrary } from '@/services/library';
import { setDefaultCollection } from '@/services/session';

/** id = a collection id, 'all' (every saved object) or 'none' (objects without a collection). */
export default function CollectionScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const library = useLibrary();
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState(false);
  // Back on this screen = the "Tambah benda" flow is over.
  useFocusEffect(useCallback(() => setDefaultCollection(null), []));

  if (!library) return <Screen>{null}</Screen>;

  const collection = library.collections.find((c) => c.id === id);
  const name = id === 'all' ? 'Semua benda' : id === 'none' ? 'Tanpa koleksi' : collection?.name;
  const close = () => (router.canGoBack() ? router.back() : router.replace('/library'));

  if (!name) {
    return (
      <Screen footer={<Button label="Kembali ke koleksi" variant="secondary" onPress={() => router.replace('/library')} />}>
        <Text style={type.title}>Koleksi tidak ditemukan</Text>
        <Text style={type.bodySecondary}>Koleksi ini mungkin sudah dihapus.</Text>
      </Screen>
    );
  }

  const items = library.objects.filter((o) => (id === 'all' ? true : id === 'none' ? o.collectionId === null : o.collectionId === id));
  const shown = items.filter((o) => matchesQuery(o, query));

  const addObject = () => {
    const start = (path: '/inspect' | '/scanner') => {
      setDefaultCollection(collection ? collection.id : null);
      router.push(path);
    };
    Alert.alert('Tambah benda', 'Dari mana warna benda ini akan diambil?', [
      { text: 'Batal', style: 'cancel' },
      { text: 'Dari galeri', onPress: () => start('/inspect') },
      { text: 'Pindai kamera', onPress: () => start('/scanner') },
    ]);
  };

  const confirmDelete = () => {
    if (!collection) return;
    const remove = (mode: 'keep' | 'delete') =>
      deleteCollection(collection.id, mode)
        .then(close)
        .catch(() => Alert.alert('Koleksi gagal dihapus', 'Coba lagi.'));
    if (items.length === 0) {
      Alert.alert(`Hapus koleksi "${collection.name}"?`, 'Koleksi ini kosong.', [
        { text: 'Batal', style: 'cancel' },
        { text: 'Hapus', style: 'destructive', onPress: () => void remove('keep') },
      ]);
      return;
    }
    Alert.alert(
      `Hapus koleksi "${collection.name}"?`,
      `Koleksi ini berisi ${items.length} benda. Pilih apa yang terjadi dengan bendanya.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus beserta benda',
          style: 'destructive',
          onPress: () =>
            Alert.alert('Hapus semua benda juga?', `${items.length} benda beserta fotonya akan dihapus permanen dari ponsel ini.`, [
              { text: 'Batal', style: 'cancel' },
              { text: 'Ya, hapus semua', style: 'destructive', onPress: () => void remove('delete') },
            ]),
        },
        { text: 'Simpan benda, hapus koleksi', onPress: () => void remove('keep') },
      ],
    );
  };

  return (
    <Screen footer={<Button label="Tambah benda" icon="add" onPress={addObject} />}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Kembali" onPress={close} style={styles.back}>
          <Ionicons name="arrow-back" size={24} color={colors.ink} />
        </Pressable>
      </View>
      <View style={styles.intro}>
        <Text style={type.display} accessibilityRole="header">
          {name}
        </Text>
        <Text style={type.bodySecondary}>{items.length} benda</Text>
      </View>

      {collection ? (
        <View style={styles.row}>
          <Button label="Ubah nama" icon="create-outline" variant="secondary" onPress={() => setRenaming(true)} style={styles.flex} />
          <Button label="Hapus koleksi" icon="trash-outline" variant="secondary" onPress={confirmDelete} style={styles.flex} />
        </View>
      ) : null}

      {items.length > 4 ? <SearchField value={query} onChangeText={setQuery} /> : null}

      {items.length === 0 ? (
        <Text style={type.bodySecondary}>Belum ada benda di sini. Ketuk “Tambah benda” untuk memindai atau memilih gambar.</Text>
      ) : shown.length === 0 ? (
        <Text style={type.bodySecondary}>Tidak ada benda yang cocok.</Text>
      ) : (
        <View style={styles.grid}>
          {shown.map((o) => (
            <ObjectTile key={o.id} object={o} onPress={() => router.push(`/object/${o.id}`)} />
          ))}
        </View>
      )}

      {collection ? (
        <TextPromptModal
          visible={renaming}
          title="Ubah nama koleksi"
          initialValue={collection.name}
          confirmLabel="Simpan"
          onCancel={() => setRenaming(false)}
          onSubmit={(value) => {
            setRenaming(false);
            renameCollection(collection.id, value).catch(() => Alert.alert('Nama gagal diubah', 'Coba lagi.'));
          }}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center' },
  back: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', marginLeft: -spacing.sm },
  intro: { gap: spacing.xs },
  row: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.ms },
});
