import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { PhotoWithRoi } from '@/components/PhotoWithRoi';
import { QualityBadge } from '@/components/QualityBadge';
import { Screen } from '@/components/Screen';
import { DIGITAL_IMAGE_NOTE } from '@/constants/notes';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { deleteObject, subjectFromObject, useLibrary } from '@/services/library';
import { startCompare } from '@/services/session';

function formatDate(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return new Date(timestamp).toISOString();
  }
}

export default function ObjectScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const library = useLibrary();
  const object = library?.objects.find((o) => o.id === id);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/library'));

  if (!library) return <Screen>{null}</Screen>;
  if (!object) {
    return (
      <Screen footer={<Button label="Kembali" variant="secondary" onPress={close} />}>
        <Text style={type.title}>Benda tidak ditemukan</Text>
        <Text style={type.bodySecondary}>Benda ini mungkin sudah dihapus.</Text>
      </Screen>
    );
  }

  const { color } = object;
  const collectionName = library.collections.find((c) => c.id === object.collectionId)?.name ?? 'Tanpa koleksi';

  const confirmDelete = () =>
    Alert.alert(`Hapus "${object.name}"?`, 'Benda dan fotonya akan dihapus dari ponsel ini. Riwayat pindai tidak berubah.', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: () =>
          deleteObject(object.id)
            .then(close)
            .catch(() => Alert.alert('Benda gagal dihapus', 'Coba lagi.')),
      },
    ]);

  return (
    <Screen
      footer={
        <Button
          label="Bandingkan warna"
          icon="git-compare-outline"
          onPress={() => {
            startCompare(subjectFromObject(object));
            router.push('/compare');
          }}
        />
      }
    >
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Kembali" onPress={close} style={styles.back}>
          <Ionicons name="arrow-back" size={24} color={colors.ink} />
        </Pressable>
        <Text style={[type.caption, styles.flex]} numberOfLines={1}>
          {collectionName}
        </Text>
      </View>

      <View>
        <PhotoWithRoi
          uri={object.imageUri}
          roi={object.roi}
          hex={color.hex}
          label={`Foto ${object.name}, dengan kotak area warna yang diukur`}
          style={styles.photo}
        />
        <View style={[styles.bigSwatch, { backgroundColor: color.hex }]} importantForAccessibility="no" />
      </View>

      <View style={styles.titleBlock} accessible accessibilityLabel={`${object.name}. Warna terukur: ${color.name}, kelompok ${color.family}.`}>
        <Text style={type.title}>{object.name}</Text>
        <Text style={type.label}>Warna terukur{object.source === 'gallery' ? ' dari gambar' : ''}</Text>
        <Text style={styles.colorName}>{color.name}</Text>
        <Text style={type.bodySecondary}>Kelompok warna {color.family}</Text>
      </View>

      {color.quality !== 'good' ? (
        <View style={styles.warning} accessible>
          <QualityBadge level={color.quality} />
          {color.warnings.map((w) => (
            <Text key={w} style={type.body}>
              {w}
            </Text>
          ))}
        </View>
      ) : null}
      {object.source === 'gallery' ? (
        <View style={styles.card}>
          <Text style={type.caption}>{DIGITAL_IMAGE_NOTE}</Text>
        </View>
      ) : null}

      {object.note ? (
        <View style={styles.card}>
          <Text style={type.label}>Catatan</Text>
          <Text style={type.body}>{object.note}</Text>
        </View>
      ) : null}
      {object.aiExplanation ? (
        <View style={styles.card}>
          <Text style={type.label}>Penjelasan AI saat dipindai</Text>
          <Text style={type.body}>{object.aiExplanation}</Text>
        </View>
      ) : null}

      <View style={styles.details}>
        <Row label="Kode HEX" value={color.hex} />
        <Row label="RGB" value={color.rgb.join(', ')} />
        <Row label="Kelompok warna" value={color.family} />
        <Row label="Koleksi" value={collectionName} />
        <Row label="Dipindai" value={formatDate(object.scannedAt)} />
        <Row label="Sumber" value={object.source === 'gallery' ? 'Gambar dari galeri' : 'Kamera'} />
      </View>

      <View style={styles.actions}>
        <Button label="Edit benda" icon="create-outline" variant="secondary" onPress={() => router.push({ pathname: '/save-object', params: { edit: object.id } })} />
        <Button label="Pindahkan koleksi" icon="folder-open-outline" variant="secondary" onPress={() => router.push({ pathname: '/save-object', params: { edit: object.id } })} />
        <Button label="Hapus benda" icon="trash-outline" variant="ghost" onPress={confirmDelete} />
      </View>
    </Screen>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[type.caption, styles.rowLabel]}>{label}</Text>
      <Text style={[type.body, type.strong, styles.rowValue]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  back: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', marginLeft: -spacing.sm },
  photo: { height: 280, borderRadius: radius.xl },
  bigSwatch: { position: 'absolute', right: spacing.lg, bottom: -32, width: 72, height: 72, borderRadius: radius.lg, borderWidth: 4, borderColor: colors.canvas },
  titleBlock: { gap: spacing.xs, paddingRight: 88 },
  colorName: { ...type.display, fontSize: 34, lineHeight: 40 },
  warning: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.warningSurface },
  card: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  details: { gap: spacing.ms },
  row: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.md },
  rowLabel: { width: '40%' },
  rowValue: { flex: 1, textAlign: 'right' },
  actions: { gap: spacing.sm },
  flex: { flex: 1 },
});
