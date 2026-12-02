/**
 * On-device vision-language inference with llama.rn (llama.cpp) and Qwen3-VL 2B Instruct.
 *
 * - One context for the whole app, loaded lazily and reused between scans.
 * - Requests are serialized (never two inferences at once).
 * - Output is grammar-constrained to the JSON schema, then validated exactly like the old backend.
 * - Any failure returns a clearly labelled template (source: "fallback"); the measured color from
 *   the Color Engine is always kept.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { initLlama, type LlamaContext } from 'llama.rn';

import { MODEL_DISPLAY_NAME, RUNTIME } from '@/constants/model';
import {
  buildUserPrompt,
  fallbackTexts,
  mentionsMeasuredColor,
  outputSchemaFor,
  parseModelOutput,
  SYSTEM_PROMPT,
} from '@/services/explainText';
import { BerwarnaNative } from '@/modules/berwarna-native';
import type { ColorResult, ExplainResponse, ProfileType } from '@/types';

export interface ModelPaths {
  model: string;
  mmproj: string;
}

export interface LoadReport {
  loadMs: number;
  visionSupported: boolean;
  threads: number;
  systemInfo: string;
}

export interface SelfTestReport {
  ok: boolean;
  latencyMs: number;
  answer: string;
  promptTokens: number;
  predictedTokens: number;
}

export class LocalAiError extends Error {
  constructor(
    message: string,
    readonly code: 'load_failed' | 'vision_unavailable' | 'not_loaded' | 'timeout' | 'inference_failed',
  ) {
    super(message);
    this.name = 'LocalAiError';
  }
}

let context: LlamaContext | null = null;
let loadedPaths: ModelPaths | null = null;
let loading: Promise<LoadReport> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let busy = false;

/** Runs tasks one at a time, in order. */
function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    busy = true;
    try {
      return await task();
    } finally {
      busy = false;
    }
  });
  queue = run.catch(() => undefined);
  return run;
}

function pickThreads(): number {
  try {
    const cores = BerwarnaNative.getDeviceInfo().cpuCores;
    // Phones have a few big cores; using every core usually makes llama.cpp slower.
    return cores >= 8 ? 4 : Math.max(2, cores - 2);
  } catch {
    return 4;
  }
}

export function isModelLoaded(): boolean {
  return context !== null;
}

export function isInferenceBusy(): boolean {
  return busy;
}

/** Loads the language model and the vision projector, reusing an already-loaded context. */
export function loadModel(paths: ModelPaths): Promise<LoadReport> {
  if (context && loadedPaths?.model === paths.model && loadedPaths.mmproj === paths.mmproj) {
    return Promise.resolve({ loadMs: 0, visionSupported: true, threads: 0, systemInfo: 'cached' });
  }
  if (loading) return loading;
  loading = exclusive(async () => {
    const started = Date.now();
    await releaseInternal();
    const threads = pickThreads();
    let ctx: LlamaContext;
    try {
      ctx = await initLlama({
        model: paths.model,
        n_ctx: RUNTIME.contextTokens,
        n_batch: RUNTIME.batchTokens,
        n_ubatch: RUNTIME.batchTokens,
        n_threads: threads,
        n_gpu_layers: 0, // CPU only: the most compatible option across Android devices
        no_gpu_devices: true,
        use_mmap: true,
        use_mlock: false,
        ctx_shift: false, // required for multimodal prompts
        n_parallel: 1,
      });
    } catch (error) {
      throw new LocalAiError(`Model gagal dimuat: ${errorText(error)}`, 'load_failed');
    }
    try {
      const ok = await ctx.initMultimodal({
        path: paths.mmproj,
        use_gpu: false,
        image_max_tokens: RUNTIME.imageMaxTokens,
      });
      const support = ok ? await ctx.getMultimodalSupport() : { vision: false, audio: false };
      if (!ok || !support.vision) {
        throw new LocalAiError('Modul penglihatan AI tidak dapat diaktifkan di perangkat ini.', 'vision_unavailable');
      }
    } catch (error) {
      await ctx.release().catch(() => undefined);
      if (error instanceof LocalAiError) throw error;
      throw new LocalAiError(`Modul penglihatan AI gagal dimuat: ${errorText(error)}`, 'vision_unavailable');
    }
    context = ctx;
    loadedPaths = paths;
    const systemInfo = (ctx as unknown as { systemInfo?: string }).systemInfo ?? '';
    return { loadMs: Date.now() - started, visionSupported: true, threads, systemInfo };
  }).finally(() => {
    loading = null;
  });
  return loading;
}

