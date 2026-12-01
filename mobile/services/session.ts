import type { CapturedPhoto } from '@/types';

/**
 * In-memory hand-off of the captured photo from the scanner to the result screen.
 * Photos are never written to permanent storage.
 */
let currentPhoto: CapturedPhoto | null = null;

export function setCurrentPhoto(photo: CapturedPhoto | null): void {
  currentPhoto = photo;
}

export function getCurrentPhoto(): CapturedPhoto | null {
  return currentPhoto;
}
