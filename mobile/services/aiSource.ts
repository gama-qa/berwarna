/**
 * Where the AI runs. Default: the laptop's backend (POST /v1/ai/complete) on the same network. When the laptop
 * can't be reached and no local model is installed, the app asks once (components/AiSourceModal.tsx) before
 * downloading the on-device model. Every AI request goes through runCompletion(); callers never pick a source.
 * Color measurement never depends on any of this: it always runs on the phone.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useCallback, useSyncExternalStore } from 'react';

import { RUNTIME } from '@/constants/model';
import { BerwarnaNative } from '@/modules/berwarna-native';
import {
  checkLaptopConnection,
  checkLaptopHealth,
  chooseSource,
  DEFAULT_SERVER_URL,
  normalizeServerUrl,
  type AiSource,
  type LaptopStatus,
} from '@/services/aiSourceCore';
import {
  cancelInference,
  LocalAiError,
  prepareImage,
  runLiveCompletion,
  type LiveCompletion,
  type LiveCompletionOptions,
} from '@/services/localAi';
import { getModelPaths, getModelState } from '@/services/modelManager';

export { type AiSource } from '@/services/aiSourceCore';

const KEY = 'berwarna.aiServer.v1';
const KNOWN_GOOD_MS = 20_000; // a working source is reused without probing
const KNOWN_DOWN_MS = 30_000; // an unreachable laptop is not re-probed on every request
const DECLINE_MS = 10 * 60_000; // "Nanti saja" silences the dialog for a while

let serverUrl: string | null = null;
let serverUrlRead: Promise<string> | null = null;
let good: { source: 'laptop' | 'local'; at: number } | null = null;
let downUntil = 0;
let declinedUntil = 0;
let remoteAbort: AbortController | null = null;
let lastLaptopError: string | null = null;

/** Why the last request to the laptop failed, or null. */
export const getLastLaptopError = () => lastLaptopError;

export async function getServerUrl(): Promise<string> {
  if (serverUrl !== null) return serverUrl;
  serverUrlRead ??= AsyncStorage.getItem(KEY)
    .catch(() => null)
    .then((stored) => (serverUrl ??= (stored && normalizeServerUrl(stored)) || DEFAULT_SERVER_URL))
    .finally(() => { serverUrlRead = null; });
  return serverUrlRead;
}

/** Persist a verified demo endpoint, or restore the built-in default. */
async function storeServerUrl(url: string): Promise<void> {
  await AsyncStorage.setItem(KEY, url);
  if (serverUrl === url) return;
  serverUrl = url;
  lastLaptopError = null;
  laptopCheck = null;
  publishLaptopStatus(INITIAL_LAPTOP_STATUS);
  forgetAiSource();
}

export async function setServerUrl(input: string): Promise<boolean> {
  const url = normalizeServerUrl(input);
  if (!url || !(await checkLaptopHealth(url, false)).reachable) return false;
  await storeServerUrl(url);
  return true;
}

export const resetServerUrl = () => storeServerUrl(DEFAULT_SERVER_URL);

/** Forget cached results (new address, "Coba lagi", a request that just failed). */
export function forgetAiSource(): void {
  good = null;
  downUntil = 0;
}

// --- the confirmation dialog (rendered by components/AiSourceModal.tsx) ---
export type AskAnswer = 'download' | 'retry' | 'later';
let asker: (() => Promise<AskAnswer>) | null = null;
let pendingAsk: Promise<AskAnswer> | null = null;

export function registerAiAsker(fn: () => Promise<AskAnswer>): () => void {
  asker = fn;
  return () => {
    if (asker === fn) asker = null;
  };
}

function ask(): Promise<AskAnswer> {
  pendingAsk ??= (asker ? asker() : Promise.resolve<AskAnswer>('later')).finally(() => {
    pendingAsk = null;
  });
  return pendingAsk;
}

const isInstalling = () => ['downloading', 'verifying', 'initializing'].includes(getModelState().status);

/**
 * Which AI to use right now. With `allowAsk` (a user action such as opening a result or tapping "Analisis AI")
 * it may show the download dialog; without it (follow-ups, retries) it never does.
 */
export async function resolveAiSource(allowAsk = true): Promise<AiSource> {
  const now = Date.now();
  if (good && now - good.at < KNOWN_GOOD_MS) return good.source;
  const laptop = now >= downUntil && (await checkLaptopHealth(await getServerUrl(), true)).ready === true;
  if (!laptop) downUntil = Date.now() + KNOWN_DOWN_MS;
  const choice = chooseSource({
    laptop,
    local: getModelState().status === 'ready',
    installing: isInstalling(),
    declined: Date.now() < declinedUntil,
    ask: allowAsk,
  });
  if (choice === 'laptop' || choice === 'local') {
    good = { source: choice, at: Date.now() };
    return choice;
  }
  if (choice === 'none') return 'none';
  const answer = await ask();
  if (answer === 'retry') {
    forgetAiSource();
    return resolveAiSource(true);
  }
  if (answer === 'later') declinedUntil = Date.now() + DECLINE_MS;
  return 'none'; // 'download' started the install; this request continues without AI
}