async function releaseInternal(): Promise<void> {
  const ctx = context;
  context = null;
  loadedPaths = null;
  if (ctx) {
    await ctx.releaseMultimodal().catch(() => undefined);
    await ctx.release().catch(() => undefined);
  }
}

/** Frees the model's memory. Waits for a running inference to finish first. */
export function releaseModel(): Promise<void> {
  return exclusive(releaseInternal);
}

/** Releases the model only when nothing is running (used on memory pressure). */
export async function releaseIfIdle(): Promise<boolean> {
  if (busy || loading || !context) return false;
  await releaseModel();
  return true;
}

async function completeWithTimeout(
  ctx: LlamaContext,
  params: Parameters<LlamaContext['completion']>[0],
  timeoutMs: number = RUNTIME.inferenceTimeoutMs,
) {
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void ctx.stopCompletion();
  }, timeoutMs);
  try {
    const result = await ctx.completion(params);
    if (timedOut || result.interrupted) throw new LocalAiError('Analisis AI melebihi batas waktu.', 'timeout');
    return result;
  } finally {
    clearTimeout(timer);
  }
}

/** Tiny multimodal check after installation: the model must read an image and answer. */
export function runSelfTest(imageUri: string): Promise<SelfTestReport> {
  return exclusive(async () => {
    const ctx = context;
    if (!ctx) throw new LocalAiError('Model belum dimuat.', 'not_loaded');
    const started = Date.now();
    const result = await completeWithTimeout(ctx, {
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: imageUri } },
            { type: 'text', text: 'Apa warna utama gambar ini? Jawab dengan satu kata dalam bahasa Indonesia.' },
          ],
        },
      ],
      n_predict: 12,
      temperature: 0,
      jinja: true,
    });
    logTimings('self-test', result.timings);
    const answer = (result.content || result.text || '').trim();
    return {
      ok: answer.length > 0 && result.tokens_predicted > 0,
      latencyMs: Date.now() - started,
      answer,
      promptTokens: result.timings?.prompt_n ?? result.tokens_evaluated,
      predictedTokens: result.tokens_predicted,
    };
  });
}

async function prepareImage(uri: string): Promise<string> {
  const rendered = await ImageManipulator.manipulate(uri)
    .resize({ width: RUNTIME.imageMaxSide, height: null })
    .renderAsync();
  const saved = await rendered.saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
  if (saved.width > RUNTIME.imageMaxSide || saved.height > RUNTIME.imageMaxSide) {
    // Portrait photo: fit the longer (vertical) side instead.
    const again = await ImageManipulator.manipulate(uri)
      .resize({ width: null, height: RUNTIME.imageMaxSide })
      .renderAsync();
    BerwarnaNative.deleteFile(uriToPath(saved.uri));
    return (await again.saveAsync({ compress: 0.85, format: SaveFormat.JPEG })).uri;
  }
  return saved.uri;
}

/** Development builds only: llama.cpp timing breakdown in the Metro log, to compare models honestly. */
function logTimings(label: string, timings: unknown): void {
  if (!__DEV__ || !timings) return;
  const t = timings as { prompt_n?: number; prompt_ms?: number; predicted_n?: number; predicted_ms?: number };
  console.log(
    `[localAi] ${label}: prompt ${t.prompt_n} tok in ${Math.round(t.prompt_ms ?? 0)} ms, ` +
      `answer ${t.predicted_n} tok in ${Math.round(t.predicted_ms ?? 0)} ms`,
  );
}

