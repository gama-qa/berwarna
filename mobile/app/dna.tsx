import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { Alert, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { useProfile } from '@/components/ProfileProvider';
import { Screen } from '@/components/Screen';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { visionProfileSummary } from '@/constants/profiles';
import { insights } from '@/services/colorDna';
import { clearFeedback, deletePair, setPersonalNotes, useDna } from '@/services/dna';
import type { ColorDifficultyPair, DifficultySource } from '@/types';

const SOURCE: Record<DifficultySource, string> = {
  manual: 'Ditambahkan manual',
  comparison_feedback: 'Dari perbandingan warna',
  scan_feedback: 'Dari hasil pindai',
};

export default function DnaScreen() {
  const router = useRouter();
  const { record } = useProfile();
  const dna = useDna();
  const close = () => (router.canGoBack() ? router.back() : router.replace('/settings'));

  if (!dna) return <Screen>{null}</Screen>;

  const confirmRemove = (p: ColorDifficultyPair) =>
    Alert.alert(`Hapus pasangan ${p.colorA.name} dan ${p.colorB.name}?`, 'Pasangan ini tidak lagi dipakai untuk catatan pribadi.', [
      { text: 'Batal', style: 'cancel' },
      { text: 'Hapus', style: 'destructive', onPress: () => void deletePair(p.id).catch(() => Alert.alert('Gagal menghapus', 'Coba lagi.')) },
    ]);

  const confirmClear = () =>
    Alert.alert(
      'Hapus semua pasangan?',
      'Semua pasangan warna yang kamu tandai akan dihapus. Profil penglihatan warna, riwayat pindai, dan koleksimu tidak ikut terhapus.',
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Hapus semua', style: 'destructive', onPress: () => void clearFeedback().catch(() => Alert.alert('Gagal menghapus', 'Coba lagi.')) },
      ],
    );

  return (
    <Screen footer={<Button label="Tambah pasangan warna" icon="add" onPress={() => router.push('/dna-pair')} />}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Kembali" onPress={close} style={styles.back}>
          <Ionicons name="arrow-back" size={24} color={colors.ink} />
        </Pressable>
        <Text style={type.heading} accessibilityRole="header">
          My Color DNA
        </Text>
      </View>

      <Text style={type.hero}>Kenali caramu melihat warna.</Text>
      <Text style={type.bodySecondary}>Berwarna menyesuaikan penjelasan berdasarkan warna yang menurutmu sulit dibedakan.</Text>

      <View style={styles.card}>
        <Text style={type.label}>Profil penglihatan warna</Text>
        <Text style={type.section}>{visionProfileSummary(record).label}</Text>
        <Button label="Ubah profil" variant="secondary" icon="eye-outline" onPress={() => router.push({ pathname: '/profile', params: { stage: 'select' } })} />
      </View>

      <View style={styles.card}>
        {insights(dna).map((line) => (
          <Text key={line} style={type.body}>
            {line}
          </Text>
        ))}
        <Text style={type.caption}>Berdasarkan yang kamu laporkan sendiri. Ini bukan hasil pemeriksaan atau diagnosis medis.</Text>
      </View>

      <Text style={type.section} accessibilityRole="header">
        Pasangan warna ({dna.pairs.length})
      </Text>
      {dna.pairs.length === 0 ? <Text style={type.bodySecondary}>Belum ada pasangan. Kamu juga bisa menandainya dari hasil perbandingan atau hasil pindai.</Text> : null}
      {dna.pairs.map((p) => {
        const hard = p.status === 'difficult';
        return (
          <View key={p.id} style={styles.pair}>
            <View style={styles.pairTop} accessible accessibilityLabel={`${p.colorA.name} dan ${p.colorB.name}. ${hard ? 'Sulit dibedakan' : 'Tidak terlalu sulit'}. ${SOURCE[p.source]}.`}>
              <View style={styles.swatches}>
                <View style={[styles.swatch, { backgroundColor: p.colorA.hex }]} />
                <View style={[styles.swatch, styles.swatchB, { backgroundColor: p.colorB.hex }]} />
              </View>
              <View style={styles.flex}>
                <Text style={type.heading}>
                  {p.colorA.name} dan {p.colorB.name}
                </Text>
                <View style={styles.statusRow}>
                  <Ionicons name={hard ? 'alert-circle-outline' : 'checkmark-circle-outline'} size={16} color={colors.ink} />
                  <Text style={[type.caption, { color: colors.ink }]}>{hard ? 'Sulit dibedakan' : 'Tidak terlalu sulit'}</Text>
                </View>
                <Text style={type.caption}>{SOURCE[p.source]}</Text>
              </View>
            </View>
            <View style={styles.actions}>
              <Button label="Ubah" variant="secondary" onPress={() => router.push({ pathname: '/dna-pair', params: { edit: p.id } })} style={styles.flex} accessibilityHint={`Ubah pasangan ${p.colorA.name} dan ${p.colorB.name}`} />
              <Button label="Hapus" variant="ghost" onPress={() => confirmRemove(p)} style={styles.flex} accessibilityHint={`Hapus pasangan ${p.colorA.name} dan ${p.colorB.name}`} />
            </View>
          </View>
        );
      })}

      <View style={styles.card}>
        <View style={styles.switchRow}>
          <View style={styles.flex}>
            <Text style={type.heading}>Catatan pribadi</Text>
            <Text style={type.caption}>
              {dna.preferences.includePersonalNotes ? 'Aktif. ' : 'Nonaktif. '}Catatan dari profilmu dan dari pasangan warna yang kamu tandai, di hasil pindai dan perbandingan.
            </Text>
          </View>
          <Switch
            value={dna.preferences.includePersonalNotes}
            onValueChange={(v) => void setPersonalNotes(v).catch(() => Alert.alert('Gagal menyimpan', 'Coba lagi.'))}
            accessibilityLabel="Catatan pribadi"
            trackColor={{ false: colors.border, true: colors.ink }}
            thumbColor="#FFFFFF"
          />
        </View>
      </View>

      {dna.pairs.length > 0 ? <Button label="Hapus semua pasangan" variant="ghost" icon="trash-outline" onPress={confirmClear} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  back: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', marginLeft: -spacing.sm },
  card: { gap: spacing.ms, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface },
  pair: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  pairTop: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  swatches: { width: 64, height: 44 },
  swatch: { position: 'absolute', left: 0, top: 0, width: 40, height: 40, borderRadius: radius.sm, borderWidth: 2, borderColor: colors.surface },
  swatchB: { left: 22, top: 4 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  actions: { flexDirection: 'row', gap: spacing.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flex: { flex: 1 },
});
