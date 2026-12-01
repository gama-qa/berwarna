import { StyleSheet, View } from 'react-native';

import { colors, radius } from '@/constants/theme';

/** Step dots. The current step is longer as well as darker, so it never relies on color alone. */
export function ProgressIndicator({ current, total }: { current: number; total: number }) {
  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Langkah ${current + 1} dari ${total}`}
      accessibilityValue={{ min: 1, max: total, now: current + 1 }}
    >
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={[styles.dot, i === current && styles.active, i < current && styles.done]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  dot: { width: 8, height: 8, borderRadius: radius.pill, backgroundColor: colors.border },
  done: { backgroundColor: colors.textMuted },
  active: { width: 28, backgroundColor: colors.ink },
});
