import Ionicons from '@expo/vector-icons/Ionicons';
import * as Network from 'expo-network';
import { useRouter } from 'expo-router';
import { type ComponentProps, useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { MODEL_TOTAL_BYTES } from '@/constants/model';
import { colors, radius, spacing, type } from '@/constants/theme';
import { registerAiAsker, type AskAnswer } from '@/services/aiSource';
import { formatBytes } from '@/services/format';
import { getRemainingDownloadBytes, startInstall } from '@/services/modelManager';
import { setModelSetupSeen } from '@/services/storage';

type IconName = ComponentProps<typeof Ionicons>['name'];

/**
 * Shown when the laptop's AI can't be reached and the phone has no model: the only place the app offers the
 * ~1,5 GB download. Mounted once in app/_layout.tsx; services/aiSource.ts opens it through registerAiAsker.
 */
export function AiSourceModal() {
  const router = useRouter();
  const [answer, setAnswer] = useState<((a: AskAnswer) => void) | null>(null);
  const [size, setSize] = useState(MODEL_TOTAL_BYTES);
  const [cellular, setCellular] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(
    () =>
      registerAiAsker(
        () =>
          new Promise<AskAnswer>((resolve) => {
            setNote(null);
            try {
              setSize(getRemainingDownloadBytes());
            } catch {
              setSize(MODEL_TOTAL_BYTES);
            }
            Network.getNetworkStateAsync()
              .then((n) => setCellular(n.type === Network.NetworkStateType.CELLULAR))
              .catch(() => setCellular(false));
            setAnswer(() => resolve);
          }),
      ),
    [],
  );

  const close = (a: AskAnswer) => {
    answer?.(a);
    setAnswer(null);
  };

  const download = async () => {
    try {
      const n = await Network.getNetworkStateAsync();
      if (n.isConnected === false || n.isInternetReachable === false) {
        setNote('Tidak ada koneksi internet. Sambungkan ponsel ke internet (sebaiknya Wi-Fi), lalu coba lagi.');
        return;
      }
    } catch {
      // unknown network state: let the download decide
    }
    await setModelSetupSeen().catch(() => undefined);
    void startInstall();
    close('download');
    router.push({ pathname: '/model-setup', params: { from: 'settings' } });
  };

  return (
    <Modal visible={answer !== null} transparent animationType="fade" onRequestClose={() => close('later')} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <View style={styles.badge} accessible={false} importantForAccessibility="no-hide-descendants">
            <Ionicons name="laptop-outline" size={28} color={colors.ink} />
          </View>
          <Text style={type.section} accessibilityRole="header">
            AI di laptop tidak terjangkau
          </Text>
          <Text style={type.bodySecondary}>
            Ponselmu sepertinya tidak berada di jaringan yang sama dengan laptop, jadi AI di laptop belum bisa dipakai. Kamu bisa memasang AI langsung di
            ponsel.
          </Text>

          <View style={styles.facts}>
            <Fact icon="download-outline" text={`Unduhan sekitar ${formatBytes(size)}, cukup sekali. Sebaiknya pakai Wi-Fi.`} />
            <Fact icon="airplane-outline" text="Setelah terpasang, AI berjalan di ponsel, juga tanpa internet." />
            <Fact icon="lock-closed-outline" text="Dengan AI di ponsel, foto tidak dikirim ke mana pun." />
          </View>

          {cellular ? (
            <View style={styles.warning} accessibilityLiveRegion="polite">
              <Ionicons name="alert-circle-outline" size={20} color={colors.error} />
              <Text style={[type.caption, styles.flex, { color: colors.ink }]}>Kamu sedang memakai data seluler. Unduhan sebesar ini bisa menghabiskan banyak kuota.</Text>
            </View>
          ) : null}
          {note ? (
            <View style={styles.warning} accessibilityLiveRegion="assertive">
              <Ionicons name="alert-circle-outline" size={20} color={colors.error} />
              <Text style={[type.caption, styles.flex, { color: colors.ink }]}>{note}</Text>
            </View>
          ) : null}

          <View style={styles.actions}>
            <Button label="Unduh AI ke ponsel" icon="download-outline" onPress={() => void download()} />
            <Button label="Coba sambungkan lagi" variant="secondary" icon="refresh" onPress={() => close('retry')} />
            <Button label="Nanti saja" variant="ghost" onPress={() => close('later')} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function Fact({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View style={styles.fact} accessible accessibilityLabel={text}>
      <Ionicons name={icon} size={20} color={colors.ink} style={styles.factIcon} />
      <Text style={[type.body, styles.flex]}>{text}</Text>
    </View>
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
  badge: { width: 56, height: 56, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.lavender },
  facts: { gap: spacing.ms },
  fact: { flexDirection: 'row', gap: spacing.ms, alignItems: 'flex-start' },
  factIcon: { marginTop: 2 },
  warning: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.warningSurface },
  actions: { gap: spacing.sm, marginTop: spacing.xs },
  flex: { flex: 1 },
});
