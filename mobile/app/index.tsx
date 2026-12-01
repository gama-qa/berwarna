import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useProfile } from '@/components/ProfileProvider';
import { Wordmark } from '@/components/Wordmark';
import { colors, spacing, type } from '@/constants/theme';
import { getModelState, initModelManager } from '@/services/modelManager';
import { isModelSetupSeen, isOnboarded } from '@/services/storage';

const SPLASH_MS = 1200;

export default function SplashScreen() {
  const router = useRouter();
  const { ready, hasProfile } = useProfile();

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const started = Date.now();
    Promise.all([
      isOnboarded().catch(() => false),
      isModelSetupSeen().catch(() => false),
      initModelManager().catch(() => undefined),
    ]).then(([onboarded, setupSeen]) => {
      const wait = Math.max(0, SPLASH_MS - (Date.now() - started));
      setTimeout(() => {
        if (cancelled) return;
        if (!onboarded) router.replace('/onboarding');
        else if (!hasProfile) router.replace('/screening');
        // New users see the AI setup once; anyone with a working model goes straight home.
        else if (!setupSeen && getModelState().status !== 'ready') router.replace('/model-setup');
        else router.replace('/home');
      }, wait);
    });
    return () => {
      cancelled = true;
    };
  }, [ready, hasProfile, router]);

  return (
    <View style={styles.container}>
      <Wordmark size={44} />
      <Text style={styles.tagline}>Kenali warna di sekitarmu.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    gap: spacing.sm,
  },
  tagline: { ...type.bodySecondary },
});
