/**
 * The on-device AI model. Values verified on 2026-12-01 against the Hugging Face API
 * (GET /api/models/Qwen/Qwen3-VL-2B-Instruct-GGUF/tree/main). Files are downloaded from a pinned
 * revision so the checksums below can never silently change.
 */
export const MODEL_REPO = 'Qwen/Qwen3-VL-2B-Instruct-GGUF';
export const MODEL_REVISION = '52d6c8ffea26cc873ac5ad116f8631268d7eb503';
export const MODEL_DISPLAY_NAME = 'Qwen3-VL 2B';
export const MODEL_FULL_NAME = 'Qwen3-VL 2B Instruct (GGUF Q4_K_M + modul penglihatan Q8_0)';
export const MODEL_PUBLISHER = 'Qwen (Alibaba Cloud)';
export const MODEL_LICENSE = 'Apache-2.0';

export type ModelFileKey = 'model' | 'mmproj';

export interface ModelFileSpec {
  key: ModelFileKey;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  url: string;
}

const resolveUrl = (fileName: string) =>
  `https://huggingface.co/${MODEL_REPO}/resolve/${MODEL_REVISION}/${fileName}`;

export const MODEL_FILES: readonly ModelFileSpec[] = [
  {
    key: 'model',
    fileName: 'Qwen3VL-2B-Instruct-Q4_K_M.gguf',
    sizeBytes: 1_107_409_952,
    sha256: '089d75c52f4b7ffc56ba998ffc50aae89fcafc755f9e7208aacca281dca6c2ae',
    url: resolveUrl('Qwen3VL-2B-Instruct-Q4_K_M.gguf'),
  },
  {
    key: 'mmproj',
    fileName: 'mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf',
    sizeBytes: 445_053_216,
    sha256: 'f9a68fabba69c3b81e153367b2c7521030b0fa8bb0de400c9599c8e6725f9c82',
    url: resolveUrl('mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf'),
  },
];

export const MODEL_TOTAL_BYTES = MODEL_FILES.reduce((sum, file) => sum + file.sizeBytes, 0);

/** Extra free space kept on top of the download, so the phone isn't filled to the brim. */
export const STORAGE_HEADROOM_BYTES = 300 * 1024 * 1024;

/** Below this much RAM the model is very likely to fail to load; we warn before installing. */
export const MIN_RECOMMENDED_RAM_BYTES = 4 * 1024 ** 3;

/**
 * Runtime settings, tuned for speed on phone CPUs (measured on the emulator, see docs/TEST_REPORT.md):
 * - photo resized to 384 px on the long side and at most 128 image tokens (Qwen3-VL: one token per
 *   32x32 px, so ~108 tokens). Enough to name an everyday object; the color itself is measured by
 *   the Color Engine at full resolution, not by the AI.
 * - prompt: ~470 static system tokens (cached between scans) + ~110 image + ~110 fact tokens.
 * - answer: typically 60-150 tokens; 300 is only a safety cap.
 */
export const RUNTIME = {
  contextTokens: 2048,
  batchTokens: 512,
  imageMaxTokens: 128,
  imageMaxSide: 384,
  maxAnswerTokens: 300,
  temperature: 0.2,
  inferenceTimeoutMs: 150_000,
  // Live Scan AI insight (Phase 3F): shorter limits than a capture explanation, the user waits next to a live camera.
  liveInsightTokens: 300,
  followUpTokens: 150,
  liveTimeoutMs: 100_000,
  /** Pindai Objek (Phase 3I.4): one object answer per capture. */
  objectTokens: 500,
} as const;
