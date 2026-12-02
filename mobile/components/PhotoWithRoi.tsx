import { useState } from 'react';
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, radius } from '@/constants/theme';
import { roiToContainBox, type Size } from '@/services/roi';
import type { RegionOfInterest } from '@/types';

/**
 * A photo shown whole ("contain") with the measured area outlined. Without an image it shows the
 * swatch instead, so a saved object always has a visual.
 */
export function PhotoWithRoi({
  uri,
  roi,
  hex,
  label,
  style,
}: {
  uri?: string;
  roi?: RegionOfInterest;
  hex: string;
  label: string;
  style?: StyleProp<ViewStyle>;
}) {
  const [box, setBox] = useState<Size | null>(null);
  const [image, setImage] = useState<Size | null>(null);
  const [failed, setFailed] = useState(false);
  const drawn = roi && box && image ? roiToContainBox(roi, box, image) : null;

  return (
    <View
      style={[styles.frame, !uri || failed ? { backgroundColor: hex } : null, style]}
      onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      accessible={Boolean(label)}
      accessibilityRole="image"
      accessibilityLabel={label}
    >
      {uri && !failed ? (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          resizeMode="contain"
          onLoad={(e) => setImage({ width: e.nativeEvent.source.width, height: e.nativeEvent.source.height })}
          onError={() => setFailed(true)}
        />
      ) : null}
      {drawn && !failed ? <View pointerEvents="none" style={[styles.roi, drawn]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#1A1A1A', borderWidth: 1, borderColor: colors.border },
  roi: { position: 'absolute', borderWidth: 3, borderColor: '#FFFFFF', borderRadius: 6, boxShadow: '0 0 0 1.5px rgba(0,0,0,0.55)' },
});