/** The reason shown next to the template text when no AI could be used. */
export function noAiReason(): string {
  return isInstalling() ? 'AI di ponsel sedang dipasang' : 'AI di laptop tidak terjangkau dan AI di ponsel belum dipasang';
}

/**
 * Multipart upload with React Native's XMLHttpRequest: Expo's global fetch only accepts Blob/File parts, not the
 * {uri, name, type} file parts React Native's FormData uses for a photo on disk.
 */
function postForm(url: string, form: FormData, signal: AbortSignal): Promise<{ ok: boolean; body: unknown }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // not JSON: the caller treats it as a failure
      }
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, body });
    };
    xhr.onerror = () => reject(new Error('koneksi gagal'));
    xhr.onabort = () => reject(new Error('dibatalkan'));
    signal.addEventListener('abort', () => xhr.abort());
    xhr.send(form);
  });
}

async function remoteCompletion(o: LiveCompletionOptions): Promise<LiveCompletion> {
  const started = Date.now();
  const controller = new AbortController();
  remoteAbort = controller;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, o.timeoutMs ?? RUNTIME.liveTimeoutMs);
  let prepared: string | null = null;
  try {
    if (o.imageUri) prepared = await prepareImage(o.imageUri);
    const form = new FormData();
    form.append('system', o.system);
    form.append('text', o.text);
    form.append('schema', JSON.stringify(o.schema));
    form.append('max_tokens', String(o.maxTokens));
    if (prepared) form.append('image', { uri: prepared, name: 'scene.jpg', type: 'image/jpeg' } as unknown as Blob);
    const res = await postForm(`${await getServerUrl()}/v1/ai/complete`, form, controller.signal);
    const body = res.body as { content?: string; model?: string; error?: { message?: string } } | null;
    if (!res.ok || typeof body?.content !== 'string') {
      throw new LocalAiError(body?.error?.message ?? 'AI di laptop gagal memproses.', 'inference_failed');
    }
    return { content: body.content, latencyMs: Date.now() - started, promptTokens: 0, predictedTokens: 0, via: 'laptop', model: body.model };
  } catch (error) {
    if (error instanceof LocalAiError) throw error;
    const detail = error instanceof Error ? error.message : String(error);
    throw timedOut
      ? new LocalAiError('Analisis AI di laptop melebihi batas waktu.', 'timeout')
      : new LocalAiError(`AI di laptop tidak terjangkau (${detail.slice(0, 120)}).`, 'inference_failed');
  } finally {
    clearTimeout(timer);
    if (remoteAbort === controller) remoteAbort = null;
    if (prepared) BerwarnaNative.deleteFile(decodeURIComponent(prepared.replace(/^file:\/\//, '')));
  }
}

/** The one door to the model. Laptop first; if it fails and the phone has the model, the phone answers instead. */
export async function runCompletion(o: LiveCompletionOptions): Promise<LiveCompletion> {
  const source = await resolveAiSource(false);
  if (source === 'laptop') {
    try {
      const done = await remoteCompletion(o);
      lastLaptopError = null;
      return done;
    } catch (error) {
      lastLaptopError = error instanceof Error ? error.message : String(error);
      forgetAiSource();
      if (getModelState().status !== 'ready') throw error;
    }
  }
  if (source === 'none' && getModelState().status !== 'ready') throw new LocalAiError('AI belum tersedia.', 'not_loaded');
  return { ...(await runLiveCompletion(getModelPaths(), o)), via: 'local' };
}

/** Stops whatever is running, on the laptop request or the phone's model. */
export function cancelAi(): void {
  remoteAbort?.abort();
  cancelInference();
}

const INITIAL_LAPTOP_STATUS = { status: null as LaptopStatus | null, checking: false, lastSuccessAt: null as number | null };
let laptopStatus = INITIAL_LAPTOP_STATUS;
let laptopCheck: Promise<void> | null = null;
const laptopListeners = new Set<() => void>();

function publishLaptopStatus(next: typeof laptopStatus) {
  laptopStatus = next;
  laptopListeners.forEach((listener) => listener());
}

function subscribeLaptopStatus(listener: () => void) {
  laptopListeners.add(listener);
  return () => laptopListeners.delete(listener);
}

const getLaptopStatus = () => laptopStatus;

function refreshLaptopStatus() {
  if (laptopCheck) return;
  publishLaptopStatus({ ...laptopStatus, checking: true });
  const check = getServerUrl().then(checkLaptopConnection).then((status) => {
    if (laptopCheck !== check) return;
    laptopCheck = null;
    forgetAiSource();
    publishLaptopStatus({
      status,
      checking: false,
      lastSuccessAt: status.reachable ? status.checkedAt : laptopStatus.lastSuccessAt,
    });
  });
  laptopCheck = check;
}

/** Share the latest check between screens. Only Home opts into a check on focus. */
export function useLaptopStatus(checkOnFocus = false) {
  const snapshot = useSyncExternalStore(subscribeLaptopStatus, getLaptopStatus, getLaptopStatus);
  useFocusEffect(useCallback(() => {
    if (checkOnFocus) refreshLaptopStatus();
  }, [checkOnFocus]));
  return { ...snapshot, refresh: refreshLaptopStatus };
}