function uriToPath(uri: string): string {
  return decodeURIComponent(uri.replace(/^file:\/\//, ''));
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function fallbackResponse(color: ColorResult, profile: ProfileType, reason: string, startedAt: number): ExplainResponse {
  const texts = fallbackTexts(color, profile);
  return {
    source: 'fallback',
    model: null,
    object_name: null,
    explanation: texts.explanation,
    personalized_note: texts.personalizedNote,
    recommendation: texts.recommendation,
    fallback_reason: reason,
    color,
    latency_ms: Date.now() - startedAt,
  };
}

/**
 * Explains an already-measured color with the local model. Never throws: on any problem it
 * returns the deterministic template with `source: "fallback"` and the reason.
 */
export async function explainWithModel(
  paths: ModelPaths,
  photoUri: string,
  color: ColorResult,
  profile: ProfileType,
  difficultWith: string[] = [],
): Promise<ExplainResponse> {
  const started = Date.now();
  let imageUri: string | null = null;
  try {
    await loadModel(paths);
    imageUri = await prepareImage(photoUri);
    const preparedUri = imageUri;
    const result = await exclusive(async () => {
      const ctx = context;
      if (!ctx) throw new LocalAiError('Model belum dimuat.', 'not_loaded');
      return completeWithTimeout(ctx, {
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: preparedUri } },
              { type: 'text', text: buildUserPrompt(color, profile, difficultWith) },
            ],
          },
        ],
        n_predict: RUNTIME.maxAnswerTokens,
        temperature: RUNTIME.temperature,
        jinja: true,
        response_format: { type: 'json_schema', json_schema: { strict: true, schema: outputSchemaFor(color, profile, difficultWith) } },
      });
    });

    logTimings('explain', result.timings);
    if (__DEV__) console.log(`[localAi] raw answer: ${result.content || result.text}`);

    let output;
    try {
      output = parseModelOutput(result.content || result.text);
    } catch {
      return fallbackResponse(color, profile, 'Respons AI tidak valid.', started);
    }
    if (!mentionsMeasuredColor(output, color)) {
      // The model ignored or contradicted the measured color: do not show its text.
      return fallbackResponse(color, profile, 'Respons AI tidak sesuai dengan warna terukur.', started);
    }

    let recommendation = output.recommendation;
    if (color.quality.level === 'good') recommendation = null;
    else if (!recommendation) recommendation = fallbackTexts(color, profile).recommendation;

    return {
      source: 'ai',
      model: MODEL_DISPLAY_NAME,
      object_name: output.object_name,
      explanation: output.explanation,
      personalized_note: profile === 'normal' && difficultWith.length === 0 ? null : output.personalized_note,
      recommendation,
      fallback_reason: null,
      color,
      latency_ms: Date.now() - started,
    };
  } catch (error) {
    const reason =
      error instanceof LocalAiError
        ? error.message
        : `AI di perangkat gagal memproses gambar (${errorText(error)}).`;
    return fallbackResponse(color, profile, reason, started);
  } finally {
    // The resized copy is only needed for this inference; never keep images.
    if (imageUri) BerwarnaNative.deleteFile(uriToPath(imageUri));
  }
}

export interface LiveCompletionOptions {
  system: string;
  text: string;
  /** A photo of the scene (file URI); resized to the model's image size and deleted again. Omit for a text-only request. */
  imageUri?: string | null;
  schema: object;
  maxTokens: number;
  timeoutMs?: number;
}

export interface LiveCompletion {
  content: string;
  latencyMs: number;
  promptTokens: number;
  predictedTokens: number;
}

/**
 * One grammar-constrained completion for Live Scan's AI insight and follow-ups (Phase 3F). Same context, queue,
 * image preparation and timeout handling as the capture explanation; it never retries and never invents text: on any
 * problem it throws a LocalAiError and the caller shows its deterministic fallback.
 */
export async function runLiveCompletion(paths: ModelPaths, options: LiveCompletionOptions): Promise<LiveCompletion> {
  const started = Date.now();
  let imageUri: string | null = null;
  try {
    await loadModel(paths);
    if (options.imageUri) imageUri = await prepareImage(options.imageUri);
    const prepared = imageUri;
    const result = await exclusive(async () => {
      const ctx = context;
      if (!ctx) throw new LocalAiError('Model belum dimuat.', 'not_loaded');
      return completeWithTimeout(
        ctx,
        {
          messages: [
            { role: 'system', content: options.system },
            {
              role: 'user',
              content: prepared
                ? [
                    { type: 'image_url', image_url: { url: prepared } },
                    { type: 'text', text: options.text },
                  ]
                : options.text,
            },
          ],
          n_predict: options.maxTokens,
          temperature: RUNTIME.temperature,
          jinja: true,
          response_format: { type: 'json_schema', json_schema: { strict: true, schema: options.schema } },
        },
        options.timeoutMs ?? RUNTIME.liveTimeoutMs,
      );
    });
    logTimings('live', result.timings);
    return {
      content: result.content || result.text || '',
      latencyMs: Date.now() - started,
      promptTokens: result.timings?.prompt_n ?? result.tokens_evaluated,
      predictedTokens: result.tokens_predicted,
    };
  } catch (error) {
    if (error instanceof LocalAiError) throw error;
    throw new LocalAiError(`AI di perangkat gagal memproses (${errorText(error)}).`, 'inference_failed');
  } finally {
    if (imageUri) BerwarnaNative.deleteFile(uriToPath(imageUri));
  }
}

/** Stops the running generation (the request that was running is discarded by its caller as stale). */
export function cancelInference(): void {
  if (context && busy) void context.stopCompletion();
}
