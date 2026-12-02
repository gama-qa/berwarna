import { Image } from 'react-native';

const LOGO = require('../assets/logo-in-app.png');
const ASPECT = 1400 / 256;

/** The Berwarna logo. The native splash shows the same file (app.json, 180 dp wide). */
export function Wordmark({ width = 150 }: { width?: number }) {
  return (
    <Image
      source={LOGO}
      style={{ width, height: width / ASPECT }}
      resizeMode="contain"
      accessible
      accessibilityRole="header"
      accessibilityLabel="Berwarna"
    />
  );
}
