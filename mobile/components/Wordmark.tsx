import { Text } from 'react-native';

import { colors, type } from '@/constants/theme';

/** Typographic wordmark "berwarna." The native splash uses the same mark (assets/splash-wordmark.png). */
export function Wordmark({ size = 26 }: { size?: number }) {
  return (
    <Text
      accessibilityRole="header"
      accessibilityLabel="Berwarna"
      maxFontSizeMultiplier={1.3}
      style={[type.wordmark, { fontSize: size, lineHeight: size * 1.2, letterSpacing: -size * 0.03 }]}
    >
      berwarna<Text style={{ color: colors.primary }}>.</Text>
    </Text>
  );
}
