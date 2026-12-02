/**
 * My Color DNA rules: explicit, user-reported difficult color pairs. No inference, no scoring.
 * Pure (no React Native imports) so it is unit-tested in Node (tests/colorDna.test.ts).
 * Persistence lives in services/dna.ts.
 */
import type { ColorDifficultyPair, DifficultyColor, DifficultySource, DifficultyStatus, DnaData } from '../types/index.ts';

export const EMPTY_DNA: DnaData = { version: 1, pairs: [], preferences: { includePersonalNotes: true }, updatedAt: 0 };

/** The reference palette as stored in constants/colors.json (only what is needed here). */
export interface PaletteEntry {
  id: string;
  name_id: string;
  hex: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function colorById(palette: PaletteEntry[], id: string): DifficultyColor | null {
  const entry = palette.find((c) => c.id === id);
  return entry ? { colorId: entry.id, name: entry.name_id, hex: entry.hex } : null;
}

/** Palette names are unique, so a measurement's name identifies its palette color. */
export function colorByName(palette: PaletteEntry[], name: string): DifficultyColor | null {
  const entry = palette.find((c) => c.name_id === name);
  return entry ? { colorId: entry.id, name: entry.name_id, hex: entry.hex } : null;
}

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const keyOf = (p: ColorDifficultyPair) => pairKey(p.colorA.colorId, p.colorB.colorId);

export const findPair = (data: DnaData, a: string, b: string) => data.pairs.find((p) => keyOf(p) === pairKey(a, b));

function parseColor(v: unknown): DifficultyColor | null {
  return isObj(v) && isStr(v.colorId) && isStr(v.name) && isStr(v.hex) ? { colorId: v.colorId, name: v.name, hex: v.hex } : null;
}

function parsePair(v: unknown): ColorDifficultyPair | null {
  if (!isObj(v) || !isStr(v.id)) return null;
  const a = parseColor(v.colorA);
  const b = parseColor(v.colorB);
  if (!a || !b || a.colorId === b.colorId) return null;
  const [colorA, colorB] = a.colorId < b.colorId ? [a, b] : [b, a];
  const status: DifficultyStatus = v.status === 'not_difficult' ? 'not_difficult' : 'difficult';
  const source: DifficultySource = v.source === 'comparison_feedback' || v.source === 'scan_feedback' ? v.source : 'manual';
  return { id: v.id, colorA, colorB, status, source, createdAt: isNum(v.createdAt) ? v.createdAt : 0, updatedAt: isNum(v.updatedAt) ? v.updatedAt : 0 };
}

/** Never throws; drops malformed, duplicate (same pair) and self-pair records. Idempotent. */
export function parseDna(raw: string | null): DnaData {
  if (!raw) return EMPTY_DNA;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return EMPTY_DNA;
  }
  if (!isObj(parsed)) return EMPTY_DNA;
  const keys = new Set<string>();
  const ids = new Set<string>();
  const pairs = (Array.isArray(parsed.pairs) ? parsed.pairs : [])
    .map(parsePair)
    .filter((p): p is ColorDifficultyPair => {
      if (!p || keys.has(keyOf(p)) || ids.has(p.id)) return false;
      keys.add(keyOf(p));
      ids.add(p.id);
      return true;
    });
  const prefs = isObj(parsed.preferences) ? parsed.preferences : {};
  return {
    version: 1,
    pairs,
    preferences: { includePersonalNotes: prefs.includePersonalNotes !== false },
    updatedAt: isNum(parsed.updatedAt) ? parsed.updatedAt : 0,
  };
}

/** True when parsing silently shrank the stored pairs, so the raw value must be kept before a write. */
export function isLossyDna(raw: string, data: DnaData): boolean {
  try {
    return ((JSON.parse(raw) as { pairs?: unknown[] }).pairs ?? []).length !== data.pairs.length;
  } catch {
    return true;
  }
}

/**
 * Adds a pair, or updates the entry for the same two colors (A/B order does not matter).
 * With `id` it edits that entry; if the edit lands on another existing pair, the two merge into one.
 */
export function savePair(
  data: DnaData,
  input: { id?: string; a: DifficultyColor; b: DifficultyColor; status: DifficultyStatus; source: DifficultySource },
  newId: string,
  now: number,
): DnaData {
  if (input.a.colorId === input.b.colorId) throw new Error('A pair needs two different colors');
  const [colorA, colorB] = input.a.colorId < input.b.colorId ? [input.a, input.b] : [input.b, input.a];
  const key = pairKey(colorA.colorId, colorB.colorId);
  const replaced = data.pairs.filter((p) => p.id === input.id || keyOf(p) === key);
  const pair: ColorDifficultyPair = {
    id: input.id ?? replaced[0]?.id ?? newId,
    colorA,
    colorB,
    status: input.status,
    source: input.source,
    createdAt: Math.min(now, ...replaced.map((p) => p.createdAt)),
    updatedAt: now,
  };
  return { ...data, pairs: [pair, ...data.pairs.filter((p) => !replaced.includes(p))], updatedAt: now };
}

export const removePair = (data: DnaData, id: string, now: number): DnaData => ({ ...data, pairs: data.pairs.filter((p) => p.id !== id), updatedAt: now });

/** Clears the reported pairs only. Preferences stay; profile, history and library live elsewhere. */
export const clearPairs = (data: DnaData, now: number): DnaData => ({ ...data, pairs: [], updatedAt: now });

export const setIncludeNotes = (data: DnaData, include: boolean, now: number): DnaData => ({ ...data, preferences: { includePersonalNotes: include }, updatedAt: now });

export const difficultCount = (data: DnaData) => data.pairs.filter((p) => p.status === 'difficult').length;

/**
 * The colors the user said are hard to tell apart from `colorId`. Exact palette ids only: nothing is
 * generalized to color families, and only a few are returned so prompts stay short.
 */
export function partnersFor(data: Pick<DnaData, 'pairs'>, colorId: string, limit = 2): DifficultyColor[] {
  return data.pairs
    .filter((p) => p.status === 'difficult' && (p.colorA.colorId === colorId || p.colorB.colorId === colorId))
    .sort((x, y) => y.updatedAt - x.updatedAt)
    .slice(0, limit)
    .map((p) => (p.colorA.colorId === colorId ? p.colorB : p.colorA));
}

/** Stated only for pairs the user recorded. */
export function pairStatement(a: string, b: string): string {
  return `Kamu sebelumnya menandai ${a} dan ${b} sebagai warna yang sulit dibedakan.`;
}

export function statementFor(data: DnaData, color: DifficultyColor | null): string | null {
  if (!color || !data.preferences.includePersonalNotes) return null;
  const partners = partnersFor(data, color.colorId);
  return partners.length ? partners.map((p) => pairStatement(color.name, p.name)).join(' ') : null;
}

/** Factual lines about what is stored and what the app does with it. No scores, no claims of learning. */
export function insights(data: DnaData): string[] {
  const n = difficultCount(data);
  if (n === 0) return ['Belum ada pasangan warna yang kamu tandai. Tambahkan pasangan yang menurutmu sulit dibedakan.'];
  return [
    `Kamu telah menandai ${n} pasangan warna yang sulit dibedakan.`,
    data.preferences.includePersonalNotes
      ? 'Berwarna akan menambahkan catatan saat salah satu warna itu muncul di hasil pindai atau perbandingan.'
      : 'Catatan pribadi sedang dimatikan, jadi pasangan ini tidak dipakai untuk memberi catatan.',
  ];
}
