import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/Button';
import { PhotoWithRoi } from '@/components/PhotoWithRoi';
import { Screen } from '@/components/Screen';
import { TextPromptModal } from '@/components/TextPromptModal';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { createCollection, saveSubject, subjectFromObject, updateObject, useLibrary } from '@/services/library';
import { findByScan, MAX_NAME, MAX_NOTE, SUGGESTED_COLLECTIONS } from '@/services/libraryData';
import { getDefaultCollection, getSaveDraft, setDefaultCollection, setSaveDraft } from '@/services/session';

/** "Simpan ke koleksi" (from a draft) and "Edit benda" (?edit=<id>). The measured color is read-only. */
export default function SaveObjectScreen() {
  const router = useRouter();
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const library = useLibrary();
  const editing = edit ? library?.objects.find((o) => o.id === edit) : undefined;
  const draft = useMemo(() => getSaveDraft(), []);
  const subject = editing ? subjectFromObject(editing) : draft;

  const [name, setName] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [collectionId, setCollectionId] = useState<string | null | undefined>(undefined);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedTo, setSavedTo] = useState<string | null | undefined>(undefined);

  // Form values fall back to the object being edited, or to suggestions for a new save.
  const nameValue = name ?? editing?.name ?? draft?.objectName ?? '';
  const noteValue = note ?? editing?.note ?? '';
  const collections = library?.collections ?? [];
  const wanted = collectionId !== undefined ? collectionId : editing ? editing.collectionId : getDefaultCollection();
  const selected = collections.some((c) => c.id === wanted) ? wanted : null;

  const close = () => (router.canGoBack() ? router.back() : router.replace('/library'));

  if (!library) return <Screen>{null}</Screen>;

  if (!subject) {
    return (
      <Screen footer={<Button label="Kembali" variant="secondary" onPress={close} />}>
        <Text style={type.title}>Tidak ada benda untuk disimpan</Text>
        <Text style={type.bodySecondary}>Pindai atau pilih gambar terlebih dahulu.</Text>
      </Screen>
    );
  }

  if (savedTo !== undefined) {
    return (
      <Screen
        footer={
          <>
            <Button label="Lihat koleksi" icon="albums-outline" onPress={() => router.replace(`/collection/${savedTo ?? 'none'}`)} />
            <Button label="Selesai" variant="secondary" onPress={close} />
          </>
        }
      >
        <View style={styles.doneIcon}>
          <Ionicons name="checkmark" size={40} color={colors.ink} />
        </View>
        <Text style={type.display} accessibilityRole="header" accessibilityLiveRegion="polite">
          Benda tersimpan.
        </Text>
        <Text style={type.bodySecondary}>
          {nameValue.trim()} ({subject.measurement.name.toLowerCase()}) ada di {collections.find((c) => c.id === savedTo)?.name ?? 'Tanpa koleksi'}.
        </Text>
      </Screen>
    );
  }

  const already = editing ? undefined : findByScan(library, draft?.originalScanId);
  if (already) {
    return (
      <Screen
        footer={
          <>
            <Button label="Lihat benda" icon="albums-outline" onPress={() => router.replace(`/object/${already.id}`)} />
            <Button label="Selesai" variant="secondary" onPress={close} />
          </>
        }
      >
        <Text style={type.title} accessibilityRole="header">
          Benda ini sudah tersimpan.
        </Text>
        <Text style={type.bodySecondary}>
          Hasil pindai ini sudah ada di koleksi dengan nama “{already.name}”. Untuk mengubahnya, buka bendanya.
        </Text>
      </Screen>
    );
  }

  const valid = nameValue.trim().length > 0;

  const submit = async () => {
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      if (editing) {
        await updateObject(editing.id, { name: nameValue, collectionId: selected, note: noteValue });
        close();
      } else {
        await saveSubject(subject, { name: nameValue, collectionId: selected, note: noteValue });
        setSaveDraft(null);
        setDefaultCollection(null);
        setSavedTo(selected);
      }
    } catch {
      setError('Benda gagal disimpan. Pastikan ruang penyimpanan ponsel cukup, lalu coba lagi.');
    } finally {
      setSaving(false);
    }
  };

  const options: { id: string | null; label: string }[] = [
    ...collections.map((c) => ({ id: c.id, label: c.name })),
    { id: null, label: 'Tanpa koleksi' },
  ];

  return (
    <Screen
      footer={
        <>
          <Button label={editing ? 'Simpan perubahan' : 'Simpan benda'} icon="checkmark" loading={saving} disabled={!valid} onPress={submit} />
          <Button label="Batal" variant="ghost" onPress={close} />
        </>
      }
    >
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Kembali" onPress={close} style={styles.back}>
          <Ionicons name="arrow-back" size={24} color={colors.ink} />
        </Pressable>
        <Text style={type.heading} accessibilityRole="header">
          {editing ? 'Edit benda' : 'Simpan ke koleksi'}
        </Text>
      </View>

      <View style={styles.preview}>
        <PhotoWithRoi
          uri={subject.imageUri}
          roi={subject.roi}
          hex={subject.measurement.hex}
          label={`Foto benda, warna terukur ${subject.measurement.name}`}
          style={styles.photo}
        />
        <View style={styles.colorRow} accessible accessibilityLabel={`Warna terukur: ${subject.measurement.name}. Tidak berubah saat diedit.`}>
          <View style={[styles.swatch, { backgroundColor: subject.measurement.hex }]} />
          <View style={styles.flex}>
            <Text style={type.label}>Warna terukur</Text>
            <Text style={type.section}>{subject.measurement.name}</Text>
          </View>
        </View>
      </View>

      <View style={styles.field}>
        <Text style={[type.body, type.strong]} nativeID="nameLabel">
          Nama benda
        </Text>
        <TextInput
          value={nameValue}
          onChangeText={setName}
          maxLength={MAX_NAME}
          placeholder="Misalnya: kemeja kerja"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Nama benda"
          accessibilityLabelledBy="nameLabel"
          style={styles.input}
        />
        {!editing && draft?.objectName ? <Text style={type.caption}>Saran dari AI. Kamu bisa mengubahnya.</Text> : null}
      </View>

      <View style={styles.field}>
        <Text style={[type.body, type.strong]}>Koleksi</Text>
        <View style={styles.chips} accessibilityRole="radiogroup">
          {options.map((o) => {
            const checked = selected === o.id;
            return (
              <Pressable
                key={o.id ?? 'none'}
                accessibilityRole="radio"
                accessibilityState={{ checked }}
                accessibilityLabel={o.label}
                onPress={() => setCollectionId(o.id)}
                style={[styles.chip, checked && styles.chipChecked]}
              >
                {checked ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : null}
                <Text style={[type.caption, type.strong, { color: checked ? '#FFFFFF' : colors.ink }]}>{o.label}</Text>
              </Pressable>
            );
          })}
          <Pressable accessibilityRole="button" accessibilityLabel="Buat koleksi baru" onPress={() => setCreating(true)} style={[styles.chip, styles.chipNew]}>
            <Ionicons name="add" size={16} color={colors.ink} />
            <Text style={[type.caption, type.strong, { color: colors.ink }]}>Koleksi baru</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.field}>
        <Text style={[type.body, type.strong]}>Catatan (opsional)</Text>
        <TextInput
          value={noteValue}
          onChangeText={setNote}
          maxLength={MAX_NOTE}
          multiline
          placeholder="Misalnya: dibeli di pasar, cocok dengan celana abu-abu"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Catatan, opsional"
          style={[styles.input, styles.note]}
        />
      </View>

      {error ? (
        <View style={styles.errorBox} accessibilityLiveRegion="assertive">
          <Ionicons name="alert-circle-outline" size={22} color={colors.error} />
          <Text style={[type.body, styles.flex]}>{error}</Text>
        </View>
      ) : null}

      <TextPromptModal
        visible={creating}
        title="Koleksi baru"
        suggestions={SUGGESTED_COLLECTIONS.filter((s) => !collections.some((c) => c.name === s))}
        confirmLabel="Buat"
        onCancel={() => setCreating(false)}
        onSubmit={async (value) => {
          setCreating(false);
          try {
            setCollectionId(await createCollection(value));
          } catch {
            setError('Koleksi gagal dibuat. Coba lagi.');
          }
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  back: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', marginLeft: -spacing.sm },
  preview: { gap: spacing.md },
  photo: { height: 200 },
  colorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  swatch: { width: 56, height: 56, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(0,0,0,0.12)' },
  field: { gap: spacing.sm },
  input: {
    ...type.body,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.ms,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.textMuted,
    backgroundColor: colors.surface,
  },
  note: { minHeight: 96, textAlignVertical: 'top' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: MIN_TOUCH,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipChecked: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipNew: { borderStyle: 'dashed', borderColor: colors.textMuted, backgroundColor: 'transparent' },
  errorBox: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.warningSurface },
  doneIcon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  flex: { flex: 1 },
});
