/**
 * "Koleksi" persistence: metadata in AsyncStorage ('berwarna.library.v1'), thumbnails as app-owned
 * JPEG files in files/objects (never base64 in AsyncStorage, never a temporary camera URI).
 * The scan history key is separate and untouched.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useEffect, useState } from 'react';

import { BerwarnaNative } from '@/modules/berwarna-native';
import {
  addObject,
  createCollection as createCollectionData,
  deleteCollection as deleteCollectionData,
  deleteObject as deleteObjectData,
  cleanName,
  EMPTY_LIBRARY,
  findByScan,
  isLossy,
  MAX_NOTE,
  orphanedImages,
  parseLibrary,
  renameCollection as renameCollectionData,
  updateObject as updateObjectData,
} from '@/services/libraryData';
import type { ColorSubject, LibraryData, SavedObject } from '@/types';

const KEY = 'berwarna.library.v1';
const THUMB_MAX_SIDE = 720;

let cache: LibraryData | null = null;
let queue: Promise<unknown> = Promise.resolve();
const listeners = new Set<(data: LibraryData) => void>();

export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const toPath = (uri: string) => uri.replace(/^file:\/\//, '');

export async function getLibrary(): Promise<LibraryData> {
  if (cache) return cache;
  // A failed read must throw: caching "empty" would overwrite the whole library on the next save.
  const raw = await AsyncStorage.getItem(KEY);
  const data = parseLibrary(raw);
  if (raw && isLossy(raw, data)) await AsyncStorage.setItem(`${KEY}.backup`, raw);
  cache ??= data; // a write that finished meanwhile wins over this older read
  return cache;
}

/** Serialized read-modify-write so two quick actions can't overwrite each other. */
function mutate<T>(change: (data: LibraryData) => { data: LibraryData; result: T }): Promise<T> {
  const run = queue.then(async () => {
    const { data, result } = change(await getLibrary());
    await AsyncStorage.setItem(KEY, JSON.stringify(data));
    cache = data;
    listeners.forEach((l) => l(data));
    return result;
  });
  queue = run.catch(() => undefined);
  return run;
}

export function useLibrary(): LibraryData | null {
  const [data, setData] = useState<LibraryData | null>(cache);
  useEffect(() => {
    listeners.add(setData);
    getLibrary().then(setData).catch(() => setData(EMPTY_LIBRARY));
    return () => {
      listeners.delete(setData);
    };
  }, []);
  return data;
}

function deleteImages(uris: string[]) {
  for (const uri of uris) {
    try {
      BerwarnaNative.deleteFile(toPath(uri));
    } catch {
      // A leftover file is harmless; the record is already gone.
    }
  }
}

/** Copies a resized thumbnail into app-private storage and returns its file:// URI. */
async function persistImage(sourceUri: string, id: string): Promise<string> {
  let image = await ImageManipulator.manipulate(sourceUri).renderAsync();
  if (Math.max(image.width, image.height) > THUMB_MAX_SIDE) {
    const context = ImageManipulator.manipulate(sourceUri);
    context.resize(image.width >= image.height ? { width: THUMB_MAX_SIDE, height: null } : { width: null, height: THUMB_MAX_SIDE });
    image = await context.renderAsync();
  }
  const saved = await image.saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
  const target = `${BerwarnaNative.getObjectsDirectory()}/${id}.jpg`;
  BerwarnaNative.moveFile(toPath(saved.uri), target);
  return `file://${target}`;
}

export function createCollection(name: string): Promise<string> {
  const id = newId();
  return mutate((data) => ({ data: createCollectionData(data, id, name, Date.now()), result: id }));
}

export function renameCollection(id: string, name: string): Promise<void> {
  return mutate((data) => ({ data: renameCollectionData(data, id, name, Date.now()), result: undefined }));
}

export async function deleteCollection(id: string, objectsMode: 'keep' | 'delete'): Promise<void> {
  const orphans = await mutate((data) => {
    const { data: next, removed } = deleteCollectionData(data, id, objectsMode, Date.now());
    return { data: next, result: orphanedImages(removed, next) };
  });
  deleteImages(orphans);
}

export async function saveSubject(
  subject: ColorSubject,
  fields: { name: string; collectionId: string | null; note: string },
): Promise<SavedObject> {
  const id = newId();
  // Image first: if it fails nothing is written. If the write fails, the new file is removed.
  const imageUri = subject.imageUri ? await persistImage(subject.imageUri, id) : undefined;
  const now = Date.now();
  const object: SavedObject = {
    id,
    collectionId: fields.collectionId,
    name: cleanName(fields.name),
    note: fields.note.trim().slice(0, MAX_NOTE) || undefined,
    imageUri,
    roi: subject.roi,
    color: subject.measurement,
    source: subject.source,
    originalScanId: subject.originalScanId,
    scannedAt: subject.scannedAt,
    aiExplanation: subject.aiExplanation ?? undefined,
    createdAt: now,
    updatedAt: now,
  };
  try {
    const saved = await mutate((data) => {
      const next = addObject(data, object);
      return { data: next, result: findByScan(next, object.originalScanId) ?? next.objects.find((o) => o.id === id)! };
    });
    // This scan was already saved: the new thumbnail has no record.
    if (saved.id !== id && imageUri) deleteImages([imageUri]);
    return saved;
  } catch (error) {
    if (imageUri) deleteImages([imageUri]);
    throw error;
  }
}

export function updateObject(id: string, changes: { name?: string; collectionId?: string | null; note?: string }): Promise<void> {
  return mutate((data) => ({ data: updateObjectData(data, id, changes, Date.now()), result: undefined }));
}

export async function deleteObject(id: string): Promise<void> {
  const orphans = await mutate((data) => {
    const { data: next, removed } = deleteObjectData(data, id);
    return { data: next, result: orphanedImages(removed, next) };
  });
  deleteImages(orphans);
}

export function subjectFromObject(object: SavedObject): ColorSubject {
  return {
    measurement: object.color,
    imageUri: object.imageUri,
    roi: object.roi,
    source: object.source,
    objectName: object.name,
    aiExplanation: object.aiExplanation,
    originalScanId: object.originalScanId,
    scannedAt: object.scannedAt,
    savedObjectId: object.id,
  };
}
