import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/Button';
import { IdentityForm } from '@/components/IdentityForm';
import { Illustration, type IllustrationName } from '@/components/Illustration';
import { useProfile } from '@/components/ProfileProvider';
import { ProgressIndicator } from '@/components/ProgressIndicator';
import { Screen } from '@/components/Screen';
import { useReducedMotion } from '@/components/useReducedMotion';
import { colors, MIN_TOUCH, spacing, type } from '@/constants/theme';
import { setOnboarded } from '@/services/storage';

const SLIDES: { illustration: IllustrationName; title: string; body: string; cta: string }[] = [
  {
    illustration: 'onboardingEveryday',
    title: 'Kenali warna dengan caramu.',
    body: 'Temukan warna benda di sekitarmu dengan lebih mudah, tanpa harus selalu bertanya kepada orang lain.',
    cta: 'Lanjutkan',
  },
  {
    illustration: 'onboardingScan',
    title: 'Pindai. Kenali. Lebih yakin.',
    body: 'Arahkan kamera ke sebuah benda dan dapatkan informasi warna yang mudah dipahami.',
    cta: 'Lanjutkan',
  },
  {
    illustration: 'onboardingPersonal',
    title: 'Pengalaman yang lebih personal.',
    body: 'Berwarna menyesuaikan penjelasan dengan profil penglihatan warnamu.',
    cta: 'Mulai sekarang',
  },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const { identity, updateIdentity } = useProfile();
  const [index, setIndex] = useState(0);
  const [settingUpProfile, setSettingUpProfile] = useState(false);
  const [appear] = useState(() => new Animated.Value(1));
  const slide = SLIDES[index]!;
  const last = index === SLIDES.length - 1;

  useEffect(() => {
    if (reducedMotion) return;
    appear.setValue(0);
    Animated.timing(appear, { toValue: 1, duration: 260, useNativeDriver: true }).start();
  }, [index, appear, reducedMotion]);

  const start = () => setSettingUpProfile(true);
  const next = () => (last ? start() : setIndex(index + 1));

  if (settingUpProfile) {
    return (
      <IdentityForm
        identity={identity}
        setupStep={{ current: SLIDES.length, total: SLIDES.length + 1 }}
        onBack={() => setSettingUpProfile(false)}
        onSave={async (name, avatarId) => {
          await updateIdentity(name, avatarId);
          await setOnboarded();
          router.replace('/screening');
        }}
      />
    );
  }

  // Large but never pushes the text and CTA off small screens.
  const artSize = Math.max(200, Math.min(width - spacing.lg * 2, height * 0.42, 380));

  return (
    <Screen footer={<Button label={slide.cta} icon={last ? undefined : 'arrow-forward'} onPress={next} />}>
      <View style={styles.topBar}>
        {index > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kembali"
            onPress={() => setIndex(index - 1)}
            style={styles.iconButton}
          >
            <Ionicons name="arrow-back" size={24} color={colors.ink} />
          </Pressable>
        ) : (
          <View style={styles.iconButton} />
        )}
        {!last ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Lewati pengenalan" onPress={start} style={styles.skip}>
            <Text style={[type.body, type.strong]}>Lewati</Text>
          </Pressable>
        ) : null}
      </View>

      <Animated.View
        style={[
          styles.slide,
          { opacity: appear, transform: [{ translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] },
        ]}
      >
        <Illustration name={slide.illustration} size={artSize} />
        <View style={styles.text} accessibilityLiveRegion="polite">
          <ProgressIndicator current={index} total={SLIDES.length + 1} />
          <Text style={type.hero} accessibilityRole="header">
            {slide.title}
          </Text>
          <Text style={type.bodySecondary}>{slide.body}</Text>
        </View>
      </Animated.View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: -spacing.sm },
  iconButton: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  skip: { minHeight: MIN_TOUCH, paddingHorizontal: spacing.sm, justifyContent: 'center' },
  slide: { gap: spacing.lg },
  text: { gap: spacing.ms },
});
