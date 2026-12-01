import { StyleSheet, Text, View } from 'react-native';

import { colors, radius, spacing, type } from '@/constants/theme';
import type { HistoryItem } from '@/types';

function formatDate(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(timestamp).toISOString();
  }
}

/** Swatch-led row. The color name is always written out; the swatch only illustrates it. */
export function HistoryRow({ item, compact = false }: { item: HistoryItem; compact?: boolean }) {
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={`${item.colorName}${item.objectName ? `, ${item.objectName}` : ''}. Kode ${item.hex}. ${formatDate(item.timestamp)}.${compact ? '' : ` ${item.explanation}`}`}
    >
      <View style={[styles.swatch, compact && styles.swatchCompact, { backgroundColor: item.hex }]} />
      <View style={styles.text}>
        <Text style={type.heading}>{item.colorName}</Text>
        <Text style={type.caption}>
          {item.objectName ? `${item.objectName} · ` : ''}
          {formatDate(item.timestamp)}
        </Text>
        {!compact ? <Text style={[type.bodySecondary, styles.explanation]}>{item.explanation}</Text> : null}
        {!compact && item.personalizedNote ? <Text style={type.caption}>{item.personalizedNote}</Text> : null}
        {!compact ? <Text style={[type.caption, styles.hex]}>{item.hex}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  swatch: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0,0,0,0.12)',
  },
  swatchCompact: { width: 48, height: 48, borderRadius: radius.sm + 2 },
  text: { flex: 1, gap: 2, justifyContent: 'center', minHeight: 48 },
  explanation: { marginTop: spacing.xs },
  hex: { color: colors.textMuted },
});
