import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { useProfile } from '@/components/ProfileProvider';
import { Screen } from '@/components/Screen';
import {
  MODEL_DISPLAY_NAME,
  MODEL_FULL_NAME,
  MODEL_LICENSE,
  MODEL_PUBLISHER,
  MODEL_REVISION,
  MODEL_TOTAL_BYTES,
} from '@/constants/model';
import { PROFILES } from '@/constants/profiles';
import { colors, MIN_TOUCH, spacing, type } from '@/constants/theme';
import { formatBytes } from '@/services/format';
import {
  cancelInstall,
  getFreeStorageBytes,
  getInstalledBytes,
  pauseInstall,
  reinstallModel,
  removeModel,
  startInstall,
  statusLabel,
  useModelState,
} from '@/services/modelManager';
import { pickAndImportModel } from '@/services/modelPicker';

export default function SettingsScreen() {
  const router = useRouter();
  const { profile } = useProfile();
  const state = useModelState();
  const [disk, setDisk] = useState<{ installed: number; free: number } | null>(null);

  useFocusEffect(
    useCallback(() => {
      try {
        setDisk({ installed: getInstalledBytes(), free: getFreeStorageBytes() });
      } catch {
        setDisk(null);
      }
    }, [state.status]),
  );

  const openSetup = () => router.push({ pathname: '/model-setup', params: { from: 'settings' } });

  const importFromPhone = () => {
    void pickAndImportModel();
    openSetup();
  };

  const confirmRemove = () => {
    Alert.alert(
      'Hapus AI dari ponsel ini?',
      `File AI (${formatBytes(MODEL_TOTAL_BYTES)}) akan dihapus. Profil penglihatan warna dan riwayat pindai tidak akan terhapus. Pengenalan warna dasar tetap bisa dipakai.`,
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Hapus AI', style: 'destructive', onPress: () => void removeModel() },
      ],
    );
  };

  const confirmReinstall = () => {
    Alert.alert(
      'Pasang ulang AI?',
      `File AI akan dihapus lalu diunduh lagi (${formatBytes(MODEL_TOTAL_BYTES)}). Sebaiknya pakai Wi-Fi.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Pasang ulang',
          onPress: () => {
            void reinstallModel();
            openSetup();
          },
        },
      ],
    );
  };

  const confirmCancel = () => {
    Alert.alert('Batalkan unduhan?', 'Bagian yang sudah terunduh akan dihapus.', [
      { text: 'Tidak', style: 'cancel' },
      { text: 'Ya, batalkan', style: 'destructive', onPress: () => void cancelInstall() },
    ]);
  };

  return (
    <Screen>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Kembali"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
          style={styles.back}
        >
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>
        <Text style={type.title} accessibilityRole="header">
          Pengaturan
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={type.label}>AI DI PERANGKAT</Text>
        <Row label="Status" value={statusLabel(state)} />
        <Row label="Model" value={`${MODEL_DISPLAY_NAME} (${MODEL_LICENSE})`} />
        <Row label="Ukuran terpasang" value={disk && disk.installed > 0 ? formatBytes(disk.installed) : '–'} />
        <Row label="Ruang tersedia" value={disk ? formatBytes(disk.free) : '–'} />
        <Row
          label="Bisa dipakai tanpa internet"
          value={state.status === 'ready' ? 'Ya, sepenuhnya' : 'Pengenalan warna saja (AI belum siap)'}
        />
        {state.status === 'ready' && state.selfTest ? (
          <Row
            label="Uji AI terakhir"
            value={`${(state.selfTest.latencyMs / 1000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} detik`}
          />
        ) : null}
        {state.status === 'error' && state.error ? <Text style={styles.error}>{state.error.message}</Text> : null}

        <View style={styles.actions}>
          {state.status === 'not_installed' ? (
            <>
              <Button label="Instal AI" icon="download-outline" onPress={openSetup} />
              <Button label="Pasang dari file di ponsel" variant="secondary" icon="folder-open-outline" onPress={importFromPhone} />
            </>
          ) : null}
          {state.status === 'downloading' ? (
            <>
              <Button label="Lihat proses unduhan" onPress={openSetup} />
              <Button label="Jeda unduhan" variant="secondary" icon="pause" onPress={() => void pauseInstall()} />
            </>
          ) : null}
          {state.status === 'paused' ? (
            <>
              <Button
                label="Lanjutkan unduhan"
                icon="play"
                onPress={() => {
                  void startInstall();
                  openSetup();
                }}
              />
              <Button label="Pasang dari file di ponsel" variant="secondary" icon="folder-open-outline" onPress={importFromPhone} />
              <Button label="Batalkan dan hapus unduhan" variant="secondary" onPress={confirmCancel} />
            </>
          ) : null}
          {state.status === 'verifying' || state.status === 'initializing' ? (
            <Button label="Lihat proses pemasangan" onPress={openSetup} />
          ) : null}
          {state.status === 'error' ? (
            <>
              <Button
                label="Coba lagi"
                icon="refresh"
                onPress={() => {
                  void startInstall();
                  openSetup();
                }}
              />
              <Button label="Pasang dari file di ponsel" variant="secondary" icon="folder-open-outline" onPress={importFromPhone} />
              <Button label="Hapus file AI" variant="secondary" onPress={confirmRemove} />
            </>
          ) : null}
          {state.status === 'ready' ? (
            <>
              <Button label="Pasang ulang AI" variant="secondary" icon="refresh" onPress={confirmReinstall} />
              <Button label="Hapus AI" variant="secondary" icon="trash-outline" onPress={confirmRemove} />
            </>
          ) : null}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={type.label}>PROFIL DAN RIWAYAT</Text>
        <Button
          label={`Profil: ${PROFILES[profile].shortLabel}`}
          variant="secondary"
          icon="eye-outline"
          onPress={() => router.push({ pathname: '/profile', params: { stage: 'select' } })}
        />
        <Button label="Riwayat pindai" variant="secondary" icon="time-outline" onPress={() => router.push('/history')} />
      </View>

      <View style={styles.section}>
        <Text style={type.label}>TENTANG</Text>
        <Text style={type.caption}>
          Berwarna adalah prototipe aksesibilitas. Pengenalan warna dan AI berjalan sepenuhnya di ponselmu; foto tidak
          dikirim ke mana pun dan tidak disimpan. Nama warna adalah perkiraan terdekat dan bukan untuk keperluan medis.
        </Text>
        <Text style={type.caption}>
          Model: {MODEL_FULL_NAME}, {MODEL_PUBLISHER}, lisensi {MODEL_LICENSE}, revisi {MODEL_REVISION.slice(0, 7)}.
        </Text>
      </View>
    </Screen>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[type.bodySecondary, styles.rowLabel]}>{label}</Text>
      <Text style={[type.body, styles.rowValue]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  back: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', marginLeft: -spacing.sm },
  section: { gap: spacing.md, paddingTop: spacing.lg, borderTopWidth: 1, borderTopColor: colors.border },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, flexWrap: 'wrap' },
  rowLabel: { flexShrink: 1 },
  rowValue: { fontWeight: '600', textAlign: 'right', flexShrink: 1 },
  actions: { gap: spacing.sm, paddingTop: spacing.sm },
  error: { ...type.body, color: colors.danger },
});
