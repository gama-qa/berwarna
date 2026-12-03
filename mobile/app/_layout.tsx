import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { AiSourceModal } from '@/components/AiSourceModal';
import { ProfileProvider } from '@/components/ProfileProvider';
import { colors } from '@/constants/theme';
import { initModelManager } from '@/services/modelManager';

// The native splash shows the same wordmark at the same spot as app/index.tsx, so a short fade suffices.
SplashScreen.setOptions({ duration: 250, fade: true });

export default function RootLayout() {
  useEffect(() => {
    // Restores the AI install state (and resumes nothing on its own: the user decides).
    void initModelManager();
  }, []);

  return (
    <ProfileProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.canvas },
          animation: 'fade',
          animationDuration: 200,
        }}
      >
        <Stack.Screen name="scanner" options={{ animation: 'slide_from_bottom', contentStyle: { backgroundColor: colors.camera } }} />
        <Stack.Screen name="object-scan" options={{ animation: 'fade', contentStyle: { backgroundColor: colors.camera } }} />
      </Stack>
      <AiSourceModal />
    </ProfileProvider>
  );
}
