import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, radius, spacing, type } from '@/constants/theme';
import type { QualityLevel } from '@/types';

const QUALITY: Record<QualityLevel, { label: string; icon: ComponentProps<typeof Ionicons>['name'] }> = {
  good: { label: 'Kualitas gambar baik', icon: 'checkmark-circle-outline' },
  uncertain: { label: 'Hasil kurang pasti', icon: 'help-circle-outline' },
  poor: { label: 'Kualitas gambar buruk', icon: 'alert-circle-outline' },
};

/** Icon shape + text carry the level; color only reinforces it. */
export function QualityBadge({ level }: { level: QualityLevel }) {
  const info = QUALITY[level];
  const tint = level === 'poor' ? colors.error : level === 'good' ? colors.success : colors.ink;
  return (
    <View accessible accessibilityLabel={info.label} style={[styles.badge, level !== 'good' && styles.attention]}>
      <Ionicons name={info.icon} size={18} color={tint} />
      <Text style={[type.caption, type.strong, { color: tint }]}>{info.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    paddingHorizontal: spacing.ms,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  attention: { backgroundColor: colors.warningSurface },
});
