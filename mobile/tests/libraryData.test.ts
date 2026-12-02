import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addObject,
  createCollection,
  deleteCollection,
  deleteObject,
  EMPTY_LIBRARY,
  isLossy,
  orphanedImages,
  parseLibrary,
  renameCollection,
  updateObject,
} from '../services/libraryData.ts';
import type { SavedObject } from '../types/index.ts';

const color = { name: 'Biru', hex: '#1F4E9C', rgb: [31, 78, 156] as [number, number, number], lab: [34, 11, -47] as [number, number, number], family: 'biru', quality: 'good' as const, warnings: [] };

function obj(id: string, collectionId: string | null, imageUri?: string): SavedObject {
  return { id, collectionId, name: `Benda ${id}`, imageUri, color, source: 'camera', scannedAt: 1, createdAt: 1, updatedAt: 1 };
}

test('parseLibrary: empty, broken JSON and wrong shapes give an empty library', () => {
  assert.deepEqual(parseLibrary(null), EMPTY_LIBRARY);
  assert.deepEqual(parseLibrary('{not json'), EMPTY_LIBRARY);
  assert.deepEqual(parseLibrary('[1,2]'), EMPTY_LIBRARY);
});

test('parseLibrary drops malformed records, keeps valid ones, and is idempotent', () => {
  const raw = JSON.stringify({
    version: 1,
    collections: [{ id: 'c1', name: 'Pakaian' }, { id: 'c1', name: 'duplikat' }, { name: 'tanpa id' }],
    objects: [
      obj('o1', 'c1', 'file:///a.jpg'),
      obj('o2', 'hilang'), // collection no longer exists -> Tanpa koleksi
      { ...obj('o3', null), color: { ...color, lab: [1, 2] } }, // broken measurement
      { id: 'o4' },
      obj('o1', null), // duplicate id
    ],
  });
  const data = parseLibrary(raw);
  assert.deepEqual(data.collections.map((c) => c.id), ['c1']);
  assert.deepEqual(data.objects.map((o) => o.id), ['o1', 'o2']);
  assert.equal(data.objects[1]!.collectionId, null);
  assert.deepEqual(parseLibrary(JSON.stringify(data)), data);
});

test('create, rename, move and edit keep the measured color untouched', () => {
  let data = createCollection(EMPTY_LIBRARY, 'c1', '  Pakaian   kerja ', 5);
  data = createCollection(data, 'c2', 'Rumah', 5);
  assert.equal(data.collections[0]!.name, 'Pakaian kerja');
  data = renameCollection(data, 'c1', 'Kantor', 6);
  assert.equal(data.collections[0]!.name, 'Kantor');
  data = addObject(data, obj('o1', 'c1'));
  data = updateObject(data, 'o1', { name: 'Kemeja', collectionId: 'c2', note: '  dipakai Senin ' }, 7);
  const o = data.objects[0]!;
  assert.equal(o.name, 'Kemeja');
  assert.equal(o.collectionId, 'c2');
  assert.equal(o.note, 'dipakai Senin');
  assert.deepEqual(o.color, color);
  assert.throws(() => updateObject(data, 'o1', { collectionId: 'tidak-ada' }, 8));
});

test('deleting a collection keeps its objects unless asked to delete them', () => {
  let data = createCollection(EMPTY_LIBRARY, 'c1', 'Pakaian', 1);
  data = addObject(addObject(data, obj('o1', 'c1', 'file:///o1.jpg')), obj('o2', null, 'file:///o2.jpg'));
  const kept = deleteCollection(data, 'c1', 'keep', 2);
  assert.equal(kept.data.collections.length, 0);
  assert.equal(kept.data.objects.length, 2);
  assert.ok(kept.data.objects.every((o) => o.collectionId === null));
  assert.deepEqual(kept.removed, []);
  const deleted = deleteCollection(data, 'c1', 'delete', 2);
  assert.deepEqual(deleted.data.objects.map((o) => o.id), ['o2']);
  assert.deepEqual(orphanedImages(deleted.removed, deleted.data), ['file:///o1.jpg']);
});

test('deleting an object reports its image only when nothing else uses it', () => {
  const data = addObject(addObject(EMPTY_LIBRARY, obj('o1', null, 'file:///shared.jpg')), obj('o2', null, 'file:///shared.jpg'));
  const { data: next, removed } = deleteObject(data, 'o1');
  assert.deepEqual(next.objects.map((o) => o.id), ['o2']);
  assert.deepEqual(orphanedImages(removed, next), []);
});

test('saving the same scan twice keeps one object', () => {
  const first = addObject(EMPTY_LIBRARY, { ...obj('o1', null), originalScanId: 's1' });
  const second = addObject(first, { ...obj('o2', null), originalScanId: 's1' });
  assert.deepEqual(second.objects.map((o) => o.id), ['o1']);
  assert.equal(addObject(first, { ...obj('o3', null), originalScanId: 's2' }).objects.length, 2);
});

test('saving into a collection that was deleted falls back to "Tanpa koleksi"', () => {
  assert.equal(addObject(EMPTY_LIBRARY, obj('o1', 'hilang')).objects[0]!.collectionId, null);
});

test('isLossy flags storage that parsing would silently shrink', () => {
  const good = JSON.stringify(addObject(EMPTY_LIBRARY, obj('o1', null)));
  assert.equal(isLossy(good, parseLibrary(good)), false);
  for (const raw of [good.slice(0, -5), '{}', 'null', JSON.stringify({ version: 1, collections: [], objects: [{ id: 'x' }] })]) {
    assert.equal(isLossy(raw, parseLibrary(raw)), true, raw);
  }
});
