import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Animated, Image, StyleSheet, View } from 'react-native';

import { useProfile } from '@/components/ProfileProvider';
import { useReducedMotion } from '@/components/useReducedMotion';
import { Wordmark } from '@/components/Wordmark';
import { colors } from '@/constants/theme';
import { getModelState, initModelManager } from '@/services/modelManager';
import { isModelSetupSeen, isOnboarded } from '@/services/storage';

const GLOW = require('../assets/illustrations/splash-glow.webp');

/**
 * Routes to the right first screen. No artificial delay: it stays only as long as the stored state
 * takes to read. The wordmark (size 42) sits where the native splash image (200 dp) does.
 */
export default function SplashScreen() {
  const router = useRouter();
  const { ready, hasProfile } = useProfile();
  const reducedMotion = useReducedMotion();
  const glow = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reducedMotion) glow.setValue(1);
    else Animated.timing(glow, { toValue: 1, duration: 400, useNativeDriver: true }).start();
  }, [glow, reducedMotion]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    Promise.all([
      isOnboarded().catch(() => false),
      isModelSetupSeen().catch(() => false),
      initModelManager().catch(() => undefined),
    ]).then(([onboarded, setupSeen]) => {
      if (cancelled) return;
      if (!onboarded) router.replace('/onboarding');
      else if (!hasProfile) router.replace('/screening');
      // New users see the AI setup once; anyone with a working model goes straight home.
      else if (!setupSeen && getModelState().status !== 'ready') router.replace('/model-setup');
      else router.replace('/home');
    });
    return () => {
      cancelled = true;
    };
  }, [ready, hasProfile, router]);

  return (
    <View style={styles.container}>
      <Wordmark size={42} />
      <Animated.View pointerEvents="none" style={[styles.glow, { opacity: glow }]}>
        <Image source={GLOW} style={styles.glowImage} resizeMode="stretch" accessible={false} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  glow: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '38%' },
  glowImage: { width: '100%', height: '100%' },
});
