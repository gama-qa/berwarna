import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { HistoryRow } from '@/components/HistoryRow';
import { Illustration } from '@/components/Illustration';
import { Screen } from '@/components/Screen';
import { colors, radius, spacing, type } from '@/constants/theme';
import { clearHistory, getHistory } from '@/services/storage';
import type { HistoryItem } from '@/types';

export default function HistoryScreen() {
  const router = useRouter();
  const [items, setItems] = useState<HistoryItem[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      getHistory().then(setItems).catch(() => setItems([]));
    }, []),
  );

  const confirmClear = () => {
    Alert.alert('Hapus riwayat?', 'Semua hasil pindai yang tersimpan di ponsel ini akan dihapus.', [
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
    <Screen edges={['top', 'left', 'right']}>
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
          <Text style={[type.bodySecondary, styles.center]}>Hasil pindai yang kamu simpan akan muncul di sini.</Text>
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
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: { gap: spacing.xs },
  empty: { gap: spacing.md, paddingTop: spacing.md },
  center: { textAlign: 'center' },
  list: { gap: spacing.ms },
  item: { padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
});
