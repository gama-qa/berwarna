import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, MIN_TOUCH, radius, shadow, spacing, type } from '@/constants/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

const TABS: Record<string, { label: string; icon: IconName; activeIcon: IconName }> = {
  home: { label: 'Beranda', icon: 'home-outline', activeIcon: 'home' },
  library: { label: 'Koleksi', icon: 'albums-outline', activeIcon: 'albums' },
  settings: { label: 'Profil', icon: 'person-outline', activeIcon: 'person' },
};

/**
 * Floating pill tab bar (Beranda · Pindai · Koleksi · Profil). "Pindai" is not a tab: it opens the full-screen scanner on the root stack,
 * so the bar is never shown over the camera. Active tab = dark pill + filled icon + selected state.
 */
export function TabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const router = useRouter();

  const tabs = state.routes.map((route, index) => {
    const info = TABS[route.name];
    if (!info) return null;
    const focused = state.index === index;
    const onPress = () => {
      const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (!focused && !event.defaultPrevented) navigateToTab(route.key);
    };
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityLabel={info.label}
        accessibilityState={{ selected: focused }}
        onPress={onPress}
        style={({ pressed }) => [styles.item, focused && styles.itemActive, pressed && !focused && styles.pressed]}
      >
        <Ionicons name={focused ? info.activeIcon : info.icon} size={22} color={focused ? '#FFFFFF' : colors.ink} />
        <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={[styles.label, focused && styles.labelActive]}>
          {info.label}
        </Text>
      </Pressable>
    );
  });

  const scan = (
    <Pressable
      key="scan"
      accessibilityRole="button"
      accessibilityLabel="Pindai warna"
      accessibilityHint="Membuka kamera untuk memotret benda"
      onPress={() => router.push('/object-scan')}
      style={({ pressed }) => [styles.item, pressed && styles.pressed]}
    >
      <View style={styles.scanIcon}>
        <Ionicons name="scan" size={16} color={colors.primaryText} />
      </View>
      <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={styles.label}>
        Pindai
      </Text>
    </Pressable>
  );

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, spacing.sm) + spacing.xs }]}>
      <View style={styles.bar} accessibilityRole="tablist">
        {tabs[0]}
        {scan}
        {tabs.slice(1)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: spacing.md, paddingTop: spacing.xs, backgroundColor: colors.canvas },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    padding: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    ...shadow.soft,
  },
  item: {
    flex: 1,
    minHeight: 56,
    minWidth: MIN_TOUCH,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 6,
  },
  itemActive: { backgroundColor: colors.ink },
  pressed: { backgroundColor: '#EFEDE7' },
  label: { ...type.label, fontSize: 12, lineHeight: 16, letterSpacing: 0, color: colors.ink },
  labelActive: { color: '#FFFFFF' },
  scanIcon: {
    width: 30,
    height: 22,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
});
