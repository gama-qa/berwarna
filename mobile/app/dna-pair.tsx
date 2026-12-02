import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { ColorPickerModal } from '@/components/ColorPickerModal';
import { Screen } from '@/components/Screen';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { findPair } from '@/services/colorDna';
import { paletteColor, recordPair, useDna } from '@/services/dna';
import type { DifficultyColor, DifficultySource, DifficultyStatus } from '@/types';

/** Add a difficult pair (?a=<colorId> prefills from a scan) or edit one (?edit=<pairId>). Colors come from the palette only. */
export default function DnaPairScreen() {
  const router = useRouter();
  const { a: aParam, edit, source } = useLocalSearchParams<{ a?: string; edit?: string; source?: string }>();
  const dna = useDna();
  const editing = edit ? dna?.pairs.find((p) => p.id === edit) : undefined;
  const [a, setA] = useState<DifficultyColor | null | undefined>(undefined);
  const [b, setB] = useState<DifficultyColor | null | undefined>(undefined);
  const [status, setStatus] = useState<DifficultyStatus | undefined>(undefined);
  const [picking, setPicking] = useState<'a' | 'b' | null>(null);
  const [saving, setSaving] = useState(false);

  if (!dna) return <Screen>{null}</Screen>;
  const colorA = a !== undefined ? a : editing ? editing.colorA : aParam ? paletteColor(aParam) : null;
  const colorB = b !== undefined ? b : editing ? editing.colorB : null;
  const chosenStatus = status ?? editing?.status ?? 'difficult';
  const origin: DifficultySource = editing?.source ?? (source === 'scan_feedback' ? 'scan_feedback' : 'manual');
  const same = colorA && colorB && colorA.colorId === colorB.colorId;
  const ready = Boolean(colorA && colorB && !same);
  const existing = colorA && colorB && !same ? findPair(dna, colorA.colorId, colorB.colorId) : undefined;
  const close = () => (router.canGoBack() ? router.back() : router.replace('/dna'));

  const save = async () => {
    if (!colorA || !colorB || saving) return;
    setSaving(true);
    try {
      await recordPair(colorA, colorB, chosenStatus, origin, editing?.id);
      close();
    } catch {
      Alert.alert('Gagal menyimpan', 'Pasangan warna belum tersimpan. Coba lagi.');
      setSaving(false);
    }
  };

  const slot = (which: 'a' | 'b', label: string, color: DifficultyColor | null | undefined) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={color ? `${label}: ${color.name}. Ketuk untuk mengganti.` : `${label}: belum dipilih. Ketuk untuk memilih.`}
      onPress={() => setPicking(which)}
      style={({ pressed }) => [styles.slot, pressed && styles.pressed]}
    >
      <View style={[styles.swatch, { backgroundColor: color?.hex ?? colors.canvas }]}>
        {color ? null : <Ionicons name="add" size={22} color={colors.textSecondary} />}
      </View>
      <View style={styles.flex}>
        <Text style={type.label}>{label}</Text>
        <Text style={type.heading}>{color ? color.name : 'Pilih warna'}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
    </Pressable>
  );

  return (
    <Screen
      footer={
        <>
          <Button label={editing ? 'Simpan perubahan' : 'Simpan pasangan'} icon="checkmark" loading={saving} disabled={!ready} onPress={save} />
          <Button label="Batal" variant="ghost" onPress={close} />
        </>
      }
    >
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Kembali" onPress={close} style={styles.back}>
          <Ionicons name="arrow-back" size={24} color={colors.ink} />
        </Pressable>
        <Text style={type.heading} accessibilityRole="header">
          {editing ? 'Ubah pasangan warna' : 'Tambah pasangan warna'}
        </Text>
      </View>
      <Text style={type.bodySecondary}>Pilih dua warna yang menurutmu sulit dibedakan. Hanya pasangan yang kamu pilih sendiri yang disimpan.</Text>

      {slot('a', 'Warna pertama', colorA)}
      {slot('b', 'Warna kedua', colorB)}
      {same ? <Text style={[type.body, { color: colors.error }]}>Pilih dua warna yang berbeda.</Text> : null}
      {existing && !editing ? <Text style={type.caption}>Pasangan ini sudah tercatat. Menyimpan akan memperbarui catatannya.</Text> : null}

      {editing ? (
        <View style={styles.statusGroup} accessibilityRole="radiogroup">
          {(
            [
              ['difficult', 'Sulit dibedakan'],
              ['not_difficult', 'Tidak terlalu sulit'],
            ] as const
          ).map(([value, label]) => {
            const checked = chosenStatus === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityState={{ checked }}
                onPress={() => setStatus(value)}
                style={[styles.chip, checked && styles.chipChecked]}
              >
                {checked ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : null}
                <Text style={[type.caption, type.strong, { color: checked ? '#FFFFFF' : colors.ink }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <ColorPickerModal
        visible={picking !== null}
        title={picking === 'a' ? 'Pilih warna pertama' : 'Pilih warna kedua'}
        selectedId={(picking === 'a' ? colorA : colorB)?.colorId}
        onClose={() => setPicking(null)}
        onSelect={(c) => {
          if (picking === 'a') setA(c);
          else setB(c);
          setPicking(null);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  back: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', marginLeft: -spacing.sm },
  slot: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 72, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  pressed: { opacity: 0.8 },
  swatch: { width: 48, height: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(0,0,0,0.2)' },
  flex: { flex: 1 },
  statusGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: MIN_TOUCH, paddingHorizontal: spacing.md, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface },
  chipChecked: { backgroundColor: colors.ink, borderColor: colors.ink },
});
