/**
 * Pure data rules for "Koleksi" (collections + saved objects). No React Native imports, so it is
 * unit-tested directly (tests/libraryData.test.ts). Persistence lives in services/library.ts.
 */
import type { ColorCollection, ColorMeasurement, LibraryData, SavedObject } from '../types/index.ts';

export const EMPTY_LIBRARY: LibraryData = { version: 1, collections: [], objects: [] };
export const MAX_NAME = 60;
export const MAX_NOTE = 300;

/** Starting points offered when creating a collection. Never created on the user's behalf. */
export const SUGGESTED_COLLECTIONS = ['Pakaian', 'Aksesori', 'Perlengkapan rumah', 'Daftar belanja', 'Lainnya'];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isTriple = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every(isNum);

function parseMeasurement(v: unknown): ColorMeasurement | null {
  if (!isObj(v)) return null;
  const { name, hex, rgb, lab, family, quality, warnings } = v;
  if (!isStr(name) || !isStr(hex) || !isTriple(rgb) || !isTriple(lab) || !isStr(family)) return null;
  if (quality !== 'good' && quality !== 'uncertain' && quality !== 'poor') return null;
  return { name, hex, rgb, lab, family, quality, warnings: Array.isArray(warnings) ? warnings.filter(isStr) : [] };
}

function parseCollection(v: unknown): ColorCollection | null {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.name)) return null;
  return { id: v.id, name: v.name, createdAt: isNum(v.createdAt) ? v.createdAt : 0, updatedAt: isNum(v.updatedAt) ? v.updatedAt : 0 };
}

function parseObject(v: unknown, collectionIds: Set<string>): SavedObject | null {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.name)) return null;
  const color = parseMeasurement(v.color);
  if (!color) return null;
  const roi = isObj(v.roi) && isNum(v.roi.x) && isNum(v.roi.y) && isNum(v.roi.width) && isNum(v.roi.height)
    ? { x: v.roi.x, y: v.roi.y, width: v.roi.width, height: v.roi.height }
    : undefined;
  return {
    id: v.id,
    // An object whose collection no longer exists falls back to "Tanpa koleksi" instead of vanishing.
    collectionId: isStr(v.collectionId) && collectionIds.has(v.collectionId) ? v.collectionId : null,
    name: v.name,
    imageUri: isStr(v.imageUri) ? v.imageUri : undefined,
    roi,
    color,
    source: v.source === 'gallery' ? 'gallery' : 'camera',
    originalScanId: isStr(v.originalScanId) ? v.originalScanId : undefined,
    scannedAt: isNum(v.scannedAt) ? v.scannedAt : 0,
    aiExplanation: isStr(v.aiExplanation) ? v.aiExplanation : undefined,
    note: isStr(v.note) ? v.note : undefined,
    createdAt: isNum(v.createdAt) ? v.createdAt : 0,
    updatedAt: isNum(v.updatedAt) ? v.updatedAt : 0,
  };
}

/** Never throws: malformed JSON or records are dropped, valid ones kept. Idempotent. */
export function parseLibrary(raw: string | null): LibraryData {
  if (!raw) return EMPTY_LIBRARY;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return EMPTY_LIBRARY;
  }
  if (!isObj(parsed)) return EMPTY_LIBRARY;
  const seen = new Set<string>();
  const collections = (Array.isArray(parsed.collections) ? parsed.collections : [])
    .map(parseCollection)
    .filter((c): c is ColorCollection => c !== null && !seen.has(c.id) && Boolean(seen.add(c.id)));
  const ids = new Set(collections.map((c) => c.id));
  const seenObjects = new Set<string>();
  const objects = (Array.isArray(parsed.objects) ? parsed.objects : [])
    .map((o) => parseObject(o, ids))
    .filter((o): o is SavedObject => o !== null && !seenObjects.has(o.id) && Boolean(seenObjects.add(o.id)));
  return { version: 1, collections, objects };
}

/** True when parseLibrary had to discard something, so the raw value must be kept before a write replaces it. */
export function isLossy(raw: string, data: LibraryData): boolean {
  try {
    const parsed = JSON.parse(raw) as { collections?: unknown; objects?: unknown };
    return (parsed.collections as unknown[]).length !== data.collections.length || (parsed.objects as unknown[]).length !== data.objects.length;
  } catch {
    return true;
  }
}

export const findByScan = (data: LibraryData, scanId: string | undefined) =>
  scanId ? data.objects.find((o) => o.originalScanId === scanId) : undefined;

export const cleanName = (name: string) => name.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME);

export function createCollection(data: LibraryData, id: string, name: string, now: number): LibraryData {
  return { ...data, collections: [...data.collections, { id, name: cleanName(name), createdAt: now, updatedAt: now }] };
}

export function renameCollection(data: LibraryData, id: string, name: string, now: number): LibraryData {
  return { ...data, collections: data.collections.map((c) => (c.id === id ? { ...c, name: cleanName(name), updatedAt: now } : c)) };
}

/** 'keep' moves the objects to "Tanpa koleksi"; 'delete' removes them too (caller deletes their images). */
export function deleteCollection(
  data: LibraryData,
  id: string,
  objectsMode: 'keep' | 'delete',
  now: number,
): { data: LibraryData; removed: SavedObject[] } {
  const inside = data.objects.filter((o) => o.collectionId === id);
  const others = data.objects.filter((o) => o.collectionId !== id);
  const objects = objectsMode === 'delete' ? others : [...others, ...inside.map((o) => ({ ...o, collectionId: null, updatedAt: now }))];
  return {
    data: { ...data, collections: data.collections.filter((c) => c.id !== id), objects },
    removed: objectsMode === 'delete' ? inside : [],
  };
}

/** One scan is one saved object. A collection that no longer exists becomes "Tanpa koleksi". */
export function addObject(data: LibraryData, object: SavedObject): LibraryData {
  if (findByScan(data, object.originalScanId)) return data;
  const collectionId = data.collections.some((c) => c.id === object.collectionId) ? object.collectionId : null;
  return { ...data, objects: [{ ...object, collectionId }, ...data.objects.filter((o) => o.id !== object.id)] };
}

/** Only name, collection and note are editable; the measured color is never touched. */
export function updateObject(
  data: LibraryData,
  id: string,
  changes: { name?: string; collectionId?: string | null; note?: string },
  now: number,
): LibraryData {
  const valid = changes.collectionId === undefined || changes.collectionId === null || data.collections.some((c) => c.id === changes.collectionId);
  if (!valid) throw new Error('Unknown collection');
  return {
    ...data,
    objects: data.objects.map((o) =>
      o.id === id
        ? {
            ...o,
            ...(changes.name !== undefined ? { name: cleanName(changes.name) } : {}),
            ...(changes.collectionId !== undefined ? { collectionId: changes.collectionId } : {}),
            ...(changes.note !== undefined ? { note: changes.note.trim().slice(0, MAX_NOTE) || undefined } : {}),
            updatedAt: now,
          }
        : o,
    ),
  };
}

export function deleteObject(data: LibraryData, id: string): { data: LibraryData; removed: SavedObject[] } {
  return { data: { ...data, objects: data.objects.filter((o) => o.id !== id) }, removed: data.objects.filter((o) => o.id === id) };
}

/** Image files no remaining object points to (each save owns its own file, so this is usually all of them). */
export function orphanedImages(removed: SavedObject[], remaining: LibraryData): string[] {
  const used = new Set(remaining.objects.map((o) => o.imageUri).filter(isStr));
  return removed.map((o) => o.imageUri).filter((u): u is string => isStr(u) && !used.has(u));
}
