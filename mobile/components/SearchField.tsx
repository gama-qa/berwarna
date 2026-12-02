import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, TextInput, View } from 'react-native';

import { colors, radius, spacing, type } from '@/constants/theme';
import type { SavedObject } from '@/types';

export function matchesQuery(object: SavedObject, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || object.name.toLowerCase().includes(q) || object.color.name.toLowerCase().includes(q);
}

export function SearchField({
  value,
  onChangeText,
  placeholder = 'Cari nama benda atau warna',
  label = 'Cari benda',
}: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  label?: string;
}) {
  return (
    <View style={styles.field}>
      <Ionicons name="search" size={20} color={colors.textSecondary} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={label}
        style={styles.input}
        returnKeyType="search"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 52,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  input: { ...type.body, flex: 1, paddingVertical: spacing.sm },
});
