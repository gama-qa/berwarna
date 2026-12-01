import { getServerUrlOverride } from '@/services/storage';
import type {
  CapturedPhoto,
  ExplainResponse,
  HealthResponse,
  ProfileType,
  ScanResponse,
} from '@/types';

const ENV_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL ?? '';

const SCAN_TIMEOUT_MS = 20_000;
// Local CPU inference can be slow; the backend itself gives up after OLLAMA_TIMEOUT_SECONDS.
const EXPLAIN_TIMEOUT_MS = 150_000;
const HEALTH_TIMEOUT_MS = 6_000;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function normalizeBaseUrl(raw: string): string {
  let url = raw.trim();
  if (url && !/^https?:\/\//i.test(url)) url = `http://${url}`;
  return url.replace(/\/+$/, '');
}

export async function getBaseUrl(): Promise<string> {
  const override = await getServerUrlOverride();
  return normalizeBaseUrl(override || ENV_BASE_URL);
}

export function getDefaultBaseUrl(): string {
  return normalizeBaseUrl(ENV_BASE_URL);
}

async function request<T>(path: string, init: RequestInit, timeoutMs: number, signal?: AbortSignal): Promise<T> {
  const baseUrl = await getBaseUrl();
  if (!baseUrl) {
    throw new ApiError(
      'Alamat server belum diatur. Isi EXPO_PUBLIC_API_BASE_URL atau ubah alamat server di beranda.',
      'no_base_url',
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, { ...init, signal: controller.signal });
  } catch {
    if (signal?.aborted) throw new ApiError('Permintaan dibatalkan.', 'aborted');
    if (controller.signal.aborted) {
      throw new ApiError('Server terlalu lama merespons. Coba lagi.', 'timeout');
    }
    throw new ApiError(
      'Tidak dapat terhubung ke server Berwarna. Pastikan laptop dan ponsel memakai Wi-Fi yang sama dan server sudah berjalan.',
      'network',
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    const error = (body as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(error?.message ?? `Server mengembalikan kesalahan (${response.status}).`, error?.code ?? 'http_error');
  }
  if (body === null) throw new ApiError('Respons server tidak valid.', 'invalid_response');
  return body as T;
}

function photoForm(photo: CapturedPhoto, profile: ProfileType): FormData {
  const form = new FormData();
  // React Native's FormData accepts a { uri, name, type } file descriptor.
  form.append('image', { uri: photo.uri, name: 'scan.jpg', type: 'image/jpeg' } as unknown as Blob);
  form.append('profile_type', profile);
  form.append('region_of_interest', JSON.stringify(photo.roi));
  return form;
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return request<HealthResponse>('/health', { method: 'GET' }, HEALTH_TIMEOUT_MS, signal);
}

export function scanColor(photo: CapturedPhoto, profile: ProfileType, signal?: AbortSignal): Promise<ScanResponse> {
  return request<ScanResponse>('/v1/colors/scan', { method: 'POST', body: photoForm(photo, profile) }, SCAN_TIMEOUT_MS, signal);
}

export function explainColor(photo: CapturedPhoto, profile: ProfileType, signal?: AbortSignal): Promise<ExplainResponse> {
  return request<ExplainResponse>('/v1/ai/explain', { method: 'POST', body: photoForm(photo, profile) }, EXPLAIN_TIMEOUT_MS, signal);
}
