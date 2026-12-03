import { Image, type ImageSourcePropType } from 'react-native';

import { resolveAvatarId, type AvatarId } from '@/services/personalIdentity';

export const AVATARS: Record<AvatarId, { name: string; label: string; image: ImageSourcePropType }> = {
  sunny: { name: 'Sunny', label: 'Sunny, karakter matahari', image: require('../assets/avatars/sunny.webp') },
  moss: { name: 'Moss', label: 'Moss, karakter berlekuk', image: require('../assets/avatars/moss.webp') },
  bloom: { name: 'Bloom', label: 'Bloom, karakter bunga', image: require('../assets/avatars/bloom.webp') },
  cloud: { name: 'Cloud', label: 'Cloud, karakter awan', image: require('../assets/avatars/cloud.webp') },
  peach: { name: 'Peach', label: 'Peach, karakter bintang', image: require('../assets/avatars/peach.webp') },
  prism: { name: 'Prism', label: 'Prism, karakter segitiga', image: require('../assets/avatars/prism.webp') },
  orbit: { name: 'Orbit', label: 'Orbit, karakter planet bercincin', image: require('../assets/avatars/orbit.webp') },
  pebble: { name: 'Pebble', label: 'Pebble, karakter batu', image: require('../assets/avatars/pebble.webp') },
};

export function Avatar({ id, size, decorative = false }: { id: string; size: number; decorative?: boolean }) {
  const avatar = AVATARS[resolveAvatarId(id)];
  return (
    <Image
      source={avatar.image}
      style={{ width: size, height: size }}
      resizeMode="contain"
      accessible={!decorative}
      accessibilityLabel={decorative ? undefined : avatar.label}
      importantForAccessibility={decorative ? 'no' : 'auto'}
    />
  );
}
