import { Image, StyleSheet, type ImageSourcePropType, type StyleProp, type ImageStyle } from 'react-native';

/**
 * Decorative illustrations, 800 px WebP. The flat drawings come from the PNGs in `assets/`; the
 * onboarding/home compositions layer them with translucent color cards (rendered from HTML/CSS,
 * see docs/PHASE_1_UI_UX_REVAMP.md).
 */
const SOURCES = {
  opening: require('../assets/illustrations/opening-page.webp') as ImageSourcePropType,
  cameraGuide: require('../assets/illustrations/panduan-kamera.webp') as ImageSourcePropType,
  exampleResult: require('../assets/illustrations/contoh-hasil-deteksi.webp') as ImageSourcePropType,
  onboardingEveryday: require('../assets/illustrations/onboarding-everyday.webp') as ImageSourcePropType,
  onboardingScan: require('../assets/illustrations/onboarding-scan.webp') as ImageSourcePropType,
  onboardingPersonal: require('../assets/illustrations/onboarding-personal.webp') as ImageSourcePropType,
  homeHero: require('../assets/illustrations/home-hero.webp') as ImageSourcePropType,
};

export type IllustrationName = keyof typeof SOURCES;

interface IllustrationProps {
  name: IllustrationName;
  /** Rendered height in dp; width follows (images are square). */
  size?: number;
  style?: StyleProp<ImageStyle>;
}

/** Purely decorative: hidden from screen readers, the surrounding text carries the meaning. */
export function Illustration({ name, size = 220, style }: IllustrationProps) {
  return (
    <Image
      source={SOURCES[name]}
      style={[styles.image, { width: size, height: size }, style]}
      resizeMode="contain"
      accessible={false}
      importantForAccessibility="no"
      accessibilityElementsHidden
    />
  );
}

const styles = StyleSheet.create({
  image: { alignSelf: 'center' },
});
