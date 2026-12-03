import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';

export type ScanMode = 'object' | 'precise';

const MODES = [
  { mode: 'object', label: 'Pindai Objek', short: 'Objek', icon: 'sparkles-outline', hint: 'Foto satu benda, AI menjelaskan warna utamanya' },
  { mode: 'precise', label: 'Pindai Presisi', short: 'Presisi', icon: 'locate-outline', hint: 'Ambil foto, pilih area, lalu ukur warnanya' },
] as const;

/**
 * Switches between the two scanners (Pindai Objek: AI explains one object; Pindai Presisi: measures a chosen area). `replace` (not push) so only one camera screen exists at a time;
 * each screen releases its camera when it loses focus. State is shown by icon + text + a filled pill.
 */
export function ScanModeSwitch({ mode, compact = false }: { mode: ScanMode; compact?: boolean }) {
  const router = useRouter();
  const go = (next: ScanMode) => {
    if (next === mode) return;
    if (next === 'object') router.replace('/object-scan');
    else router.replace({ pathname: '/scanner', params: { switched: '1' } });
  };
  return (
    <View accessibilityRole="tablist" style={[styles.row, compact && styles.rowCompact]}>
      {MODES.map((item) => {
        const selected = item.mode === mode;
        return (
          <Pressable
            key={item.mode}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={`${item.label}. ${item.hint}`}
            onPress={() => go(item.mode)}
            style={[styles.pill, compact && styles.pillCompact, selected && styles.pillSelected]}
          >
            <Ionicons name={item.icon} size={18} color={selected ? colors.ink : '#FFFFFF'} />
            <Text style={[type.caption, type.strong, { color: selected ? colors.ink : '#FFFFFF' }]}>{compact ? item.short : item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignSelf: 'center', gap: spacing.xs, padding: 4, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.14)' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    minHeight: MIN_TOUCH - 8,
    minWidth: 128,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
  },
  pillSelected: { backgroundColor: colors.primary },
  // Over the camera: darker so it stays readable on any scene, and narrow enough to share a row with two buttons.
  rowCompact: { backgroundColor: 'rgba(0,0,0,0.5)' },
  pillCompact: { minWidth: 0, paddingHorizontal: spacing.md },
});
