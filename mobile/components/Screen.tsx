import type { ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { colors, spacing } from '@/constants/theme';

interface ScreenProps {
  children: ReactNode;
  /** Pinned to the bottom, outside the scroll area (primary actions). */
  footer?: ReactNode;
  scroll?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  /** Tab screens drop 'bottom': the tab bar owns the bottom inset. */
  edges?: Edge[];
}

const ALL_EDGES: Edge[] = ['top', 'bottom', 'left', 'right'];

export function Screen({ children, footer, scroll = true, contentStyle, edges = ALL_EDGES }: ScreenProps) {
  return (
    <SafeAreaView style={styles.safe} edges={edges}>
      {/* Android draws edge to edge, so the window doesn't resize for the keyboard by itself. */}
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        {scroll ? (
          <ScrollView contentContainerStyle={[styles.content, contentStyle]} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.content, styles.fill, contentStyle]}>{children}</View>
        )}
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xl, gap: spacing.lg },
  fill: { flex: 1 },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.ms,
    paddingBottom: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.canvas,
  },
});
