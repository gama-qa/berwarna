import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Image, StyleSheet, View } from 'react-native';

import { useProfile } from '@/components/ProfileProvider';
import { useReducedMotion } from '@/components/useReducedMotion';
import { Wordmark } from '@/components/Wordmark';
import { colors } from '@/constants/theme';
import { initModelManager } from '@/services/modelManager';
import { startupRoute } from '@/services/personalIdentity';
import { isOnboarded } from '@/services/storage';

const GLOW = require('../assets/illustrations/splash-glow.webp');

/**
 * Routes to the right first screen. No artificial delay: it stays only as long as the stored state
 * takes to read. The wordmark (180 dp) sits where the native splash image does.
 */
export default function SplashScreen() {
  const router = useRouter();
  const { ready, hasProfile, identity } = useProfile();
  const reducedMotion = useReducedMotion();
  const [glow] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reducedMotion) glow.setValue(1);
    else Animated.timing(glow, { toValue: 1, duration: 400, useNativeDriver: true }).start();
  }, [glow, reducedMotion]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    Promise.all([
      isOnboarded().catch(() => false),
      initModelManager().catch(() => undefined),
    ]).then(([onboarded]) => {
      if (cancelled) return;
      router.replace(startupRoute(onboarded, hasProfile, identity.profileSetupCompleted));
    });
    return () => {
      cancelled = true;
    };
  }, [ready, hasProfile, identity.profileSetupCompleted, router]);

  return (
    <View style={styles.container}>
      <Wordmark width={180} />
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
