import { Image, StyleSheet, type ImageSourcePropType, type StyleProp, type ImageStyle } from 'react-native';

/**
 * Decorative illustrations. Sources are the PNGs in `assets/` (`opening page.png`, `panduan kamera.png`,
 * `contoh hasil deteksi.png`); the app bundles 768 px WebP copies to keep the APK small.
 */
const SOURCES = {
  opening: require('../assets/illustrations/opening-page.webp') as ImageSourcePropType,
  cameraGuide: require('../assets/illustrations/panduan-kamera.webp') as ImageSourcePropType,
  exampleResult: require('../assets/illustrations/contoh-hasil-deteksi.webp') as ImageSourcePropType,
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
