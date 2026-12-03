import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { ProfileHeader } from '@/components/ProfileHeader';
import { useProfile } from '@/components/ProfileProvider';
import { Screen } from '@/components/Screen';
import { PERSONAL_VARIATION_NOTE, PROFILE_ORDER, PROFILES, SCREENING_DISCLAIMER, visionProfileSummary } from '@/constants/profiles';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import type { ProfileType } from '@/types';

export default function ProfileScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ stage?: string; from?: string }>();
  const { profile, record, updateProfile } = useProfile();
  const [stage, setStage] = useState<'select' | 'result'>(params.stage === 'result' ? 'result' : 'select');
  const [selection, setSelected] = useState<ProfileType | null>(null);
  const [saving, setSaving] = useState(false);
  const selected = selection ?? profile;

  const save = async () => {
    setSaving(true);
    try {
      await updateProfile(selected);
      setStage('result');
    } catch {
      Alert.alert('Profil belum tersimpan', 'Coba lagi.');
    } finally {
      setSaving(false);
    }
  };

  const fromSettings = params.from === 'settings';
  const next = () => fromSettings ? router.dismissTo('/settings') : router.dismissTo('/home');

  if (stage === 'result') {
    const info = visionProfileSummary(record);
    return (
      <Screen
        footer={
          <>
            <Button label={fromSettings ? 'Kembali ke Profil' : 'Lanjut'} icon="arrow-forward" onPress={next} />
            <Button label="Ubah profil" variant="secondary" onPress={() => setStage('select')} />
          </>
        }
      >
        <Text style={type.label}>Profil penglihatan warnamu</Text>
        <Text style={styles.profileName} accessibilityRole="header">
          {info.label}
        </Text>
        <Text style={type.body}>{info.description}</Text>
        <View style={styles.note}>
          <Text style={type.bodySecondary}>{PERSONAL_VARIATION_NOTE}</Text>
          <Text style={type.bodySecondary}>{info.origin}</Text>
          <Text style={type.caption}>{SCREENING_DISCLAIMER}</Text>
          {profile !== 'unknown' ? (
            <Text style={type.bodySecondary}>Berwarna memakai profil ini untuk menyesuaikan penjelasan warna.</Text>
          ) : null}
        </View>
      </Screen>
    );
  }

  return (
    <Screen footer={<Button label="Simpan profil" loading={saving} onPress={save} />}>
      {fromSettings ? (
        <ProfileHeader onBack={next} disabled={saving}>
          <Text style={type.heading}>Profil penglihatan warna</Text>
        </ProfileHeader>
      ) : null}
      <Text style={type.label}>Pilih profil</Text>
      <Text style={type.title} accessibilityRole="header">
        Profil penglihatan warna mana yang sesuai denganmu?
      </Text>
      <Text style={type.bodySecondary}>
        Pilih profil yang sudah kamu ketahui, misalnya dari hasil pemeriksaan sebelumnya. Jika ragu, pilih “Belum tahu”.
      </Text>
      <View accessibilityRole="radiogroup" style={styles.options}>
        {PROFILE_ORDER.map((type_) => {
          const info = PROFILES[type_];
          const checked = selected === type_;
          return (
            <Pressable
              key={type_}
              accessibilityRole="radio"
              accessibilityState={{ checked }}
              accessibilityLabel={`${info.label}. ${info.description}`}
              onPress={() => setSelected(type_)}
              style={({ pressed }) => [styles.option, checked && styles.optionChecked, pressed && { opacity: 0.85 }]}
            >
              <Ionicons
                name={checked ? 'radio-button-on' : 'radio-button-off'}
                size={24}
                color={colors.ink}
              />
              <View style={styles.optionText}>
                <Text style={type.heading}>{info.label}</Text>
                <Text style={type.caption}>{info.description}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  profileName: { ...type.display },
  note: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  options: { gap: spacing.sm },
  option: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
    minHeight: MIN_TOUCH,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: colors.surface,
  },
  // Selected = thick ink outline + filled radio icon + accessibilityState, never color alone.
  optionChecked: { borderColor: colors.ink },
  optionText: { flex: 1, gap: 2 },
});
