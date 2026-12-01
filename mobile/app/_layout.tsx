import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { ProfileProvider } from '@/components/ProfileProvider';
import { colors } from '@/constants/theme';
import { initModelManager } from '@/services/modelManager';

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
          contentStyle: { backgroundColor: colors.background },
          animation: 'fade',
        }}
      />
    </ProfileProvider>
  );
}
