import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/Button';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import type { AiError } from '@/services/liveAi';
import { suggestedQuestions } from '@/services/liveAiCore';
import type { AiState } from '@/services/useLiveAi';

const ERROR_TEXT: Record<AiError, string> = {
  not_ready: 'AI belum tersedia: laptop tidak terjangkau dan AI di ponsel belum dipasang. Hubungkan ponsel ke jaringan laptop, atau pasang AI di ponsel.',
  timeout: 'Analisis AI melebihi batas waktu. Warna terukur tetap tersedia; coba lagi.',
  unavailable: 'AI sedang tidak tersedia. Warna terukur tetap tersedia; coba lagi nanti.',
  no_regions: 'Warna belum terbaca dengan jelas. Coba arahkan kamera ke area yang lebih terang, lalu ulangi.',
  invalid: 'Jawaban AI tidak dapat dipakai, jadi yang tampil hanya ringkasan otomatis dari hasil pengukuran.',
};

const QUALITY_TEXT = { good: '', uncertain: ' · kurang pasti', poor: ' · belum terbaca jelas' } as const;

/**
 * "Berwarna AI": the answer to ONE snapshot, kept apart from the live view. Measured colors and the personal guidance
 * records come from the Color Engine and the guidance engine (never from the model); the model's text is shown as an
 * estimate. When the camera has moved the whole panel says it is the previous result.
 */
