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

export function HistoryRow({ item, compact = false }: { item: HistoryItem; compact?: boolean }) {
  const title = item.objectName ? `${item.objectName} · ${item.colorName}` : item.colorName;
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={`${title}. Kode ${item.hex}. ${formatDate(item.timestamp)}.${compact ? '' : ` ${item.explanation}`}`}
    >
      <View style={[styles.swatch, { backgroundColor: item.hex }]} />
      <View style={styles.text}>
        <Text style={type.heading}>{title}</Text>
        <Text style={type.caption}>
          {item.hex} · {formatDate(item.timestamp)}
        </Text>
        {!compact ? <Text style={[type.bodySecondary, styles.explanation]}>{item.explanation}</Text> : null}
        {!compact && item.personalizedNote ? <Text style={type.caption}>{item.personalizedNote}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  swatch: { width: 44, height: 44, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border },
  text: { flex: 1, gap: 2 },
  explanation: { marginTop: spacing.xs },
});
