import { useState } from 'react';
import { Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { colors, spacing, type } from '@/constants/theme';
import { EVAL_CASES, evalReady, runEvalCase, type EvalResult } from '@/services/liveAiEval';

/** Test-only screen (deep link berwarna:///ai-eval, no navigation entry): runs the Phase 3F evaluation set on the phone. */
export default function AiEvalScreen() {
  const [results, setResults] = useState<EvalResult[]>([]);
  const [running, setRunning] = useState(false);
  const ready = evalReady();

  const run = async () => {
    setRunning(true);
    setResults([]);
    for (const c of EVAL_CASES) {
      const r = await runEvalCase(c);
      setResults((prev) => [...prev, r]);
    }
    console.log('[AiEval] DONE');
    setRunning(false);
  };

  return (
    <Screen footer={<Button label={running ? 'Berjalan…' : 'Jalankan evaluasi'} loading={running} disabled={!ready || running} onPress={() => void run()} />}>
      <Text style={type.title} accessibilityRole="header">
        Evaluasi AI Live (uji)
      </Text>
      <Text style={type.bodySecondary}>
        {ready ? `${EVAL_CASES.length} skenario, berjalan berurutan di ponsel.` : 'Model AI belum siap.'} {results.length}/{EVAL_CASES.length} selesai.
      </Text>
      {results.map((r) => (
        <View key={r.id} style={{ gap: 2, paddingVertical: spacing.xs }}>
          <Text style={[type.body, type.strong, { color: r.ok ? colors.ink : colors.error }]}>
            {r.id} · {r.ok ? 'OK' : 'Perlu dicek'} · {r.source} · {r.latencyMs ?? '-'} ms
          </Text>
          <Text style={type.caption}>{r.title}</Text>
        </View>
      ))}
    </Screen>
  );
}
