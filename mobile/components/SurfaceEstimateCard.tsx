import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';

import { colors, radius, spacing, type } from '@/constants/theme';
import { describeEstimate } from '@/services/colorIdentity';
import type { ColorRecognition } from '@/services/colorIdentity';

/** Phase 3I.3: the surface-color estimate, always apart from "Warna terukur". Renders nothing when there is nothing to add. */
export function SurfaceEstimateCard({ recognition }: { recognition: ColorRecognition | undefined }) {
  const copy = describeEstimate(recognition);
  if (!copy) return null;
  const label = [copy.title, copy.kind === 'estimate' ? copy.name : '', copy.candidates.length ? `Kemungkinan: ${copy.candidates.join(', ')}` : '', ...copy.notes, copy.measured]
    .filter(Boolean)
    .join('. ');
  return (
    <View style={styles.card} accessible accessibilityLabel={label}>
      <Ionicons name={copy.kind === 'estimate' ? 'sunny-outline' : 'help-circle-outline'} size={22} color={colors.ink} />
      <View style={styles.body}>
        <Text style={type.label}>{copy.title}</Text>
        {copy.kind === 'estimate' ? <Text style={type.section}>{copy.name}</Text> : null}
        {copy.candidates.length ? <Text style={type.body}>Kemungkinan: {copy.candidates.join(', ')}</Text> : null}
        {copy.notes.map((note) => (
          <Text key={note} style={type.bodySecondary}>{note}</Text>
        ))}
        <Text style={type.caption}>{copy.measured}</Text>
        {copy.estimatedHex ? <Text style={type.caption}>HEX perkiraan bagian terang: {copy.estimatedHex}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', gap: spacing.ms, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  body: { flex: 1, gap: spacing.xs },
});
