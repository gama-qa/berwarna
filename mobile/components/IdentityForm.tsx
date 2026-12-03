import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { BackHandler, Keyboard, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { Avatar, AVATARS } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { ProfileHeader } from '@/components/ProfileHeader';
import { ProgressIndicator } from '@/components/ProgressIndicator';
import { Screen } from '@/components/Screen';
import { Wordmark } from '@/components/Wordmark';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import {
  AVATAR_IDS,
  DEFAULT_AVATAR_ID,
  validateDisplayName,
  type AvatarId,
  type PersonalIdentity,
} from '@/services/personalIdentity';

interface IdentityFormProps {
  identity: PersonalIdentity;
  onSave: (name: string, avatarId: AvatarId) => Promise<void>;
  onBack: () => void;
  setupStep?: { current: number; total: number };
}

export function IdentityForm({ identity, onSave, onBack, setupStep }: IdentityFormProps) {
  const [name, setName] = useState(identity.displayName);
  const [avatarId, setAvatarId] = useState(identity.avatarId);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const savingRef = useRef(false);
  const { fontScale } = useWindowDimensions();
  const [gridWidth, setGridWidth] = useState(0);
  const minCardWidth = Math.ceil(62 * Math.max(1, fontScale));
  const columns = gridWidth >= 4 * minCardWidth + 3 * spacing.sm ? 4 : 2;
  const cardWidth = gridWidth ? Math.floor((gridWidth - (columns - 1) * spacing.sm) / columns) : undefined;
  const validation = validateDisplayName(name);
  const error = validation ?? (saveFailed ? 'Profil belum tersimpan. Coba lagi.' : null);

  useFocusEffect(useCallback(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (savingRef.current) return true;
      if (!setupStep) return false;
      onBack();
      return true;
    });
    return () => back.remove();
  }, [onBack, setupStep]));

  const submit = async (skip = false) => {
    if (savingRef.current || (!skip && validation)) return;
    savingRef.current = true;
    setSaving(true);
    setSaveFailed(false);
    Keyboard.dismiss();
    try {
      await onSave(skip ? '' : name, skip ? DEFAULT_AVATAR_ID : avatarId);
    } catch {
      setSaveFailed(true);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Screen
      footer={
        <>
          {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
          <Button
            label={setupStep ? 'Lanjutkan' : 'Simpan'}
            icon={setupStep ? 'arrow-forward' : 'checkmark'}
            onPress={() => void submit()}
            loading={saving}
            disabled={!!validation}
          />
          <Button
            label={setupStep ? 'Atur nanti' : 'Batal'}
            variant="ghost"
            onPress={setupStep ? () => void submit(true) : onBack}
            disabled={saving}
          />
        </>
      }
    >
      {!setupStep ? <Stack.Screen options={{ gestureEnabled: !saving }} /> : null}
      <ProfileHeader onBack={onBack} disabled={saving}>
        {setupStep ? <Wordmark /> : <Text style={type.heading} accessibilityRole="header">Edit profil</Text>}
      </ProfileHeader>

      <View style={styles.group}>
        {setupStep ? <ProgressIndicator {...setupStep} /> : null}
        <Text style={type.title} accessibilityRole="header">{setupStep ? 'Kenalan dulu, yuk!' : 'Nama dan avatar'}</Text>
        {setupStep ? (
          <Text style={type.bodySecondary}>Pilih avatar dan nama panggilanmu agar pengalaman bersama Berwarna terasa lebih personal.</Text>
        ) : null}
      </View>

      <View style={styles.group}>
        <View style={styles.preview}>
          <Avatar id={avatarId} size={72} decorative />
          <View style={styles.flex} accessibilityLiveRegion="polite">
            <Text style={type.label}>Avatar terpilih</Text>
            <Text style={type.heading}>{AVATARS[avatarId].name}</Text>
          </View>
        </View>
        <Text style={type.label}>Nama panggilan</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          accessibilityLabel="Nama panggilan"
          accessibilityHint="Opsional, maksimal 30 karakter"
          placeholder="Kamu biasa dipanggil apa?"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="words"
          autoCorrect={false}
          maxLength={120}
          editable={!saving}
          returnKeyType="done"
          style={[styles.input, validation ? styles.invalid : null]}
        />
      </View>

      <View style={styles.group}>
        <Text style={type.heading} accessibilityRole="header">Pilih karaktermu</Text>
        <View accessibilityRole="radiogroup" style={styles.grid} onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}>
          {AVATAR_IDS.map((id) => {
            const selected = id === avatarId;
            const avatar = AVATARS[id];
            return (
              <Pressable
                key={id}
                accessibilityRole="radio"
                accessibilityLabel={avatar.label}
                accessibilityState={{ checked: selected, selected, disabled: saving }}
                disabled={saving}
                onPress={() => setAvatarId(id)}
                style={({ pressed }) => [styles.option, { width: cardWidth }, selected && styles.selected, pressed && styles.pressed]}
              >
                <Avatar id={id} size={48} decorative />
                <Text style={[type.caption, styles.avatarName]}>{avatar.name}</Text>
                {selected ? (
                  <View style={styles.check} importantForAccessibility="no-hide-descendants">
                    <Ionicons name="checkmark" size={13} color={colors.primaryText} />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  preview: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.sm },
  flex: { flex: 1 },
  input: {
    ...type.body,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.surface,
  },
  invalid: { borderColor: colors.error },
  error: { ...type.caption, color: colors.error },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  option: {
    minHeight: MIN_TOUCH,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    gap: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  selected: { borderColor: colors.ink },
  pressed: { opacity: 0.75 },
  avatarName: { textAlign: 'center', color: colors.ink },
  check: {
    position: 'absolute',
    top: spacing.xs,
    right: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    width: 18,
    height: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
});
