import Ionicons from '@expo/vector-icons/Ionicons';
import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { ProfileHeader } from '@/components/ProfileHeader';
import { Screen } from '@/components/Screen';
import { TextPromptModal } from '@/components/TextPromptModal';
import {
  MODEL_DISPLAY_NAME,
  MODEL_FULL_NAME,
  MODEL_LICENSE,
  MODEL_PUBLISHER,
  MODEL_REVISION,
  MODEL_TOTAL_BYTES,
} from '@/constants/model';
import { colors, radius, spacing, type } from '@/constants/theme';
import { getLastLaptopError, getServerUrl, resetServerUrl, setServerUrl, useLaptopStatus } from '@/services/aiSource';
import { laptopStatusLabel } from '@/services/aiSourceCore';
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

const DEMO_SETTINGS = __DEV__ || process.env.EXPO_PUBLIC_BERWARNA_DEMO === '1';

export default function AiConnectionScreen() {
  const router = useRouter();
  const focused = useIsFocused();
  const { status, checking, lastSuccessAt, refresh } = useLaptopStatus();
  const state = useModelState();
  const [serverUrl, setServer] = useState('');
  const [editingServer, setEditingServer] = useState(false);
  const [savingServer, setSavingServer] = useState(false);

  useEffect(() => {
    if (DEMO_SETTINGS) void getServerUrl().then(setServer);
  }, []);

  const changeServer = async (value?: string) => {
    setEditingServer(false);
    setSavingServer(true);
    try {
      if (value === undefined) {
        await resetServerUrl();
      } else if (!(await setServerUrl(value))) {
        Alert.alert('Alamat belum tersimpan', 'Masukkan alamat laptop yang menjalankan server Berwarna. Pastikan kedua perangkat bisa saling terhubung.');
        return;
      }
      setServer(await getServerUrl());
      refresh();
    } catch {
      Alert.alert('Alamat belum tersimpan', 'Coba lagi.');
    } finally {
      setSavingServer(false);
    }
  };

  const [disk, setDisk] = useState<{ installed: number; free: number } | null>(null);

  useEffect(() => {
    if (!focused) return;
    const frame = requestAnimationFrame(() => {
      try {
        setDisk({ installed: getInstalledBytes(), free: getFreeStorageBytes() });
      } catch {
        setDisk(null);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [focused, state.status]);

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


  const lastLaptopError = getLastLaptopError();
  const statusIcon = checking ? 'hourglass-outline' : !status
    ? 'help-circle-outline'
    : !status.reachable || status.ready === false ? 'alert-circle-outline'
    : status.ready === null ? 'information-circle-outline' : 'checkmark-circle-outline';

  return (
    <Screen>
      <ProfileHeader onBack={() => router.canGoBack() ? router.back() : router.replace('/settings')}>
        <Text style={type.heading} accessibilityRole="header">Koneksi AI</Text>
      </ProfileHeader>
      <Text style={type.bodySecondary}>
        AI di laptop membutuhkan koneksi ke server. Pemindaian warna langsung tetap dapat digunakan tanpa koneksi AI.
      </Text>

      <View style={styles.card}>
        <Text style={type.section} accessibilityRole="header">AI di laptop</Text>
        <View style={styles.status} accessibilityLiveRegion="polite">
          <Ionicons name={statusIcon} size={22} color={colors.ink} />
          <Text style={[type.heading, styles.flex]}>{checking ? 'Memeriksa koneksi…' : laptopStatusLabel(status)}</Text>
        </View>
        {status?.detail && status.ready === false ? <Text style={type.caption}>{status.detail}</Text> : null}
        {status?.ready === true && status.model ? <Row label="Model" value={status.model} /> : null}
        <Row label="Pemeriksaan server berhasil terakhir" value={lastSuccessAt === null ? 'Belum ada' : new Date(lastSuccessAt).toLocaleString('id-ID')} />
        {status?.latencyMs != null ? <Row label="Waktu respons server" value={`${status.latencyMs} ms`} /> : null}
        {lastLaptopError ? <Row label="Kegagalan analisis terakhir" value={lastLaptopError} /> : null}
        <Button label="Periksa koneksi" icon="refresh" loading={checking} disabled={savingServer} onPress={refresh} />
      </View>

      <View style={styles.card}>
        <Text style={type.section} accessibilityRole="header">
          AI di ponsel
        </Text>
        <Text style={type.bodySecondary}>Cadangan saat AI di laptop tidak tersedia. Berjalan di ponsel, juga tanpa internet.</Text>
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
        <Text style={type.caption}>
          Model: {MODEL_FULL_NAME}, {MODEL_PUBLISHER}, lisensi {MODEL_LICENSE}, revisi {MODEL_REVISION.slice(0, 7)}.
        </Text>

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


      {DEMO_SETTINGS ? (
        <View style={styles.card}>
          <Text style={type.section} accessibilityRole="header">Pengaturan demo</Text>
          <Text style={type.caption}>Gunakan alamat laptop tepercaya. Berwarna memeriksa server sebelum menyimpan alamat baru.</Text>
          <Row label="Alamat server" value={serverUrl || '–'} />
          <Button
            label="Ubah alamat server"
            variant="secondary"
            icon="create-outline"
            loading={savingServer}
            onPress={() => setEditingServer(true)}
          />
          <Button label="Pulihkan alamat bawaan" variant="ghost" disabled={savingServer} onPress={() => void changeServer()} />
          <TextPromptModal
            visible={editingServer}
            title="Alamat server laptop"
            label="Alamat server"
            keyboardType="url"
            initialValue={serverUrl}
            confirmLabel="Periksa dan simpan"
            onCancel={() => setEditingServer(false)}
            onSubmit={(value) => void changeServer(value)}
          />
        </View>
      ) : null}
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
  card: { gap: spacing.ms, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, flexWrap: 'wrap' },
  rowLabel: { flexShrink: 1 },
  rowValue: { ...type.strong, textAlign: 'right', flexShrink: 1 },
  status: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  actions: { gap: spacing.sm, paddingTop: spacing.sm },
  error: { ...type.body, color: colors.error },
});
