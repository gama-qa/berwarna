import Ionicons from '@expo/vector-icons/Ionicons';
import * as Network from 'expo-network';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { type ComponentProps, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { MIN_RECOMMENDED_RAM_BYTES, MODEL_DISPLAY_NAME, MODEL_FILES, MODEL_LICENSE } from '@/constants/model';
import { colors, radius, spacing, type } from '@/constants/theme';
import { BerwarnaNative } from '@/modules/berwarna-native';
import { formatBytes, formatDuration } from '@/services/format';
import {
  cancelInstall,
  getFreeStorageBytes,
  getRemainingDownloadBytes,
  pauseInstall,
  startInstall,
  useModelState,
  type ModelState,
} from '@/services/modelManager';
import { IMPORT_HELP, pickAndImportModel } from '@/services/modelPicker';
import { setModelSetupSeen } from '@/services/storage';

type IconName = ComponentProps<typeof Ionicons>['name'];

const FILE_LABELS: Record<string, string> = {
  model: 'Model bahasa',
  mmproj: 'Modul penglihatan',
};

export default function ModelSetupScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ from?: string }>();
  const fromSettings = params.from === 'settings';
  const state = useModelState();
  const [storage, setStorage] = useState<{ free: number; remaining: number } | null>(null);
  const [ramBytes, setRamBytes] = useState<number | null>(null);

  useEffect(() => {
    try {
      setStorage({ free: getFreeStorageBytes(), remaining: getRemainingDownloadBytes() });
      setRamBytes(BerwarnaNative.getDeviceInfo().totalMemoryBytes);
    } catch {
      setStorage(null);
    }
  }, [state.status]);

  const leave = async () => {
    await setModelSetupSeen();
    if (fromSettings && router.canGoBack()) router.back();
    else router.replace('/home');
  };

  const confirmInstall = async () => {
    let cellular = false;
    try {
      const network = await Network.getNetworkStateAsync();
      if (network.isConnected === false || network.isInternetReachable === false) {
        Alert.alert('Tidak ada koneksi internet', 'Sambungkan ponsel ke internet (sebaiknya Wi-Fi), lalu coba lagi.');
        return;
      }
      cellular = network.type === Network.NetworkStateType.CELLULAR;
    } catch {
      cellular = false;
    }
    const size = formatBytes(storage?.remaining ?? getRemainingDownloadBytes());
    Alert.alert(
      'Unduh AI sekarang?',
      `Berwarna akan mengunduh ${size} dari Hugging Face (repositori resmi Qwen) ke penyimpanan ponselmu.` +
        (cellular ? '\n\nKamu sedang memakai data seluler. Unduhan sebesar ini bisa menghabiskan banyak kuota.' : '') +
        '\n\nBiarkan aplikasi tetap terbuka sampai selesai.',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Ya, unduh',
          onPress: () => {
            void setModelSetupSeen();
            void startInstall();
          },
        },
      ],
    );
  };

  const confirmCancel = () => {
    Alert.alert('Batalkan pemasangan?', 'Bagian yang sudah terunduh akan dihapus. Kamu bisa memasang AI lagi nanti dari Pengaturan.', [
      { text: 'Tidak', style: 'cancel' },
      { text: 'Ya, batalkan', style: 'destructive', onPress: () => void cancelInstall() },
    ]);
  };

  if (state.status === 'ready') {
    return (
      <Screen footer={<Button label="Mulai memindai" icon="scan-outline" onPress={leave} />}>
        <View style={styles.successIcon}>
          <Ionicons name="checkmark" size={40} color={colors.text} />
        </View>
        <Text style={type.display} accessibilityRole="header">
          AI siap digunakan.
        </Text>
        <Text style={type.body}>Sekarang kamu bisa mengenali warna benda kapan saja, bahkan tanpa internet.</Text>
        {state.selfTest ? (
          <Text style={type.caption}>
            Uji AI dengan gambar contoh selesai dalam {(state.selfTest.latencyMs / 1000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} detik.
          </Text>
        ) : null}
      </Screen>
    );
  }

  if (state.status === 'error') {
    const noSpace = state.error?.code === 'no_space';
    return (
      <Screen
        footer={
          <>
            <Button label={noSpace ? 'Periksa lagi' : 'Coba lagi'} icon="refresh" onPress={() => void startInstall()} />
            <Button label="Pasang dari file di ponsel" icon="folder-open-outline" variant="secondary" onPress={() => void pickAndImportModel()} />
            <Button label="Lewati untuk sekarang" variant="ghost" onPress={leave} />
          </>
        }
      >
        <Text style={type.label}>AI DI PERANGKAT</Text>
        <Text style={type.title} accessibilityRole="header">
          AI belum bisa dipasang
        </Text>
        <View style={styles.errorBox} accessibilityLiveRegion="assertive">
          <Ionicons name="alert-circle-outline" size={22} color={colors.danger} />
          <Text style={[type.body, styles.flex]}>{state.error?.message ?? 'Terjadi kesalahan.'}</Text>
        </View>
        <ProgressSummary state={state} />
        <Text style={type.bodySecondary}>File yang sudah lolos pemeriksaan tidak akan diunduh ulang.</Text>
        <Text style={type.bodySecondary}>Tanpa AI, Berwarna tetap bisa mengenali warna benda.</Text>
      </Screen>
    );
  }

  if (state.status !== 'not_installed') {
    return <InstallProgress state={state} onPause={pauseInstall} onResume={startInstall} onCancel={confirmCancel} onLeave={leave} />;
  }

  const notEnoughSpace = storage ? storage.free < storage.remaining : false;
  const lowRam = ramBytes !== null && ramBytes < MIN_RECOMMENDED_RAM_BYTES;

  return (
    <Screen
      footer={
        <>
          <Button label="Instal AI sekarang" icon="download-outline" onPress={confirmInstall} />
          <Button
            label="Pasang dari file di ponsel"
            icon="folder-open-outline"
            variant="secondary"
            onPress={() => {
              void setModelSetupSeen();
              void pickAndImportModel();
            }}
          />
          <Button label="Lewati untuk sekarang" variant="ghost" onPress={leave} />
        </>
      }
    >
      <Text style={type.label}>AI DI PERANGKAT</Text>
      <Text style={type.display} accessibilityRole="header">
        Siapkan AI di perangkatmu.
      </Text>
      <Text style={type.body}>Kenali warna dan benda di sekitarmu tanpa bergantung pada koneksi internet.</Text>

      <View style={styles.infoList}>
        <InfoRow icon="cube-outline" title="Model" body={`${MODEL_DISPLAY_NAME} · lisensi ${MODEL_LICENSE}`} />
        <InfoRow
          icon="download-outline"
          title="Ukuran unduhan"
          body={`${formatBytes(storage?.remaining ?? 0)}, cukup sekali. File AI tidak termasuk di dalam aplikasi.`}
        />
        <InfoRow
          icon="phone-portrait-outline"
          title="Ruang tersedia"
          body={storage ? `${formatBytes(storage.free)} tersedia di ponselmu.` : 'Tidak dapat membaca ruang penyimpanan.'}
          warning={notEnoughSpace ? 'Ruang penyimpanan tidak cukup. Kosongkan sebagian ruang terlebih dahulu.' : undefined}
        />
        <InfoRow
          icon="airplane-outline"
          title="Bekerja tanpa internet"
          body="Setelah terpasang, AI berjalan sepenuhnya di ponselmu, bahkan dalam mode pesawat."
        />
        <InfoRow
          icon="lock-closed-outline"
          title="Privasi"
          body="Foto diproses di ponselmu dan tidak dikirim ke mana pun. Foto juga tidak disimpan."
        />
        <InfoRow
          icon="wifi-outline"
          title="Sebaiknya pakai Wi-Fi"
          body="Unduhan ini besar. Pakai Wi-Fi agar tidak menghabiskan kuota data seluler."
        />
        <InfoRow
          icon="folder-open-outline"
          title="Sudah punya file AI?"
          body={`Tidak perlu mengunduh lagi. ${IMPORT_HELP}`}
        />
        {lowRam ? (
          <InfoRow
            icon="hardware-chip-outline"
            title="Memori ponsel"
            body={`Ponselmu memiliki memori ${formatBytes(ramBytes ?? 0)}.`}
            warning="AI mungkin berjalan lambat atau tidak bisa dimuat di ponsel ini. Pengenalan warna dasar tetap berfungsi."
          />
        ) : null}
      </View>

      <Text style={type.caption}>
        Tanpa AI, Berwarna tetap bisa mengenali warna. AI menambahkan nama benda dan penjelasan yang disesuaikan dengan
        profil penglihatan warnamu.
      </Text>
    </Screen>
  );
}

