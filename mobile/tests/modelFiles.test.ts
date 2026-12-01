/** Unit tests for matching picked files to the model files ("Pasang dari file di ponsel"). */
import assert from 'node:assert/strict';
import test from 'node:test';

import { MODEL_FILES } from '../constants/model.ts';
import { matchPickedFiles, type PickedFile } from '../services/modelFiles.ts';

const [model, mmproj] = [MODEL_FILES[0]!, MODEL_FILES[1]!];
const file = (name: string, size: number | null): PickedFile => ({ uri: `content://x/${name}`, name, size });

test('matches both files by exact name', () => {
  const picked = [file(mmproj.fileName, mmproj.sizeBytes), file(model.fileName, model.sizeBytes)];
  const result = matchPickedFiles(picked, MODEL_FILES);
  assert.equal(result.model, picked[1]);
  assert.equal(result.mmproj, picked[0]);
});

test('falls back to exact size for renamed copies', () => {
  const picked = [file('model (1).gguf', model.sizeBytes), file('vision.gguf', mmproj.sizeBytes)];
  const result = matchPickedFiles(picked, MODEL_FILES);
  assert.equal(result.model?.name, 'model (1).gguf');
  assert.equal(result.mmproj?.name, 'vision.gguf');
});

test('ignores unrelated files and never uses one file twice', () => {
  const picked = [file('foto.jpg', 12345), file(model.fileName, model.sizeBytes)];
  const result = matchPickedFiles(picked, MODEL_FILES);
  assert.equal(result.model, picked[1]);
  assert.equal(result.mmproj, undefined);
});

test('files of another model (other sizes and names) are not matched', () => {
  const picked = [file('gemma-4-E2B-it-Q4_0.gguf', 2_841_481_184), file('mmproj-gemma-4-E2B-it-Q8_0.gguf', 557_368_096)];
  assert.deepEqual(matchPickedFiles(picked, MODEL_FILES), {});
});

test('pinned model files have a SHA-256 and a size', () => {
  for (const spec of MODEL_FILES) {
    assert.match(spec.sha256, /^[0-9a-f]{64}$/);
    assert.ok(spec.sizeBytes > 0);
    assert.ok(spec.url.includes(spec.fileName));
  }
});
