import Ionicons from '@expo/vector-icons/Ionicons';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import type { ComponentProps } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { Disclaimer } from '@/components/Disclaimer';
import { useProfile } from '@/components/ProfileProvider';
import { Screen } from '@/components/Screen';
import { SCREENING_DISCLAIMER, visionProfileSummary } from '@/constants/profiles';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { useLaptopStatus } from '@/services/aiSource';
import { laptopStatusLabel } from '@/services/aiSourceCore';
import { setPersonalNotes, useDna } from '@/services/dna';

export default function SettingsScreen() {
  const router = useRouter();
  const { identity, record } = useProfile();
  const dna = useDna();
  const vision = visionProfileSummary(record);
  const { status, checking } = useLaptopStatus();
  const difficult = dna?.pairs.filter((pair) => pair.status === 'difficult').length;
  const version = Constants.expoConfig?.version;

  return (
    <Screen edges={['top', 'left', 'right']}>
      <Text style={type.title} accessibilityRole="header">Profil</Text>

      <View style={styles.card}>
        <View style={styles.identity}>
          <Avatar id={identity.avatarId} size={64} />
          <View style={styles.flex}>
            <Text style={type.section} accessibilityRole="header">{identity.displayName || 'Teman Berwarna'}</Text>
            <Text style={type.caption}>
              {identity.profileSetupCompleted ? 'Senang bertemu denganmu.' : 'Tambahkan nama panggilan dan pilih avatarmu.'}
            </Text>
          </View>
        </View>
        <Button label="Edit profil" variant="secondary" icon="create-outline" onPress={() => router.push('/edit-profile')} />
      </View>

      <View style={styles.card}>
        <Text style={type.label}>Profil penglihatan warna</Text>
        <Text style={type.section} accessibilityRole="header">{vision.label}</Text>
        <Text style={[type.caption, type.strong]}>{vision.origin}</Text>
        <Text style={type.bodySecondary}>{vision.description}</Text>
        <Disclaimer text={SCREENING_DISCLAIMER} />
        <Button
          label="Ubah profil penglihatan"
          variant="secondary"
          icon="eye-outline"
          onPress={() => router.push({ pathname: '/profile', params: { stage: 'select', from: 'settings' } })}
        />
        <Button
          label={record.outcome ? 'Ulangi simulasi' : 'Coba simulasi'}
          variant="ghost"
          icon="refresh"
          onPress={() => router.push({ pathname: '/screening', params: { from: 'settings' } })}
        />
      </View>

      <ProfileLink
        title="My Color DNA"
        description={difficult === undefined || difficult === 0
          ? 'Catat warna yang sulit kamu bedakan.'
          : `${difficult} pasangan warna sulit dibedakan`}
        icon="color-palette-outline"
        accent={colors.lavender}
        onPress={() => router.push('/dna')}
      />

      {dna ? (
        <View style={styles.card}>
          <Text style={type.section} accessibilityRole="header">Preferensi bantuan</Text>
          <View style={styles.switchRow}>
            <View style={styles.flex}>
              <Text style={type.heading}>Panduan warna personal</Text>
              <Text style={type.caption}>
                {dna.preferences.includePersonalNotes ? 'Aktif. ' : 'Nonaktif. '}
                Gunakan profil dan catatan warna untuk sorotan saat memindai serta penjelasan AI.
              </Text>
            </View>
            <Switch
              style={styles.switchTarget}
              value={dna.preferences.includePersonalNotes}
              onValueChange={(enabled) => void setPersonalNotes(enabled).catch(() => Alert.alert('Preferensi belum tersimpan', 'Coba lagi.'))}
              accessibilityLabel="Panduan warna personal"
              accessibilityHint="Mengatur sorotan warna dan personalisasi AI"
              trackColor={{ false: colors.border, true: colors.ink }}
              thumbColor={colors.surface}
            />
          </View>
        </View>
      ) : null}

      <ProfileLink
        title="Koneksi AI"
        description={checking ? 'Memeriksa koneksi…' : laptopStatusLabel(status)}
        icon="wifi-outline"
        accent={colors.sky}
        onPress={() => router.push('/ai-connection')}
      />

      <View style={styles.about}>
        <Text style={type.section} accessibilityRole="header">Privasi dan data</Text>
        <Text style={type.caption}>
          Nama panggilan dan avatar tersimpan di ponsel. Saat memakai AI di laptop, Berwarna dapat mengirim foto pindai
          dan konteks warna. Kamu bisa mematikan personalisasi melalui Panduan warna personal.
        </Text>
        <Button label="Kelola catatan warna" variant="ghost" icon="color-palette-outline" onPress={() => router.push('/dna')} />
        <Button
          label="Kelola riwayat pindai"
          variant="ghost"
          icon="time-outline"
          onPress={() => router.navigate({ pathname: '/library', params: { view: 'history' } })}
        />
      </View>

      <View style={styles.about}>
        <Text style={type.heading} accessibilityRole="header">Tentang Berwarna</Text>
        <Text style={type.caption}>
          Berwarna membantu orang dengan defisiensi penglihatan warna mengenali warna benda sehari-hari.
          Nama warna adalah perkiraan terdekat.
        </Text>
        {version ? <Text style={type.caption}>Versi {version}</Text> : null}
      </View>
    </Screen>
  );
}

function ProfileLink({ title, description, icon, accent, onPress }: {
  title: string;
  description: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  accent: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${description}`}
      onPress={onPress}
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}
    >
      <View style={[styles.linkIcon, { backgroundColor: accent }]}><Ionicons name={icon} size={22} color={colors.ink} /></View>
      <View style={styles.flex}>
        <Text style={type.heading}>{title}</Text>
        <Text style={type.caption}>{description}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.ms, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface },
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  about: { gap: spacing.sm, paddingHorizontal: spacing.xs },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  switchTarget: { minWidth: MIN_TOUCH, minHeight: MIN_TOUCH },
  flex: { flex: 1 },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.ms,
    padding: spacing.md,
    minHeight: MIN_TOUCH,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  linkIcon: { width: spacing.xxl, height: spacing.xxl, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.75 },
});
