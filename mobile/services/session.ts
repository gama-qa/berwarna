import type { CapturedPhoto, ColorSubject } from '@/types';

/**
 * In-memory hand-offs between screens. Photos are never written to permanent storage here; only an
 * explicit "Simpan ke koleksi" copies a thumbnail into the app's files (services/library.ts).
 */
let currentPhoto: CapturedPhoto | null = null;

export function setCurrentPhoto(photo: CapturedPhoto | null): void {
  currentPhoto = photo;
}

export function getCurrentPhoto(): CapturedPhoto | null {
  return currentPhoto;
}

// Color Compare: the two objects being compared.
export type CompareSlot = 'a' | 'b';
const compareSlots: Record<CompareSlot, ColorSubject | null> = { a: null, b: null };

export function startCompare(a: ColorSubject | null = null): void {
  compareSlots.a = a;
  compareSlots.b = null;
}

export function setCompareSlot(slot: CompareSlot, subject: ColorSubject | null): void {
  compareSlots[slot] = subject;
}

export function getCompareSlots(): Record<CompareSlot, ColorSubject | null> {
  return { ...compareSlots };
}

export const isCompareSlot = (value: unknown): value is CompareSlot => value === 'a' || value === 'b';

// "Simpan ke koleksi": what is about to be saved, and the collection it should default to.
let saveDraft: ColorSubject | null = null;
let defaultCollectionId: string | null = null;

export function setSaveDraft(subject: ColorSubject | null): void {
  saveDraft = subject;
}

export function getSaveDraft(): ColorSubject | null {
  return saveDraft;
}

/** Set by "Tambah benda" in a collection, so the next save lands there. */
export function setDefaultCollection(id: string | null): void {
  defaultCollectionId = id;
}

export function getDefaultCollection(): string | null {
  return defaultCollectionId;
}
