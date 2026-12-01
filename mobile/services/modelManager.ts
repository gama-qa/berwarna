/**
 * Installation lifecycle of the on-device AI model.
 *
 *   not_installed -> downloading <-> paused -> verifying -> initializing -> ready
 *                         \______________________\_____________\-> error (retry keeps verified files)
 *
 * - Files stream straight to app-private storage as "<name>.part" (native code, HTTP Range resume).
 * - A part file is only promoted to its final name after its SHA-256 matches the pinned value.
 * - Verified files are never downloaded again; the state survives app restarts (AsyncStorage).
 * - "ready" is only set after the model and the vision projector load AND a real multimodal
 *   self-test inference returns an answer.
 * - Removing the model deletes model files only; profile and history are untouched.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Network from 'expo-network';
import { useSyncExternalStore } from 'react';

import {
  MODEL_FILES,
  MODEL_REVISION,
  MODEL_TOTAL_BYTES,
  type ModelFileKey,
  type ModelFileSpec,
  STORAGE_HEADROOM_BYTES,
} from '@/constants/model';
import { BerwarnaNative, type DownloadFailedEvent } from '@/modules/berwarna-native';
import { loadModel, releaseIfIdle, releaseModel, runSelfTest, type ModelPaths } from '@/services/localAi';

export type ModelStatus = 'not_installed' | 'downloading' | 'paused' | 'verifying' | 'initializing' | 'ready' | 'error';

export type PauseReason = 'user' | 'network' | 'interrupted';

export interface ModelError {
  code: 'no_space' | 'network' | 'checksum' | 'download' | 'init_failed' | 'files_missing' | 'unknown';
  message: string;
}

export interface ModelState {
  status: ModelStatus;
  verified: Record<ModelFileKey, boolean>;
  /** Bytes on disk for this install (verified files + partial downloads). Real values only. */
  downloadedBytes: number;
  totalBytes: number;
  currentFile: ModelFileKey | null;
  bytesPerSecond: number | null;
  detail: string | null;
  pauseReason: PauseReason | null;
  error: ModelError | null;
  installedAt: number | null;
  selfTest: { latencyMs: number; answer: string; loadMs: number } | null;
}

interface PersistedState {
  revision: string;
  status: ModelStatus;
  verified: Record<ModelFileKey, boolean>;
  installedAt: number | null;
  selfTest: ModelState['selfTest'];
  error: ModelError | null;
}

const STORAGE_KEY = 'berwarna.model.v1';
const MAX_AUTO_RETRIES = 3;

const initialState: ModelState = {
  status: 'not_installed',
  verified: { model: false, mmproj: false },
  downloadedBytes: 0,
  totalBytes: MODEL_TOTAL_BYTES,
  currentFile: null,
  bytesPerSecond: null,
  detail: null,
  pauseReason: null,
  error: null,
  installedAt: null,
  selfTest: null,
};

let state: ModelState = initialState;
const listeners = new Set<() => void>();
let initialized: Promise<void> | null = null;
/** Incremented whenever a running flow must stop (pause, cancel, remove). */
let runId = 0;
let flowRunning = false;

