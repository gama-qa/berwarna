import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, radius, spacing } from '@/constants/theme';
import type { QualityLevel } from '@/types';

const QUALITY: Record<QualityLevel, { label: string; icon: ComponentProps<typeof Ionicons>['name'] }> = {
  good: { label: 'Kualitas gambar baik', icon: 'checkmark-circle-outline' },
  uncertain: { label: 'Hasil kurang pasti', icon: 'help-circle-outline' },
  poor: { label: 'Kualitas gambar buruk', icon: 'alert-circle-outline' },
};

export function QualityBadge({ level }: { level: QualityLevel }) {
  const info = QUALITY[level];
  return (
    <View
      accessible
      accessibilityLabel={info.label}
      style={[styles.badge, level !== 'good' && styles.attention]}
    >
      <Ionicons name={info.icon} size={18} color={level === 'poor' ? colors.danger : colors.text} />
      <Text style={[styles.text, level === 'poor' && { color: colors.danger }]}>{info.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  attention: { backgroundColor: colors.warningSurface },
  text: { fontSize: 14, fontWeight: '600', color: colors.text },
});
