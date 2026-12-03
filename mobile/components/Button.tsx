import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

interface ButtonProps {
  label: string;
  onPress: () => void;
  /**
   * primary: yellow pill, the one main action. dark: black pill, for yellow surfaces or where yellow
   * would compete. secondary: white with a hairline. ghost: text only. inverse: outlined, for the camera.
   */
  variant?: 'primary' | 'dark' | 'secondary' | 'ghost' | 'inverse';
  icon?: IconName;
  /** 48 dp tall instead of 56: for controls laid over the camera. */
  compact?: boolean;
  loading?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

const FOREGROUND = {
  primary: colors.primaryText,
  dark: '#FFFFFF',
  secondary: colors.ink,
  ghost: colors.ink,
  inverse: '#FFFFFF',
} as const;

export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  compact = false,
  loading = false,
  disabled = false,
  accessibilityHint,
  style,
}: ButtonProps) {
  const isDisabled = disabled || loading;
  const foreground = FOREGROUND[variant];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        styles[variant],
        compact && styles.compact,
        pressed && styles.pressed,
        pressed && variant === 'primary' && { backgroundColor: colors.primaryPressed },
        pressed && (variant === 'secondary' || variant === 'ghost') && { backgroundColor: '#EAE8E2' },
        isDisabled && styles.disabled,
        style,
      ]}
    >
      <View style={styles.content}>
        {loading ? (
          <ActivityIndicator color={foreground} />
        ) : icon ? (
          <Ionicons name={icon} size={20} color={foreground} />
        ) : null}
        <Text style={[type.button, { color: foreground }, styles.label]}>{label}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 56,
    minWidth: MIN_TOUCH,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    justifyContent: 'center',
  },
  compact: { minHeight: MIN_TOUCH, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  primary: { backgroundColor: colors.primary },
  dark: { backgroundColor: colors.ink },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  ghost: { backgroundColor: 'transparent' },
  inverse: { backgroundColor: 'transparent', borderWidth: 2, borderColor: '#FFFFFF' },
  pressed: { transform: [{ scale: 0.98 }] },
  disabled: { opacity: 0.45 },
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  label: { textAlign: 'center', flexShrink: 1 },
});