function setState(patch: Partial<ModelState>): void {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

async function persist(): Promise<void> {
  const data: PersistedState = {
    revision: MODEL_REVISION,
    status: state.status,
    verified: state.verified,
    installedAt: state.installedAt,
    selfTest: state.selfTest,
    error: state.error,
  };
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

export function getModelState(): ModelState {
  return state;
}

export function subscribeModelState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useModelState(): ModelState {
  return useSyncExternalStore(subscribeModelState, getModelState, getModelState);
}

// ---------------------------------------------------------------------------------------------
// Paths and disk
// ---------------------------------------------------------------------------------------------

function modelDir(): string {
  return BerwarnaNative.getModelDirectory();
}

function finalPath(spec: ModelFileSpec): string {
  return `${modelDir()}/${spec.fileName}`;
}

function partPath(spec: ModelFileSpec): string {
  return `${finalPath(spec)}.part`;
}

export function getModelPaths(): ModelPaths {
  const [model, mmproj] = [MODEL_FILES[0]!, MODEL_FILES[1]!];
  return { model: finalPath(model), mmproj: finalPath(mmproj) };
}

/** Bytes of this install currently on disk (final or partial). */
function bytesOnDisk(): number {
  let total = 0;
  for (const spec of MODEL_FILES) {
    const full = BerwarnaNative.getFileSize(finalPath(spec));
    if (full >= 0) total += full;
    else total += Math.max(0, BerwarnaNative.getFileSize(partPath(spec)));
  }
  return total;
}

export function getInstalledBytes(): number {
  return MODEL_FILES.reduce((sum, spec) => sum + Math.max(0, BerwarnaNative.getFileSize(finalPath(spec))), 0);
}

export function getFreeStorageBytes(): number {
  return BerwarnaNative.getStorageInfo().freeBytes;
}

/** How many more bytes must be downloaded to finish the install. */
export function getRemainingDownloadBytes(): number {
  return Math.max(0, MODEL_TOTAL_BYTES - bytesOnDisk());
}

function deleteAllModelFiles(): void {
  for (const spec of MODEL_FILES) {
    BerwarnaNative.deleteFile(partPath(spec));
    BerwarnaNative.deleteFile(finalPath(spec));
  }
}

// ---------------------------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------------------------

/** Restores persisted state and wires native events. Safe to call more than once. */
export function initModelManager(): Promise<void> {
  if (!initialized) initialized = restore();
  return initialized;
}

async function restore(): Promise<void> {
  BerwarnaNative.addListener('onDownloadProgress', ({ id, bytes }) => onProgress(id as ModelFileKey, bytes));
  BerwarnaNative.addListener('onMemoryPressure', () => {
    void releaseIfIdle();
  });
  Network.addNetworkStateListener((network) => {
    if (network.isConnected && state.status === 'paused' && state.pauseReason === 'network') {
      void startInstall();
    }
  });

  let saved: PersistedState | null = null;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    saved = raw ? (JSON.parse(raw) as PersistedState) : null;
  } catch {
    saved = null;
  }

  if (saved && saved.revision !== MODEL_REVISION) {
    // Files from another model revision: their checksums no longer apply.
    deleteAllModelFiles();
    saved = null;
  }

  const onDisk = bytesOnDisk();
  if (!saved) {
    setState({ ...initialState, downloadedBytes: onDisk, status: onDisk > 0 ? 'paused' : 'not_installed', pauseReason: onDisk > 0 ? 'interrupted' : null });
    return;
  }

  // A verified flag only counts while the file is still there with the exact size.
  const verified = { ...saved.verified };
  for (const spec of MODEL_FILES) {
    if (verified[spec.key] && BerwarnaNative.getFileSize(finalPath(spec)) !== spec.sizeBytes) verified[spec.key] = false;
  }
  const allVerified = MODEL_FILES.every((spec) => verified[spec.key]);
  const base = { ...initialState, verified, downloadedBytes: onDisk, installedAt: saved.installedAt, selfTest: saved.selfTest };

  if (saved.status === 'ready') {
    if (allVerified) setState({ ...base, status: 'ready' });
    else
      setState({
        ...base,
        status: 'error',
        installedAt: null,
        error: { code: 'files_missing', message: 'File AI tidak ditemukan atau tidak lengkap. Pasang ulang AI untuk memakainya lagi.' },
      });
  } else if (saved.status === 'not_installed' && onDisk === 0) {
    setState({ ...base, status: 'not_installed' });
  } else if (allVerified) {
    // Files are complete but initialization never finished (app closed or init failed).
    setState({
      ...base,
      status: 'error',
      error: saved.error ?? { code: 'init_failed', message: 'Penyiapan AI belum selesai. Ketuk "Coba lagi" untuk melanjutkan.' },
    });
  } else if (saved.status === 'error' && saved.error) {
    setState({ ...base, status: 'error', error: saved.error });
  } else {
    // Downloading/verifying when the app closed: resume from the part files.
    setState({ ...base, status: 'paused', pauseReason: 'interrupted' });
  }
  await persist();
}

// ---------------------------------------------------------------------------------------------
// Download
// ---------------------------------------------------------------------------------------------

let speedSample: { at: number; bytes: number } | null = null;

function onProgress(key: ModelFileKey, bytesInFile: number): void {
  if (state.status !== 'downloading' || state.currentFile !== key) return;
  let total = 0;
  for (const spec of MODEL_FILES) {
    if (spec.key === key) total += bytesInFile;
    else if (state.verified[spec.key]) total += spec.sizeBytes;
    else total += Math.max(0, BerwarnaNative.getFileSize(partPath(spec)));
  }
  const now = Date.now();
  let speed = state.bytesPerSecond;
  if (speedSample && now - speedSample.at >= 1000) {
    const instant = ((total - speedSample.bytes) * 1000) / (now - speedSample.at);
    speed = speed === null ? instant : speed * 0.7 + instant * 0.3;
    speedSample = { at: now, bytes: total };
  } else if (!speedSample) {
    speedSample = { at: now, bytes: total };
  }
  setState({ downloadedBytes: total, bytesPerSecond: speed });
}

class DownloadFailure extends Error {
  constructor(readonly event: DownloadFailedEvent) {
    super(event.message);
  }
}

async function downloadOnce(spec: ModelFileSpec): Promise<void> {
  // After a quick pause/resume the previous native writer may still be closing its file.
  for (let i = 0; i < 30 && BerwarnaNative.isDownloading(spec.key); i++) await sleep(100);
  return new Promise((resolve, reject) => {
    const finished = BerwarnaNative.addListener('onDownloadFinished', ({ id }) => {
      if (id !== spec.key) return;
      cleanup();
      resolve();
    });
    const failed = BerwarnaNative.addListener('onDownloadFailed', (event) => {
      if (event.id !== spec.key) return;
      cleanup();
      reject(new DownloadFailure(event));
    });
    const cleanup = () => {
      finished.remove();
      failed.remove();
    };
    try {
      BerwarnaNative.startDownload(spec.key, spec.url, partPath(spec), spec.sizeBytes);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function isOnline(): Promise<boolean> {
  try {
    const network = await Network.getNetworkStateAsync();
    return network.isConnected !== false && network.isInternetReachable !== false;
  } catch {
    return true;
  }
}

class FlowStopped extends Error {}

/** Downloads one file, retrying transient network failures with backoff. */
async function downloadWithRetry(spec: ModelFileSpec, myRun: number): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await downloadOnce(spec);
      return;
    } catch (error) {
      if (myRun !== runId) throw new FlowStopped();
      if (!(error instanceof DownloadFailure)) throw error;
      const { code } = error.event;
      if (code === 'cancelled') throw new FlowStopped();
      const transient = code === 'network' || code === 'incomplete' || code === 'range';
      if (!transient || attempt >= MAX_AUTO_RETRIES) throw error;
      setState({ detail: 'Koneksi terganggu. Mencoba menyambung lagi…', bytesPerSecond: null });
      await sleep([2000, 5000, 10000][attempt] ?? 10000);
      if (myRun !== runId) throw new FlowStopped();
      if (!(await isOnline())) throw error;
      setState({ detail: null });
    }
  }
}

async function verifyFile(spec: ModelFileSpec, path: string): Promise<boolean> {
  const hash = await BerwarnaNative.sha256File(path);
  return hash.toLowerCase() === spec.sha256;
}

function formatGb(bytes: number): string {
  return `${(bytes / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 2 })} GB`;
}

/** Starts or resumes the installation. Already-verified files are skipped. */
export async function startInstall(): Promise<void> {
  await initModelManager();
  if (flowRunning) return;
  if (state.status === 'ready') return;
  flowRunning = true;
  const myRun = ++runId;
  try {
    // Storage check before writing anything.
    const remaining = getRemainingDownloadBytes();
    const free = getFreeStorageBytes();
    if (remaining > 0 && free < remaining + STORAGE_HEADROOM_BYTES) {
      fail({
        code: 'no_space',
        message: `Ruang penyimpanan tidak cukup. Dibutuhkan sekitar ${formatGb(remaining + STORAGE_HEADROOM_BYTES)}, tersedia ${formatGb(free)}. Kosongkan sebagian ruang, lalu coba lagi.`,
      });
      return;
    }

    for (const spec of MODEL_FILES) {
      if (myRun !== runId) return;
      if (state.verified[spec.key]) continue;

      const target = finalPath(spec);
      // A final file without a verified flag (e.g. app closed right after the move): check it.
      if (BerwarnaNative.getFileSize(target) === spec.sizeBytes) {
        setState({ status: 'verifying', currentFile: spec.key, detail: null });
        if (await verifyFile(spec, target)) {
          setState({ verified: { ...state.verified, [spec.key]: true } });
          await persist();
          continue;
        }
        BerwarnaNative.deleteFile(target);
      } else if (BerwarnaNative.getFileSize(target) >= 0) {
        BerwarnaNative.deleteFile(target);
      }

      speedSample = null;
      setState({ status: 'downloading', currentFile: spec.key, pauseReason: null, error: null, detail: null, bytesPerSecond: null, downloadedBytes: bytesOnDisk() });
      await persist();
      await downloadWithRetry(spec, myRun);
      if (myRun !== runId) return;

      setState({ status: 'verifying', bytesPerSecond: null, detail: null });
      await persist();
      const part = partPath(spec);
      if (!(await verifyFile(spec, part))) {
        BerwarnaNative.deleteFile(part);
        setState({ downloadedBytes: bytesOnDisk() });
        fail({ code: 'checksum', message: 'File AI rusak atau tidak lengkap saat diunduh, jadi sudah dihapus. Ketuk "Coba lagi" untuk mengunduh ulang.' });
        return;
      }
      BerwarnaNative.moveFile(part, target);
      setState({ verified: { ...state.verified, [spec.key]: true } });
      await persist();
    }

    if (myRun !== runId) return;
    await initializeModel(myRun);
  } catch (error) {
    if (error instanceof FlowStopped || myRun !== runId) return;
    if (error instanceof DownloadFailure) {
      const { code, message } = error.event;
      setState({ downloadedBytes: bytesOnDisk() });
      if (code === 'no_space') {
        fail({ code: 'no_space', message: 'Penyimpanan penuh saat mengunduh. Kosongkan sebagian ruang, lalu coba lagi. Bagian yang sudah terunduh tetap disimpan.' });
      } else if (code === 'network' || code === 'incomplete' || code === 'range') {
        setState({ status: 'paused', pauseReason: 'network', bytesPerSecond: null, detail: null, error: { code: 'network', message: 'Koneksi internet terputus. Unduhan akan dilanjutkan dari posisi terakhir saat internet tersedia.' } });
        await persist();
      } else {
        fail({ code: 'download', message: `Unduhan gagal (${message}). Ketuk "Coba lagi" untuk melanjutkan.` });
      }
      return;
    }
    fail({ code: 'unknown', message: `Terjadi kesalahan: ${error instanceof Error ? error.message : String(error)}` });
  } finally {
    if (myRun === runId) flowRunning = false;
  }
}

function fail(error: ModelError): void {
  setState({ status: 'error', error, bytesPerSecond: null, detail: null, currentFile: null });
  void persist();
}

async function initializeModel(myRun: number): Promise<void> {
  setState({ status: 'initializing', currentFile: null, detail: 'Memuat model AI ke memori…', error: null });
  await persist();
  try {
    const report = await loadModel(getModelPaths());
    if (myRun !== runId) return;
    setState({ detail: 'Menguji AI dengan gambar contoh…' });
    const testPath = `${modelDir()}/selftest.png`;
    const imageUri = await BerwarnaNative.writeTestImage(testPath, '#D32F2F', 96);
    let test;
    try {
      test = await runSelfTest(imageUri);
    } finally {
      BerwarnaNative.deleteFile(testPath);
    }
    if (myRun !== runId) return;
    if (!test.ok) throw new Error('AI tidak memberikan jawaban pada uji gambar.');
    setState({
      status: 'ready',
      detail: null,
      installedAt: Date.now(),
      selfTest: { latencyMs: test.latencyMs, answer: test.answer, loadMs: report.loadMs },
      error: null,
    });
    await persist();
  } catch (error) {
    if (myRun !== runId) return;
    await releaseModel().catch(() => undefined);
    fail({
      code: 'init_failed',
      message: `AI berhasil diunduh, tetapi belum bisa dijalankan di perangkat ini (${error instanceof Error ? error.message : String(error)}). Pengenalan warna dasar tetap bisa dipakai.`,
    });
  }
}

/** Pauses the download. Partial data stays on disk and is resumed later. */
export async function pauseInstall(): Promise<void> {
  if (state.status !== 'downloading') return;
  runId++;
  flowRunning = false;
  for (const spec of MODEL_FILES) BerwarnaNative.cancelDownload(spec.key);
  setState({ status: 'paused', pauseReason: 'user', bytesPerSecond: null, detail: null, downloadedBytes: bytesOnDisk() });
  await persist();
}

/** Stops the install and deletes everything downloaded so far. */
export async function cancelInstall(): Promise<void> {
  runId++;
  flowRunning = false;
  for (const spec of MODEL_FILES) BerwarnaNative.cancelDownload(spec.key);
  await sleep(300); // let the native writer close the part file
  await releaseModel().catch(() => undefined);
  deleteAllModelFiles();
  setState({ ...initialState });
  await persist();
}

/** Deletes the model files. Profile, history and other settings are not touched. */
export async function removeModel(): Promise<void> {
  await cancelInstall();
}

export async function reinstallModel(): Promise<void> {
  await cancelInstall();
  await startInstall();
}

/** Short Indonesian status text for settings and the home screen. */
export function statusLabel(state: ModelState): string {
  const percent = state.totalBytes > 0 ? Math.floor((state.downloadedBytes / state.totalBytes) * 100) : 0;
  switch (state.status) {
    case 'ready':
      return 'Siap digunakan';
    case 'not_installed':
      return 'Belum dipasang';
    case 'downloading':
      return `Sedang diunduh (${percent}%)`;
    case 'paused':
      return `Unduhan dijeda (${percent}%)`;
    case 'verifying':
      return 'Sedang diperiksa';
    case 'initializing':
      return 'Sedang disiapkan';
    case 'error':
      return 'Belum bisa dipakai';
  }
}
