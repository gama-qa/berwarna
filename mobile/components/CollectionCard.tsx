import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, radius, spacing, type } from '@/constants/theme';
import type { SavedObject } from '@/types';

/** Editorial card: up to three real thumbnails layered like a small stack. No placeholders posing as items. */
export function CollectionCard({ name, items, accent, onPress }: { name: string; items: SavedObject[]; accent: string; onPress: () => void }) {
  const stack = items.slice(0, 3);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${items.length} benda`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { backgroundColor: accent }, pressed && styles.pressed]}
    >
      <View style={styles.cardText}>
        <Text style={type.section} numberOfLines={2}>
          {name}
        </Text>
        <Text style={[type.caption, styles.count]}>{items.length === 0 ? 'Belum ada benda' : `${items.length} benda`}</Text>
      </View>
      <View style={styles.stack} importantForAccessibility="no-hide-descendants">
        {stack.length === 0 ? (
          <View style={[styles.stackItem, styles.stackEmpty]} />
        ) : (
          stack.map((o, i) => (
            <View
              key={o.id}
              style={[
                styles.stackItem,
                { backgroundColor: o.color.hex, right: i * 22, transform: [{ rotate: `${(i - (stack.length - 1) / 2) * 9}deg` }], zIndex: 3 - i },
              ]}
            >
              {o.imageUri ? <Image source={{ uri: o.imageUri }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
            </View>
          ))
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', minHeight: 132, padding: spacing.lg, borderRadius: radius.xl, overflow: 'hidden' },
  pressed: { opacity: 0.85 },
  cardText: { flex: 1, gap: spacing.xs, paddingRight: spacing.md },
  count: { color: colors.ink },
  stack: { width: 128, height: 96 },
  stackItem: {
    position: 'absolute',
    top: 4,
    width: 72,
    height: 88,
    borderRadius: radius.md,
    borderWidth: 3,
    borderColor: colors.surface,
    overflow: 'hidden',
    boxShadow: '0 8px 18px -8px rgba(25,25,25,0.35)',
  },
  stackEmpty: { right: 20, backgroundColor: 'rgba(255,255,255,0.45)', borderStyle: 'dashed', borderColor: 'rgba(25,25,25,0.35)', boxShadow: 'none' },
});
