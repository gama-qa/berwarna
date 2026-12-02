import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ObjectTile } from '@/components/ObjectTile';
import { Screen } from '@/components/Screen';
import { matchesQuery, SearchField } from '@/components/SearchField';
import { colors, MIN_TOUCH, spacing, type } from '@/constants/theme';
import { subjectFromObject, useLibrary } from '@/services/library';
import { isCompareSlot, setCompareSlot } from '@/services/session';

/** Picks a saved object for a Color Compare slot. Uses the stored measurement, never the thumbnail. */
export default function PickObjectScreen() {
  const router = useRouter();
  const { target } = useLocalSearchParams<{ target?: string }>();
  const library = useLibrary();
  const [query, setQuery] = useState('');
  const slot = isCompareSlot(target) ? target : 'a';
  const objects = (library?.objects ?? []).filter((o) => matchesQuery(o, query));

  return (
    <Screen>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Kembali" onPress={() => router.back()} style={styles.back}>
          <Ionicons name="arrow-back" size={24} color={colors.ink} />
        </Pressable>
        <Text style={type.heading} accessibilityRole="header">
          Pilih benda {slot.toUpperCase()} dari koleksi
        </Text>
      </View>
      {(library?.objects.length ?? 0) > 4 ? <SearchField value={query} onChangeText={setQuery} /> : null}
      {library && library.objects.length === 0 ? <Text style={type.bodySecondary}>Koleksimu masih kosong.</Text> : null}
      {library && library.objects.length > 0 && objects.length === 0 ? <Text style={type.bodySecondary}>Tidak ada benda yang cocok.</Text> : null}
      <View style={styles.grid}>
        {objects.map((o) => (
          <ObjectTile
            key={o.id}
            object={o}
            hint={`Pakai sebagai benda ${slot.toUpperCase()}`}
            onPress={() => {
              setCompareSlot(slot, subjectFromObject(o));
              router.back();
            }}
          />
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  back: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', marginLeft: -spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.ms },
});
