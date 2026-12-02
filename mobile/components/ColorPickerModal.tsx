import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { SearchField } from '@/components/SearchField';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { PALETTE } from '@/services/dna';
import type { DifficultyColor } from '@/types';

/** Picks one color of the 62-color reference palette by its written name (the swatch only illustrates it). */
export function ColorPickerModal({
  visible,
  title,
  selectedId,
  excludeId,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title: string;
  selectedId?: string;
  excludeId?: string;
  onSelect: (color: DifficultyColor) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const items = PALETTE.filter((c) => c.id !== excludeId && (!q || c.name_id.toLowerCase().includes(q)));

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.screen} accessibilityViewIsModal>
        <Text style={type.section} accessibilityRole="header">
          {title}
        </Text>
        <SearchField value={query} onChangeText={setQuery} placeholder="Cari nama warna" label="Cari warna" />
        <FlatList
          data={items}
          keyExtractor={(c) => c.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={type.bodySecondary}>Tidak ada warna yang cocok.</Text>}
          renderItem={({ item }) => {
            const selected = item.id === selectedId;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${item.name_id}${selected ? ', dipilih' : ''}`}
                onPress={() => {
                  setQuery('');
                  onSelect({ colorId: item.id, name: item.name_id, hex: item.hex });
                }}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                <View style={[styles.swatch, { backgroundColor: item.hex }]} />
                <Text style={[type.body, styles.name]}>{item.name_id}</Text>
                {selected ? <Ionicons name="checkmark-circle" size={22} color={colors.ink} /> : null}
              </Pressable>
            );
          }}
        />
        <Button label="Tutup" variant="secondary" onPress={onClose} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, gap: spacing.md, padding: spacing.lg, paddingTop: spacing.xl, backgroundColor: colors.canvas },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: MIN_TOUCH + 4 },
  pressed: { opacity: 0.7 },
  swatch: { width: 36, height: 36, borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(0,0,0,0.2)' },
  name: { flex: 1 },
});
