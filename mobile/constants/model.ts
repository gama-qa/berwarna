/**
 * The on-device AI model. Values verified on 2026-12-01 against the Hugging Face API
 * (GET /api/models/Qwen/Qwen3-VL-2B-Instruct-GGUF/tree/main). Files are downloaded from a pinned
 * revision so the checksums below can never silently change.
 */
export const MODEL_REPO = 'Qwen/Qwen3-VL-2B-Instruct-GGUF';
export const MODEL_REVISION = '52d6c8ffea26cc873ac5ad116f8631268d7eb503';
export const MODEL_DISPLAY_NAME = 'Qwen3-VL 2B';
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

/** Conservative runtime settings (prompt ~650 tokens + image <=256 tokens + answer <=400). */
export const RUNTIME = {
  contextTokens: 2048,
  batchTokens: 512,
  imageMaxTokens: 256,
  imageMaxSide: 512,
  maxAnswerTokens: 400,
  temperature: 0.2,
  inferenceTimeoutMs: 150_000,
} as const;