export function AiInsightSheet({
  state,
  stale,
  onClose,
  onRetry,
  onCancel,
  onAsk,
  onOpenSetup,
}: {
  state: AiState;
  stale: boolean;
  onClose: () => void;
  onRetry: () => void;
  onCancel: () => void;
  onAsk: (question: string) => void;
  onOpenSetup: () => void;
}) {
  const [question, setQuestion] = useState('');
  const { context, insight } = state;
  const processing = state.phase === 'processing';
  const suggestions = insight?.suggestedFollowUps.length ? insight.suggestedFollowUps : context ? suggestedQuestions(context) : [];
  const nameOf = (id: string) => context?.regions.find((r) => r.regionId === id)?.colorName ?? id;
  const send = (q: string) => {
    const text = q.trim();
    if (!text || state.asking) return;
    onAsk(text);
    setQuestion('');
  };

  return (
    <Modal visible={state.open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={onClose} accessibilityLabel="Tutup analisis AI" accessibilityRole="button" />
        <View style={styles.sheet} accessibilityViewIsModal>
          <View style={styles.header}>
            <Text style={type.section} accessibilityRole="header">
              Berwarna AI
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Tutup" onPress={onClose} style={styles.close}>
              <Ionicons name="close" size={24} color={colors.ink} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Text style={type.caption}>
              Dianalisis dari satu foto sekilas yang diambil saat kamu menekan tombol. Foto dikirim ke laptopmu di jaringan yang sama (tidak ke internet), atau diproses di ponsel jika AI di ponsel dipakai. Foto tidak disimpan.
            </Text>

            {processing ? (
              <View style={styles.status} accessibilityLiveRegion="polite">
                <ActivityIndicator color={colors.ink} />
                <Text style={[type.body, styles.flex]}>
                  Berwarna AI sedang menganalisis. Ini bisa memakan waktu puluhan detik. Kamera tetap berjalan dan warna terukur tidak menunggu AI.
                </Text>
              </View>
            ) : null}

            {state.error ? (
              <View style={styles.warn} accessibilityLiveRegion="polite">
                <Ionicons name="alert-circle-outline" size={22} color={colors.error} />
                <Text style={[type.body, styles.flex]}>{ERROR_TEXT[state.error]}</Text>
              </View>
            ) : null}

            {stale && insight ? (
              <View style={styles.stale}>
                <Ionicons name="time-outline" size={20} color={colors.ink} />
                <Text style={[type.body, type.strong, styles.flex]}>Hasil analisis sebelumnya. Kamera sudah bergerak dari adegan ini.</Text>
              </View>
            ) : null}

            {state.thumbUri ? (
              <View style={styles.thumbWrap}>
                <Image source={{ uri: state.thumbUri }} style={styles.thumb} resizeMode="cover" accessibilityLabel="Foto sekilas yang dianalisis" />
                <Text style={type.caption}>Foto sekilas saat analisis</Text>
              </View>
            ) : state.textOnly && context ? (
              <Text style={type.caption}>Foto sekilas tidak tersedia, jadi hanya hasil pengukuran yang dijelaskan.</Text>
            ) : null}

            {context ? (
              <View style={styles.section}>
                <Text style={type.label}>Warna terukur</Text>
                {context.regions.map((r) => (
                  <View key={r.regionId} style={styles.colorRow} accessible accessibilityLabel={`${r.colorName}, ${r.hex}, perkiraan${QUALITY_TEXT[r.quality]}`}>
                    <View style={[styles.swatch, { backgroundColor: r.hex }]} />
                    <Text style={[type.body, type.strong, styles.flex]}>
                      {r.colorName}
                      <Text style={type.caption}>{`  ${r.hex}${QUALITY_TEXT[r.quality]}`}</Text>
                    </Text>
                  </View>
                ))}
                {context.warnings.map((w) => (
                  <Text key={w} style={type.caption}>
                    {w}
                  </Text>
                ))}
              </View>
            ) : null}

            {insight ? (
              <>
                <View style={styles.section}>
                  <View style={styles.badge}>
                    <Ionicons name={insight.source === 'qwen' ? 'sparkles-outline' : 'document-text-outline'} size={16} color={colors.ink} />
                    <Text style={[type.caption, type.strong, { color: colors.ink }]}>
                      {insight.source === 'qwen' ? 'Penjelasan AI (perkiraan)' : 'Ringkasan otomatis, bukan hasil AI'}
                    </Text>
                  </View>
                  <Text style={type.body}>{insight.summary}</Text>
                  {insight.visualContext ? <Text style={type.bodySecondary}>{insight.visualContext}</Text> : null}
                </View>

                {insight.regionExplanations.length ? (
                  <View style={styles.section}>
                    {insight.regionExplanations.map((e) => (
                      <View key={e.regionId} style={styles.explain}>
                        <Text style={[type.body, type.strong]}>
                          {nameOf(e.regionId)}
                          {e.estimatedObjectName ? <Text style={type.caption}>{`  · mungkin ${e.estimatedObjectName} (perkiraan)`}</Text> : null}
                        </Text>
                        <Text style={type.bodySecondary}>{e.explanation}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                {context?.guidance.length || insight.personalGuidance ? (
                  <View style={[styles.section, styles.guidance]}>
                    <Text style={type.label}>Panduan berdasarkan profilmu</Text>
                    {context?.guidance.map((g) => (
                      <View key={g.id} style={styles.guidanceRow}>
                        <Ionicons name={g.level === 'reported_difficulty' ? 'warning' : g.level === 'potential_difficulty' ? 'information-circle-outline' : 'help-circle-outline'} size={20} color={colors.ink} />
                        <Text style={[type.body, styles.flex]}>{g.message}</Text>
                      </View>
                    ))}
                    {insight.personalGuidance && insight.source === 'qwen' ? <Text style={type.bodySecondary}>{insight.personalGuidance}</Text> : null}
                  </View>
                ) : null}

                {insight.warnings.map((w) => (
                  <Text key={w} style={type.caption}>
                    {w}
                  </Text>
                ))}

                <View style={styles.section}>
                  <Text style={type.label}>Tanya Berwarna</Text>
                  <Text style={type.caption}>Pertanyaan dijawab dari adegan yang baru dianalisis ini.</Text>
                  {state.exchanges.map((e, i) => (
                    <View key={i} style={styles.explain}>
                      <Text style={[type.body, type.strong]}>{e.question}</Text>
                      <Text style={type.bodySecondary}>{e.answer}</Text>
                    </View>
                  ))}
                  {state.asking ? (
                    <View style={styles.status} accessibilityLiveRegion="polite">
                      <ActivityIndicator color={colors.ink} />
                      <Text style={[type.body, styles.flex]}>Berwarna AI sedang menjawab…</Text>
                    </View>
                  ) : null}
                  {state.askNote ? <Text style={type.caption}>{state.askNote}</Text> : null}
                  {state.needsNewAnalysis ? (
                    <View style={styles.stale}>
                      <Ionicons name="refresh-outline" size={20} color={colors.ink} />
                      <Text style={[type.body, styles.flex]}>Pertanyaan ini butuh analisis baru. Tekan “Analisis ulang”.</Text>
                    </View>
                  ) : null}
                  <View style={styles.chips}>
                    {suggestions.map((q) => (
                      <Pressable key={q} accessibilityRole="button" accessibilityLabel={`Tanyakan: ${q}`} disabled={state.asking} onPress={() => send(q)} style={styles.chip}>
                        <Text style={[type.caption, type.strong, { color: colors.ink }]}>{q}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <View style={styles.inputRow}>
                    <TextInput
                      value={question}
                      onChangeText={setQuestion}
                      placeholder="Tulis pertanyaanmu"
                      placeholderTextColor={colors.textSecondary}
                      maxLength={140}
                      style={styles.input}
                      accessibilityLabel="Pertanyaan untuk Berwarna"
                      returnKeyType="send"
                      onSubmitEditing={() => send(question)}
                      editable={!state.asking}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Kirim pertanyaan"
                      accessibilityState={{ disabled: state.asking || !question.trim() }}
                      disabled={state.asking || !question.trim()}
                      onPress={() => send(question)}
                      style={[styles.send, (state.asking || !question.trim()) && { opacity: 0.4 }]}
                    >
                      <Ionicons name="send" size={20} color={colors.ink} />
                    </Pressable>
                  </View>
                </View>
              </>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            {processing ? (
              <Button label="Batalkan" variant="secondary" icon="close-circle-outline" onPress={onCancel} />
            ) : state.error === 'not_ready' ? (
              <Button label="Pasang AI di ponsel" icon="download-outline" onPress={onOpenSetup} />
            ) : (
              <Button label={insight || state.error ? 'Analisis ulang' : 'Analisis dengan AI'} icon="sparkles-outline" onPress={onRetry} />
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
  dismiss: { flex: 1 },
  sheet: { maxHeight: '88%', backgroundColor: colors.canvas, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingTop: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg },
  close: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  body: { padding: spacing.lg, gap: spacing.md },
  footer: { padding: spacing.lg, paddingTop: spacing.sm },
  section: { gap: spacing.sm },
  status: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surface },
  warn: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.warningSurface },
  stale: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.warningSurface },
  thumbWrap: { gap: spacing.xs },
  thumb: { width: '100%', height: 150, borderRadius: radius.md, backgroundColor: colors.surface },
  colorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  swatch: { width: 32, height: 32, borderRadius: radius.sm, borderWidth: 2, borderColor: colors.ink },
  badge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.xs, paddingHorizontal: spacing.ms, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.surface },
  explain: { gap: 2 },
  guidance: { padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.warningSurface },
  guidanceRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: { minHeight: MIN_TOUCH, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.border, backgroundColor: colors.surface },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: { flex: 1, minHeight: MIN_TOUCH, paddingHorizontal: spacing.md, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.border, backgroundColor: colors.surface, ...type.body, color: colors.ink },
  send: { width: MIN_TOUCH, height: MIN_TOUCH, borderRadius: MIN_TOUCH / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  flex: { flex: 1 },
});
