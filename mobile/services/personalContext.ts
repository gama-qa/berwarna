/**
 * Local accessor for Personal Color Memory. Reads the stored profile and My Color DNA fresh on every
 * call (DNA is cached and updated on write), so an edit is visible to the very next request. No AI call,
 * no network. Used by the scan result today; the future live scanner calls the same functions.
 */
import { EMPTY_DNA } from '@/services/colorDna';
import { getDna } from '@/services/dna';
import { aiContextFor, buildMemory, type AiContext, type PersonalColorMemory } from '@/services/personalMemory';
import { loadProfile } from '@/services/storage';

export async function getPersonalMemory(): Promise<PersonalColorMemory> {
  const [{ record }, dna] = await Promise.all([loadProfile(), getDna().catch(() => EMPTY_DNA)]);
  return buildMemory(record, dna);
}

/** Profile + the user's own reported difficulties for this measured color (palette id). */
export async function getAiContext(colorId: string): Promise<AiContext> {
  return aiContextFor(await getPersonalMemory(), colorId);
}
