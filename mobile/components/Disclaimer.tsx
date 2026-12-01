import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { colors, radius, spacing, type } from '@/constants/theme';

export function Disclaimer({ text }: { text: string }) {
  return (
    <View style={styles.box} accessible accessibilityLabel={`Catatan penting. ${text}`}>
      <Ionicons name="information-circle-outline" size={22} color={colors.text} />
      <Text style={[type.body, styles.text]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.warningSurface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  text: { flex: 1, fontSize: 15, lineHeight: 22 },
});
