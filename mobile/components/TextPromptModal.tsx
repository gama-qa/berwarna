import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/Button';
import { MAX_NAME } from '@/services/libraryData';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';

/** Name input dialog (Android has no Alert.prompt). Used to create and rename collections. */
export function TextPromptModal({
  visible,
  title,
  initialValue = '',
  suggestions = [],
  confirmLabel,
  label = 'Nama koleksi',
  keyboardType,
  onSubmit,
  onCancel,
}: {
  visible: boolean;
  title: string;
  initialValue?: string;
  suggestions?: string[];
  confirmLabel: string;
  label?: string;
  keyboardType?: 'default' | 'url';
  onSubmit: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  useEffect(() => {
    if (visible) setValue(initialValue);
  }, [visible, initialValue]);
  const valid = value.trim().length > 0;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <Text style={type.section} accessibilityRole="header">
            {title}
          </Text>
          <TextInput
            value={value}
            onChangeText={setValue}
            autoFocus
            maxLength={MAX_NAME}
            placeholder={label}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={label}
            keyboardType={keyboardType}
            autoCapitalize={keyboardType === 'url' ? 'none' : 'sentences'}
            autoCorrect={keyboardType !== 'url'}
            style={styles.input}
            returnKeyType="done"
            onSubmitEditing={() => valid && onSubmit(value)}
          />
          {suggestions.length > 0 ? (
            <View style={styles.chips}>
              {suggestions.map((s) => (
                <Pressable
                  key={s}
                  accessibilityRole="button"
                  accessibilityLabel={`Pakai nama ${s}`}
                  onPress={() => setValue(s)}
                  style={[styles.chip, value === s && styles.chipActive]}
                >
                  <Text style={[type.caption, type.strong, { color: value === s ? '#FFFFFF' : colors.ink }]}>{s}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <View style={styles.row}>
            <Button label="Batal" variant="ghost" onPress={onCancel} style={styles.flex} />
            <Button label={confirmLabel} disabled={!valid} onPress={() => onSubmit(value)} style={styles.flex} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
  sheet: {
    gap: spacing.md,
    padding: spacing.lg,
    paddingBottom: spacing.xl,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: colors.canvas,
  },
  input: {
    ...type.body,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.surface,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { minHeight: MIN_TOUCH - 8, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: colors.surface },
  chipActive: { backgroundColor: colors.ink },
  row: { flexDirection: 'row', gap: spacing.sm },
  flex: { flex: 1 },
});
