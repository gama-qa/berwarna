import { useFocusEffect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { useCallback } from 'react';

import { TabBar } from '@/components/TabBar';
import { colors } from '@/constants/theme';
import { setDefaultCollection } from '@/services/session';

/** Beranda · (Pindai opens the scanner on the root stack) · Koleksi · Profil. */
export default function TabsLayout() {
  // Leaving a "Tambah benda" flow for the tabs must not preselect that collection on a later save.
  useFocusEffect(useCallback(() => setDefaultCollection(null), []));
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.canvas } }}
    >
      <Tabs.Screen name="home" />
      <Tabs.Screen name="library" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}
