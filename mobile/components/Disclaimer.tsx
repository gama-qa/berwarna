import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { colors, radius, spacing, type } from '@/constants/theme';

export function Disclaimer({ text }: { text: string }) {
  return (
    <View style={styles.box} accessible accessibilityLabel={`Catatan penting. ${text}`}>
      <Ionicons name="information-circle-outline" size={22} color={colors.ink} />
      <Text style={[type.body, styles.text]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    gap: spacing.ms,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.warningSurface,
  },
  text: { flex: 1, fontSize: 15, lineHeight: 22 },
});
