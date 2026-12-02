import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';

export type ScanMode = 'live' | 'focus';

const MODES = [
  { mode: 'live', label: 'Live Scan', icon: 'radio-outline', hint: 'Warna langsung terbaca saat kamera bergerak' },
  { mode: 'focus', label: 'Focus Scan', icon: 'camera-outline', hint: 'Ambil foto, lalu pilih area dan lihat penjelasan AI' },
] as const;

/**
 * Switches between the two scanners. `replace` (not push) so only one camera screen exists at a time;
 * each screen releases its camera when it loses focus. State is shown by icon + text + a filled pill.
 */
export function ScanModeSwitch({ mode }: { mode: ScanMode }) {
  const router = useRouter();
  const go = (next: ScanMode) => {
    if (next === mode) return;
    if (next === 'live') router.replace('/live');
    else router.replace({ pathname: '/scanner', params: { switched: '1' } });
  };
  return (
    <View accessibilityRole="tablist" style={styles.row}>
      {MODES.map((item) => {
        const selected = item.mode === mode;
        return (
          <Pressable
            key={item.mode}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={`${item.label}. ${item.hint}`}
            onPress={() => go(item.mode)}
            style={[styles.pill, selected && styles.pillSelected]}
          >
            <Ionicons name={item.icon} size={18} color={selected ? colors.ink : '#FFFFFF'} />
            <Text style={[type.caption, type.strong, { color: selected ? colors.ink : '#FFFFFF' }]}>{item.label}</Text>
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
});
