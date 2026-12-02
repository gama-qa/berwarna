/**
 * My Color DNA persistence ('berwarna.dna.v1'), same pattern as services/library.ts: cached,
 * serialized writes, a failed read throws (never "empty"), and a recovery copy of anything the
 * parser would drop. The rules live in services/colorDna.ts.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

import colorsJson from '@/constants/colors.json';
import {
  clearPairs,
  colorById,
  colorByName,
  EMPTY_DNA,
  isLossyDna,
  parseDna,
  removePair,
  savePair,
  setIncludeNotes,
  type PaletteEntry,
} from '@/services/colorDna';
import { newId } from '@/services/library';
import type { DifficultyColor, DifficultySource, DifficultyStatus, DnaData } from '@/types';

const KEY = 'berwarna.dna.v1';
export const PALETTE = (colorsJson as unknown as { colors: PaletteEntry[] }).colors;
export const paletteColor = (id: string) => colorById(PALETTE, id);
export const paletteColorByName = (name: string) => colorByName(PALETTE, name);

let cache: DnaData | null = null;
let queue: Promise<unknown> = Promise.resolve();
const listeners = new Set<(data: DnaData) => void>();

export async function getDna(): Promise<DnaData> {
  if (cache) return cache;
  const raw = await AsyncStorage.getItem(KEY);
  const data = parseDna(raw);
  if (raw && isLossyDna(raw, data)) await AsyncStorage.setItem(`${KEY}.backup`, raw);
  cache ??= data;
  return cache;
}

function mutate(change: (data: DnaData) => DnaData): Promise<void> {
  const run = queue.then(async () => {
    const data = change(await getDna());
    await AsyncStorage.setItem(KEY, JSON.stringify(data));
    cache = data;
    listeners.forEach((l) => l(data));
  });
  queue = run.catch(() => undefined);
  return run;
}

export function useDna(): DnaData | null {
  const [data, setData] = useState<DnaData | null>(cache);
  useEffect(() => {
    listeners.add(setData);
    getDna().then(setData).catch(() => setData(EMPTY_DNA));
    return () => {
      listeners.delete(setData);
    };
  }, []);
  return data;
}

export const recordPair = (
  a: DifficultyColor,
  b: DifficultyColor,
  status: DifficultyStatus,
  source: DifficultySource,
  editId?: string,
) => mutate((d) => savePair(d, { id: editId, a, b, status, source }, newId(), Date.now()));
export const deletePair = (id: string) => mutate((d) => removePair(d, id, Date.now()));
export const clearFeedback = () => mutate((d) => clearPairs(d, Date.now()));
export const setPersonalNotes = (include: boolean) => mutate((d) => setIncludeNotes(d, include, Date.now()));