function InfoRow({ icon, title, body, warning }: { icon: IconName; title: string; body: string; warning?: string }) {
  return (
    <View style={styles.infoRow} accessible accessibilityLabel={`${title}. ${body}${warning ? ` ${warning}` : ''}`}>
      <Ionicons name={icon} size={22} color={colors.text} style={styles.infoIcon} />
      <View style={styles.flex}>
        <Text style={type.heading}>{title}</Text>
        <Text style={type.bodySecondary}>{body}</Text>
        {warning ? <Text style={styles.warning}>{warning}</Text> : null}
      </View>
    </View>
  );
}

function ProgressSummary({ state }: { state: ModelState }) {
  const fraction = state.totalBytes > 0 ? Math.min(1, state.downloadedBytes / state.totalBytes) : 0;
  const percent = Math.floor(fraction * 100);
  return (
    <View style={styles.progressBlock}>
      <View
        style={styles.progressTrack}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Kemajuan unduhan"
        accessibilityValue={{ min: 0, max: 100, now: percent, text: `${percent} persen` }}
      >
        <View style={[styles.progressFill, { width: `${fraction * 100}%` }]} />
      </View>
      <Text style={type.body}>
        {formatBytes(state.downloadedBytes)} dari {formatBytes(state.totalBytes)} ({percent}%)
      </Text>
      <View style={styles.fileList}>
        {MODEL_FILES.map((file, index) => {
          const done = state.verified[file.key];
          const active = state.currentFile === file.key;
          return (
            <View key={file.key} style={styles.fileRow}>
              <Ionicons
                name={done ? 'checkmark-circle' : active ? 'ellipse' : 'ellipse-outline'}
                size={18}
                color={colors.text}
              />
              <Text style={[type.caption, styles.flex]}>
                File {index + 1} dari {MODEL_FILES.length}: {FILE_LABELS[file.key]} ({formatBytes(file.sizeBytes)})
                {done ? ' · sudah diperiksa' : ''}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function InstallProgress({
  state,
  onPause,
  onResume,
  onCancel,
  onLeave,
}: {
  state: ModelState;
  onPause: () => Promise<void>;
  onResume: () => Promise<void>;
  onCancel: () => void;
  onLeave: () => void;
}) {
  const importing = state.mode === 'import';
  const titles: Record<string, string> = {
    downloading: importing ? 'Menyalin file AI…' : 'Mengunduh AI…',
    paused: 'Unduhan dijeda',
    verifying: 'Memeriksa keaslian file…',
    initializing: 'Menyiapkan AI…',
  };
  const remaining = state.totalBytes - state.downloadedBytes;
  const speedLine =
    state.status === 'downloading' && state.bytesPerSecond && state.bytesPerSecond > 0
      ? `${formatBytes(state.bytesPerSecond)}/detik · sisa ${formatDuration(remaining / state.bytesPerSecond)}`
      : null;
  const busy = state.status === 'verifying' || state.status === 'initializing';

  return (
    <Screen
      footer={
        state.status === 'downloading' ? (
          <>
            <View style={styles.row}>
              {importing ? null : (
                <Button label="Jeda" icon="pause" variant="secondary" onPress={() => void onPause()} style={styles.flex} />
              )}
              <Button label="Batalkan" variant="ghost" onPress={onCancel} style={styles.flex} />
            </View>
            <Button label="Pakai Berwarna sambil menunggu" variant="secondary" onPress={onLeave} />
          </>
        ) : state.status === 'paused' ? (
          <>
            {state.pauseReason === 'import_incomplete' ? (
              <Button label="Pilih file lainnya" icon="folder-open-outline" onPress={() => void pickAndImportModel()} />
            ) : null}
            <Button
              label="Lanjutkan unduhan"
              icon="play"
              variant={state.pauseReason === 'import_incomplete' ? 'secondary' : 'primary'}
              onPress={() => void onResume()}
            />
            {state.pauseReason === 'import_incomplete' ? null : (
              <Button label="Pasang dari file di ponsel" icon="folder-open-outline" variant="secondary" onPress={() => void pickAndImportModel()} />
            )}
            <View style={styles.row}>
              <Button label="Batalkan" variant="ghost" onPress={onCancel} style={styles.flex} />
              <Button label="Nanti saja" variant="secondary" onPress={onLeave} style={styles.flex} />
            </View>
          </>
        ) : undefined
      }
    >
      <Text style={type.label}>MEMASANG AI DI PERANGKAT</Text>
      <Text style={type.title} accessibilityRole="header" accessibilityLiveRegion="polite">
        {titles[state.status] ?? ''}
      </Text>

      {busy ? (
        <View style={styles.busyRow} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.text} />
          <Text style={[type.body, styles.flex]}>
            {state.status === 'verifying'
              ? 'Memastikan file AI utuh dan asli. Ini bisa memakan waktu beberapa menit.'
              : state.detail ?? 'Memuat model AI…'}
          </Text>
        </View>
      ) : null}

      <ProgressSummary state={state} />

      {speedLine ? <Text style={type.bodySecondary}>{speedLine}</Text> : null}
      {state.detail && !busy ? <Text style={type.bodySecondary}>{state.detail}</Text> : null}
      {state.status === 'paused' && state.error ? <Text style={type.body}>{state.error.message}</Text> : null}
      {state.status === 'paused' && state.pauseReason === 'import_incomplete' ? (
        <Text style={type.body}>Sebagian file AI sudah tersalin. Pilih file yang masih kurang, atau unduh dari internet.</Text>
      ) : null}
      {state.status === 'paused' && state.pauseReason === 'interrupted' ? (
        <Text style={type.body}>Unduhan sebelumnya terhenti. Lanjutkan untuk meneruskan dari posisi terakhir.</Text>
      ) : null}

      <View style={styles.hint}>
        <Ionicons name="information-circle-outline" size={20} color={colors.text} />
        <Text style={[type.caption, styles.flex]}>
          {importing
            ? 'Biarkan aplikasi tetap terbuka. File disalin dari penyimpanan ponselmu, tanpa internet, lalu diperiksa keasliannya.'
            : 'Biarkan aplikasi tetap terbuka. Jika aplikasi tertutup atau koneksi terputus, unduhan bisa dilanjutkan dari posisi terakhir tanpa mengulang dari awal.'}
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', gap: spacing.sm },
  infoList: { gap: spacing.md, paddingTop: spacing.sm },
  infoRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  infoIcon: { marginTop: 2 },
  warning: { ...type.body, color: colors.danger, marginTop: spacing.xs },
  progressBlock: { gap: spacing.sm },
  progressTrack: {
    height: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: colors.text, borderRadius: radius.pill },
  fileList: { gap: spacing.xs },
  fileRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  busyRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  hint: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  errorBox: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  successIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
});
