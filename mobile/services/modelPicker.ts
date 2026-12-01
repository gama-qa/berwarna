/**
 * "Pasang dari file": lets the user pick model files that are already on the phone (for example
 * copied to the Download folder from a computer, or kept from an earlier install), so the AI can be
 * installed again without downloading ~3.4 GB. The files are copied into app storage and must pass
 * the pinned SHA-256 check, exactly like downloaded files.
 */
import * as DocumentPicker from 'expo-document-picker';
import { Alert } from 'react-native';

import { MODEL_FILES } from '@/constants/model';
import { formatBytes } from '@/services/format';
import { importFromFiles } from '@/services/modelManager';

export const IMPORT_HELP =
  `Pilih ${MODEL_FILES.length} file AI sekaligus: ` +
  MODEL_FILES.map((file) => `"${file.fileName}" (${formatBytes(file.sizeBytes)})`).join(' dan ') +
  '. Simpan file ini di folder Download agar tidak perlu mengunduh ulang setelah aplikasi dipasang ulang.';

export async function pickAndImportModel(): Promise<void> {
  let result: DocumentPicker.DocumentPickerResult;
  try {
    // copyToCacheDirectory: false keeps the original content:// URI, so multi-GB files are not
    // duplicated into the cache before our own verified copy.
    result = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: false });
  } catch {
    Alert.alert('Tidak bisa membuka pemilih file', 'Coba lagi, atau unduh AI dari internet.');
    return;
  }
  if (result.canceled || result.assets.length === 0) return;

  const outcome = await importFromFiles(
    result.assets.map((asset) => ({ uri: asset.uri, name: asset.name, size: asset.size ?? null })),
  );
  if (outcome.nothingMatched) {
    Alert.alert('File AI tidak dikenali', `File yang dipilih bukan file AI Berwarna.\n\n${IMPORT_HELP}`);
  } else if (outcome.missing.length > 0) {
    const names = MODEL_FILES.filter((file) => outcome.missing.includes(file.key)).map((file) => `"${file.fileName}"`);
    Alert.alert(
      'Masih ada file yang kurang',
      `File ${names.join(' dan ')} belum dipilih. Pilih file itu juga, atau lanjutkan dengan mengunduhnya dari internet.`,
    );
  }
}
