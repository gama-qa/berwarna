/** Pure helpers for model files (no native code, so they are unit-tested in Node). */
import type { ModelFileKey, ModelFileSpec } from '../constants/model.ts';

/** A file chosen in the system file picker. */
export interface PickedFile {
  uri: string;
  name: string;
  size: number | null;
}

/**
 * Matches picked files to the expected model files: by exact file name first, then by exact size
 * (the picker may show a renamed copy such as "Qwen3VL-2B-Instruct-Q4_K_M (1).gguf"). Each picked file is
 * used at most once. The SHA-256 check afterwards decides whether a match is really the right file.
 */
export function matchPickedFiles(
  files: readonly PickedFile[],
  specs: readonly Pick<ModelFileSpec, 'key' | 'fileName' | 'sizeBytes'>[],
): Partial<Record<ModelFileKey, PickedFile>> {
  const result: Partial<Record<ModelFileKey, PickedFile>> = {};
  const used = new Set<PickedFile>();
  for (const spec of specs) {
    const byName = files.find((file) => !used.has(file) && file.name === spec.fileName);
    if (byName) {
      result[spec.key] = byName;
      used.add(byName);
    }
  }
  for (const spec of specs) {
    if (result[spec.key]) continue;
    const bySize = files.find((file) => !used.has(file) && file.size === spec.sizeBytes);
    if (bySize) {
      result[spec.key] = bySize;
      used.add(bySize);
    }
  }
  return result;
}
