import { StyleSheet, Text, View } from 'react-native';

import { colors, type } from '@/constants/theme';

export function Wordmark({ size = 30 }: { size?: number }) {
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="Berwarna" style={styles.row}>
      <Text style={[type.wordmark, { fontSize: size }]} maxFontSizeMultiplier={1.4}>
        Berwarna
      </Text>
      <View style={[styles.dot, { width: size * 0.22, height: size * 0.22, marginBottom: size * 0.16 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end' },
  dot: { borderRadius: 999, backgroundColor: colors.accent, borderWidth: 1, borderColor: colors.text, marginLeft: 3 },
});
