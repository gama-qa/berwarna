/** Pure rules for where the AI runs (laptop first, phone second). Tested in tests/aiSourceCore.test.ts. */
export type AiSource = 'laptop' | 'local' | 'none';

export const DEFAULT_SERVER_URL = 'http://192.168.1.7:8000';
const DEFAULT_PORT = 8000;

/** "192.168.1.7" -> "http://192.168.1.7:8000". Returns null when it isn't a plausible address. */
export function normalizeServerUrl(input: string): string | null {
  const match = /^(?:(https?):\/\/)?([A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?)(?::(\d{1,5}))?\/*$/i.exec(input.trim());
  if (!match) return null;
  const port = match[4] ? Number(match[4]) : DEFAULT_PORT;
  if (port < 1 || port > 65535) return null;
  return `${(match[1] ?? 'http').toLowerCase()}://${match[2]}:${port}`;
}

/**
 * laptop reachable and ready -> laptop; else a ready local model -> local; else, unless the model is being
 * installed or the user already said "later", ask once (only when the caller may show the dialog).
 */
export function chooseSource(a: { laptop: boolean; local: boolean; installing: boolean; declined: boolean; ask: boolean }): AiSource | 'ask' {
  if (a.laptop) return 'laptop';
  if (a.local) return 'local';
  if (a.installing || a.declined || !a.ask) return 'none';
  return 'ask';
}

export interface LaptopStatus {
  reachable: boolean;
  ready: boolean | null;
  visionSupported: boolean | null;
  model: string | null;
  detail: string | null;
  failure: 'timeout' | 'network' | 'invalid-response' | null;
  checkedAt: number;
  latencyMs: number | null;
}

/** Verify Berwarna's existing health contract without uploading personal data or starting inference. */
export async function checkLaptopHealth(
  url: string,
  checkAi: boolean,
  request: typeof fetch = fetch,
  timeoutMs = 2500,
): Promise<LaptopStatus> {
  const controller = new AbortController();
  const started = performance.now();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const failed = (failure: NonNullable<LaptopStatus['failure']>): LaptopStatus => ({
    reachable: false, ready: null, visionSupported: null, model: null, detail: null, failure, checkedAt: Date.now(), latencyMs: null,
  });
  try {
    const res = await request(`${url}/health?check_ai=${checkAi}`, { signal: controller.signal, redirect: 'error' });
    if (!res.ok) return failed('invalid-response');
    const body = await res.json().catch(() => null);
    if (controller.signal.aborted) return failed('timeout');
    if (body?.status !== 'ok' || body.color_engine !== 'ok' || !Number.isInteger(body.reference_colors) || body.reference_colors < 1) {
      return failed('invalid-response');
    }
    return {
      reachable: true,
      ready: checkAi && typeof body.ai?.ready === 'boolean' ? body.ai.ready : null,
      visionSupported: checkAi && typeof body.ai?.vision_supported === 'boolean' ? body.ai.vision_supported : null,
      model: checkAi && typeof body.ai?.model === 'string' ? body.ai.model : null,
      detail: checkAi && typeof body.ai?.detail === 'string' ? body.ai.detail : null,
      failure: null,
      checkedAt: Date.now(),
      latencyMs: Math.round(performance.now() - started),
    };
  } catch {
    return failed(controller.signal.aborted ? 'timeout' : 'network');
  } finally {
    clearTimeout(timer);
  }
}

/** Keep basic reachability and its round trip even when the backend cannot report model readiness. */
export async function checkLaptopConnection(url: string, request: typeof fetch = fetch): Promise<LaptopStatus> {
  const health = await checkLaptopHealth(url, false, request);
  if (!health.reachable) return health;
  const ai = await checkLaptopHealth(url, true, request);
  // Ollama's model can be installed while the backend has yet to verify its vision capability.
  const ready = ai.ready === true && ai.visionSupported !== true ? null : ai.ready;
  return { ...health, ready, visionSupported: ai.visionSupported, model: ai.model, detail: ai.detail };
}

export function laptopStatusLabel(status: LaptopStatus | null): string {
  if (!status) return 'Belum diperiksa';
  if (status.failure === 'timeout') return 'Waktu pemeriksaan habis';
  if (status.failure === 'invalid-response') return 'Respons server tidak cocok';
  if (!status.reachable) return 'Server tidak dapat dijangkau';
  if (status.ready === false) return 'Terhubung · model AI belum siap';
  if (status.ready === null) return 'Terhubung · kesiapan AI belum terverifikasi';
  return 'Terhubung · model AI siap';
}
