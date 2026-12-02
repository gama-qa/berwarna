import { type EventSubscription, requireNativeModule } from 'expo-modules-core';

export type DownloadFailureCode =
  | 'cancelled'
  | 'network'
  | 'no_space'
  | 'http'
  | 'range'
  | 'incomplete'
  | 'unknown';

export interface DownloadProgressEvent {
  id: string;
  bytes: number;
  /** Only on onDownloadFinished after startImport: SHA-256 computed while copying. */
  sha256?: string;
}

export interface DownloadFailedEvent {
  id: string;
  code: DownloadFailureCode;
  message: string;
  bytes: number;
}

export interface StorageInfo {
  freeBytes: number;
  totalBytes: number;
}

export interface DeviceInfo {
  totalMemoryBytes: number;
  availableMemoryBytes: number;
  lowMemory: boolean;
  isLowRamDevice: boolean;
  cpuCores: number;
  abis: string[];
  model: string;
  sdkInt: number;
}

export interface DecodedImage {
  width: number;
  height: number;
  /** Power-of-two subsampling applied while decoding (1 = full resolution). */
  subsample: number;
  /** Packed RGB bytes, base64. */
  data: string;
}

type Events = {
  onDownloadProgress: (event: DownloadProgressEvent) => void;
  onDownloadFinished: (event: DownloadProgressEvent) => void;
  onDownloadFailed: (event: DownloadFailedEvent) => void;
  onMemoryPressure: (event: { level: number }) => void;
};

interface BerwarnaNativeModule {
  getModelDirectory(): string;
  getObjectsDirectory(): string;
  getStorageInfo(): StorageInfo;
  getDeviceInfo(): DeviceInfo;
  getFileSize(path: string): number;
  deleteFile(path: string): boolean;
  moveFile(from: string, to: string): boolean;
  sha256File(path: string): Promise<string>;
  startDownload(id: string, url: string, partPath: string, expectedBytes: number): boolean;
  cancelDownload(id: string): boolean;
  isDownloading(id: string): boolean;
  listFiles(path: string): string[];
  startImport(id: string, sourceUri: string, partPath: string, expectedBytes: number): boolean;
  flattenOnWhite(path: string): Promise<void>;
  decodeImageRgb(uri: string, maxPixels: number): Promise<DecodedImage>;
  writeTestImage(path: string, hexColor: string, size: number): Promise<string>;
  addListener<K extends keyof Events>(event: K, listener: Events[K]): EventSubscription;
}

export const BerwarnaNative = requireNativeModule<BerwarnaNativeModule>('BerwarnaNative');
