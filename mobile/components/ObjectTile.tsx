import { Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { colors, radius, spacing, type } from '@/constants/theme';
import type { SavedObject } from '@/types';

/** Two-column grid tile: thumbnail, object name, and the measured color written out next to its swatch. */
export function ObjectTile({ object, onPress, hint }: { object: SavedObject; onPress: () => void; hint?: string }) {
  const { width } = useWindowDimensions();
  const tile = (width - spacing.lg * 2 - spacing.ms) / 2;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${object.name}, warna ${object.color.name}`}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, { width: tile }, pressed && styles.pressed]}
    >
      <View style={[styles.thumb, { height: tile, backgroundColor: object.color.hex }]}>
        {object.imageUri ? <Image source={{ uri: object.imageUri }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
      </View>
      <Text style={type.heading} numberOfLines={2}>
        {object.name}
      </Text>
      <View style={styles.colorRow}>
        <View style={[styles.dot, { backgroundColor: object.color.hex }]} />
        <Text style={[type.caption, styles.flex]} numberOfLines={1}>
          {object.color.name}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { gap: spacing.xs, paddingBottom: spacing.sm },
  pressed: { opacity: 0.75 },
  thumb: { borderRadius: radius.lg, overflow: 'hidden', marginBottom: spacing.xs, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  colorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(0,0,0,0.2)' },
  flex: { flex: 1 },
});
