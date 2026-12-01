import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { HistoryRow } from '@/components/HistoryRow';
import { Illustration } from '@/components/Illustration';
import { Screen } from '@/components/Screen';
import { colors, MIN_TOUCH, spacing, type } from '@/constants/theme';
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
    <Screen
      footer={
        items && items.length > 0 ? (
          <Button label="Hapus riwayat" variant="secondary" icon="trash-outline" onPress={confirmClear} />
        ) : undefined
      }
    >
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Kembali"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
          style={styles.back}
        >
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>
        <Text style={type.title} accessibilityRole="header">
          Riwayat pindai
        </Text>
      </View>
      <Text style={type.caption}>Riwayat hanya disimpan di ponsel ini. Foto tidak ikut disimpan.</Text>

      {items === null ? (
        <Text style={type.bodySecondary}>Memuat…</Text>
      ) : items.length === 0 ? (
        <View style={styles.empty}>
          <Illustration name="exampleResult" size={180} />
          <Text style={type.heading}>Belum ada riwayat</Text>
          <Text style={type.bodySecondary}>Hasil pindai yang kamu simpan akan muncul di sini.</Text>
          <Button label="Pindai Warna" icon="scan-outline" onPress={() => router.replace('/scanner')} />
        </View>
      ) : (
        <View style={styles.list}>
          {items.map((item) => (
            <View key={item.id} style={styles.item}>
              <HistoryRow item={item} />
            </View>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  back: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', marginLeft: -spacing.sm },
  empty: { gap: spacing.md, paddingTop: spacing.lg },
  list: { gap: spacing.md },
  item: { paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
});
