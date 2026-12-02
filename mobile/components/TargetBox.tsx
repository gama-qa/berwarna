import { StyleSheet, View } from 'react-native';

import { radius } from '@/constants/theme';
import type { Box } from '@/services/roi';

const CORNER = 22;

/**
 * The targeting guide. It is drawn on exactly the `box` the caller maps to the ROI, so what the
 * user sees is what the Color Engine measures. White on a dark halo: visible on any background.
 */
export function TargetBox({ box }: { box: Box }) {
  return (
    <View pointerEvents="none" style={[styles.guide, { left: box.x, top: box.y, width: box.size, height: box.size }]}>
      <View style={styles.outline} />
      <View style={[styles.corner, styles.tl]} />
      <View style={[styles.corner, styles.tr]} />
      <View style={[styles.corner, styles.bl]} />
      <View style={[styles.corner, styles.br]} />
      <View style={styles.dot} />
    </View>
  );
}

const styles = StyleSheet.create({
  guide: { position: 'absolute' },
  outline: {
    ...StyleSheet.absoluteFill,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    borderRadius: radius.sm,
    // The dark edges carry the guide on white backgrounds, so keep them near-opaque.
    boxShadow: '0 0 0 2px rgba(0,0,0,0.85), inset 0 0 0 2px rgba(0,0,0,0.85)',
  },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: '#FFFFFF' },
  tl: { left: -3, top: -3, borderLeftWidth: 5, borderTopWidth: 5, borderTopLeftRadius: radius.md },
  tr: { right: -3, top: -3, borderRightWidth: 5, borderTopWidth: 5, borderTopRightRadius: radius.md },
  bl: { left: -3, bottom: -3, borderLeftWidth: 5, borderBottomWidth: 5, borderBottomLeftRadius: radius.md },
  br: { right: -3, bottom: -3, borderRightWidth: 5, borderBottomWidth: 5, borderBottomRightRadius: radius.md },
  dot: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: 8,
    height: 8,
    marginLeft: -4,
    marginTop: -4,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
    boxShadow: '0 0 0 2px rgba(0,0,0,0.85)',
  },
});
