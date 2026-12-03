import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Disclaimer } from '@/components/Disclaimer';
import { ProgressIndicator } from '@/components/ProgressIndicator';
import { ProfileHeader } from '@/components/ProfileHeader';
import { useProfile } from '@/components/ProfileProvider';
import { Screen } from '@/components/Screen';
import { SCREENING_DISCLAIMER } from '@/constants/profiles';
import demo from '@/constants/screeningDemo.json';
import { colors, radius, spacing, type } from '@/constants/theme';
import { evaluateScreening } from '@/services/personalMemory';

type Stage = 'intro' | 'demo' | 'summary';
type Answer = 'different' | 'similar';

export default function ScreeningScreen() {
  const router = useRouter();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const { updateProfile, hasProfile, profile } = useProfile();
  const [stage, setStage] = useState<Stage>('intro');
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);

  const pairs = demo.pairs;
  const pair = pairs[index];

  const finish = async (action: 'skip' | 'inconclusive' | 'no_indication') => {
    setSaving(true);
    try {
      if (action === 'no_indication') await updateProfile('normal', { source: 'screening', outcome: action });
      else if (action === 'inconclusive' && profile === 'unknown') {
        await updateProfile('unknown', { source: 'screening', outcome: action });
      } else if (!hasProfile) await updateProfile('unknown');
      router.replace({ pathname: '/profile', params: { stage: 'result', from } });
    } catch {
      Alert.alert('Profil belum tersimpan', 'Coba lagi.');
    } finally {
      setSaving(false);
    }
  };

  const restart = () => {
    setAnswers([]);
    setIndex(0);
    setRevealed(false);
    setStage('demo');
  };

  const answer = (value: Answer) => {
    setAnswers((prev) => [...prev, value]);
    setRevealed(true);
  };

  const next = () => {
    setRevealed(false);
    if (index + 1 < pairs.length) setIndex(index + 1);
    else setStage('summary');
  };

  if (stage === 'intro') {
    return (
      <Screen
        footer={
          <>
            <Button label="Coba simulasi" icon="play-outline" disabled={saving} onPress={() => setStage('demo')} />
            <Button
              label="Pilih profil secara manual"
              variant="secondary"
              onPress={() => {
                const target = { pathname: '/profile', params: { stage: 'select', from } } as const;
                if (from === 'settings') router.replace(target);
                else router.push(target);
              }}
              disabled={saving}
            />
            <Button label="Lewati untuk sekarang" variant="ghost" disabled={saving} onPress={() => void finish('skip')} />
          </>
        }
      >
        {from === 'settings' ? (
          <ProfileHeader onBack={() => router.dismissTo('/settings')}>
            <Text style={type.heading}>Profil penglihatan warna</Text>
          </ProfileHeader>
        ) : <Text style={type.label}>Profil penglihatan warna</Text>}
        <Text style={type.title} accessibilityRole="header">
          Sesuaikan Berwarna dengan penglihatanmu
        </Text>
        <Text style={type.bodySecondary}>
          Kamu bisa mencoba simulasi singkat, memilih profil yang sudah kamu ketahui, atau melewati langkah ini.
          Profil bisa diubah kapan saja.
        </Text>
        <Disclaimer text={SCREENING_DISCLAIMER} />
      </Screen>
    );
  }

  if (stage === 'demo' && pair) {
    return (
      <Screen
        footer={
          revealed ? (
            <Button label={index + 1 < pairs.length ? 'Lanjut' : 'Lihat ringkasan'} icon="arrow-forward" onPress={next} />
          ) : (
            <>
              {/* Equal weight for both answers so the styling never suggests the "right" one. */}
              <Button label="Tampak berbeda" variant="secondary" onPress={() => answer('different')} />
              <Button label="Tampak mirip" variant="secondary" onPress={() => answer('similar')} />
            </>
          )
        }
      >
        <View style={styles.progressRow}>
          <ProgressIndicator current={index} total={pairs.length} />
          <Text style={type.label}>Simulasi demonstrasi</Text>
        </View>
        <Text style={type.title} accessibilityRole="header">
          Apakah kedua kotak ini tampak berbeda warnanya?
        </Text>
        <View style={styles.pairRow}>
          {[pair.left, pair.right].map((swatch, i) => (
            <View key={i} style={styles.pairItem}>
              <View
                style={[styles.swatch, { backgroundColor: swatch.hex }]}
                accessible
                accessibilityLabel={revealed ? `Kotak ${i === 0 ? 'A' : 'B'}: ${swatch.name}` : `Kotak ${i === 0 ? 'A' : 'B'}`}
              />
              <Text style={type.heading}>Kotak {i === 0 ? 'A' : 'B'}</Text>
              {revealed ? <Text style={type.bodySecondary}>{swatch.name}</Text> : null}
            </View>
          ))}
        </View>
        {revealed ? (
          <Text style={type.bodySecondary} accessibilityLiveRegion="polite">
            Pasangan seperti ini sering terlihat mirip bagi sebagian orang dengan defisiensi penglihatan warna.
          </Text>
        ) : null}
        <Text style={type.caption}>{demo.label}. Jawabanmu hanya dipakai untuk ringkasan simulasi ini, bukan untuk menentukan jenis profil.</Text>
      </Screen>
    );
  }

  // The demo material cannot tell protan, deutan and tritan apart (see services/personalMemory.ts),
  // so the only outcomes are "no indication in this simulation" and "inconclusive".
  const outcome = evaluateScreening(answers, pairs.length);
  const similarCount = answers.filter((a) => a === 'similar').length;
  const chooseProfile = () => router.replace({ pathname: '/profile', params: { stage: 'select', from } });

  return (
    <Screen
      footer={
        outcome === 'no_indication' ? (
          <>
            <Button label="Gunakan hasil ini" loading={saving} onPress={() => void finish('no_indication')} />
            <Button label="Ubah profil" variant="secondary" disabled={saving} onPress={chooseProfile} />
            <Button label="Ulangi tes" variant="ghost" icon="refresh" disabled={saving} onPress={restart} />
          </>
        ) : (
          <>
            <Button label="Pilih profil" disabled={saving} onPress={chooseProfile} />
            <Button
              label={profile === 'unknown' ? 'Lanjut tanpa profil' : 'Pertahankan profil saat ini'}
              variant="secondary"
              loading={saving}
              onPress={() => void finish('inconclusive')}
            />
            <Button label="Ulangi tes" variant="ghost" icon="refresh" disabled={saving} onPress={restart} />
          </>
        )
      }
    >
      <Text style={type.label}>Simulasi selesai</Text>
      <Text style={type.title} accessibilityRole="header">
        {outcome === 'no_indication'
          ? 'Tidak ada indikasi pada simulasi ini'
          : 'Simulasi belum bisa menentukan profilmu'}
      </Text>
      {outcome === 'no_indication' ? (
        <Text style={type.bodySecondary}>
          Kamu menandai semua {pairs.length} pasangan sebagai tampak berbeda. Simulasi singkat ini tidak bisa menyingkirkan
          kemungkinan adanya kesulitan membedakan warna. Berwarna memakai profilmu untuk menyesuaikan penjelasan warna;
          kamu bisa menggantinya kapan saja.
        </Text>
      ) : (
        <>
          <Text style={type.bodySecondary}>
            Kamu menandai {similarCount} dari {pairs.length} pasangan sebagai tampak mirip. Warna layar ponsel belum
            dikalibrasi dan simulasi ini hanya contoh, jadi Berwarna tidak bisa menentukan jenis profil (protan, deutan,
            atau tritan) dari jawabanmu.
          </Text>
          <Text style={type.bodySecondary}>
            Jika kamu sudah mengetahui profilmu, pilih secara manual. Jika belum, kamu tetap bisa memakai Berwarna tanpa
            profil. Jika sering kesulitan membedakan warna, pertimbangkan pemeriksaan oleh tenaga kesehatan profesional.
          </Text>
        </>
      )}
      <Disclaimer text={SCREENING_DISCLAIMER} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  progressRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  pairRow: { flexDirection: 'row', gap: spacing.md },
  pairItem: { flex: 1, gap: spacing.sm },
  swatch: {
    aspectRatio: 1,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
