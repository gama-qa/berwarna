/**
 * Personal Color Memory: ONE read-only view over the stored vision profile ('berwarna.profile.v1',
 * unchanged) + its provenance ('berwarna.profilemeta.v1') + My Color DNA. Nothing here is a second copy
 * of user data; it is rebuilt from the sources on every read, so it can never be stale.
 * Pure (type-only imports) so it is unit-tested in Node (tests/personalMemory.test.ts).
 * Storage glue lives in services/storage.ts and services/personalContext.ts.
 */
import type { ColorDifficultyPair, DnaData, ProfileType } from '../types/index.ts';
import { partnersFor } from './colorDna.ts';

// ---- Screening evaluation -------------------------------------------------------------------------

/** Bump when the demo pairs or the rule below change. */
export const SCREENING_VERSION = 'demo-1';

export type ScreeningAnswer = 'similar' | 'different';
export type ScreeningOutcome = 'no_indication' | 'inconclusive';

/**
 * Deterministic rule for the demonstration screening (5 hand-picked pairs, uncalibrated phone display,
 * no catch trials, no confusion-axis design; see docs/PHASE_3_PERSONALIZED_LIVE_VISION.md §3).
 * That material cannot separate protan / deutan / tritan, so the result is NEVER a type:
 *  - every pair answered and none seen as "similar"  -> no_indication (says nothing about the user's eyes)
 *  - anything else                                   -> inconclusive
 * There is no clinical threshold here; it is a descriptive count. A real classifier needs validated,
 * calibrated test material (not available), then this function is the one to replace.
 */
export function evaluateScreening(answers: readonly ScreeningAnswer[], total: number): ScreeningOutcome {
  return answers.length >= total && !answers.includes('similar') ? 'no_indication' : 'inconclusive';
}

// ---- Profile record (provenance of the stored profile) ----------------------------------------------

export type ProfileSource = 'screening' | 'manual' | 'unknown';

/** What gets stored next to the profile string. `profile` guards against a half-finished write. */
export interface ProfileMeta {
  profile: ProfileType;
  source: 'screening' | 'manual';
  outcome?: ScreeningOutcome;
  screeningVersion?: string;
  updatedAt: number;
}

export interface ProfileOrigin {
  source: 'screening' | 'manual';
  outcome?: ScreeningOutcome;
}

export interface ProfileRecord {
  profile: ProfileType;
  source: ProfileSource;
  /** indicative = suggested by the screening; self_reported = the user chose it; none = no profile. */
  status: 'indicative' | 'self_reported' | 'none';
  /** A profile is stored only after the user taps "Gunakan"/"Simpan", so any stored type is confirmed. */
  confirmed: boolean;
  outcome?: ScreeningOutcome;
  screeningVersion?: string;
  updatedAt: number;
}

export function makeMeta(profile: ProfileType, origin: ProfileOrigin, now: number): ProfileMeta {
  return origin.source === 'screening'
    ? { profile, source: 'screening', outcome: origin.outcome, screeningVersion: SCREENING_VERSION, updatedAt: now }
    : { profile, source: 'manual', updatedAt: now };
}

/** Never throws. Returns null for anything malformed or written for a different profile than the stored one. */
export function parseProfileMeta(raw: string | null, profile: ProfileType | null): ProfileMeta | null {
  if (!raw || !profile) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown> | null;
    if (!v || typeof v !== 'object' || v.profile !== profile) return null;
    if (v.source !== 'screening' && v.source !== 'manual') return null;
    return {
      profile,
      source: v.source,
      ...(v.outcome === 'no_indication' || v.outcome === 'inconclusive' ? { outcome: v.outcome } : {}),
      ...(typeof v.screeningVersion === 'string' ? { screeningVersion: v.screeningVersion } : {}),
      updatedAt: typeof v.updatedAt === 'number' && Number.isFinite(v.updatedAt) ? v.updatedAt : 0,
    };
  } catch {
    return null;
  }
}

/**
 * Profiles saved before this feature have no meta: the only way to set one was the manual picker, so
 * they read as manual / self-reported. Nothing is rewritten (no migration step needed, idempotent).
 */
export function resolveProfileRecord(profile: ProfileType | null, meta: ProfileMeta | null): ProfileRecord {
  if (profile === 'unknown' && meta?.source === 'screening' && meta.outcome === 'inconclusive') {
    return {
      profile,
      source: 'screening',
      status: 'indicative',
      confirmed: false,
      outcome: meta.outcome,
      screeningVersion: meta.screeningVersion,
      updatedAt: meta.updatedAt,
    };
  }
  if (!profile || profile === 'unknown') {
    return { profile: 'unknown', source: 'unknown', status: 'none', confirmed: false, updatedAt: meta?.updatedAt ?? 0 };
  }
  const source = meta?.source ?? 'manual';
  return {
    profile,
    source,
    status: source === 'screening' ? 'indicative' : 'self_reported',
    confirmed: true,
    ...(meta?.outcome ? { outcome: meta.outcome } : {}),
    ...(meta?.screeningVersion ? { screeningVersion: meta.screeningVersion } : {}),
    updatedAt: meta?.updatedAt ?? 0,
  };
}

// ---- Shared personal context ------------------------------------------------------------------------

export interface PersonalColorMemory {
  visionProfile: ProfileRecord;
  /** Only pairs the user reported as hard to tell apart (My Color DNA is the source of truth). */
  difficultyPairs: ColorDifficultyPair[];
  /** Pairs the user explicitly said are NOT hard: they veto approximate matches in live guidance. Never sent to the AI. */
  notDifficultPairs: ColorDifficultyPair[];
  /** The existing My Color DNA "catatan pribadi" switch: when off, no pair is used for notes or prompts. */
  preferences: { personalizationEnabled: boolean };
  updatedAt: number;
}

export function buildMemory(record: ProfileRecord, dna: DnaData): PersonalColorMemory {
  return {
    visionProfile: record,
    difficultyPairs: dna.pairs.filter((p) => p.status === 'difficult'),
    notDifficultPairs: dna.pairs.filter((p) => p.status === 'not_difficult'),
    preferences: { personalizationEnabled: dna.preferences.includePersonalNotes },
    updatedAt: Math.max(record.updatedAt, dna.updatedAt),
  };
}

export interface AiContext {
  profile: ProfileType;
  /** Names of the colors the user themself marked as hard to tell apart from the measured color. */
  difficultWith: string[];
}

/**
 * With personalization on, a scan request carries the vision profile plus partners of the measured
 * color's exact palette id (at most `limit`). With it off, the AI receives a neutral profile.
 * Also what the future live scanner calls (no Qwen request needed).
 */
export function aiContextFor(memory: PersonalColorMemory, colorId: string, limit = 2): AiContext {
  if (!memory.preferences.personalizationEnabled) return { profile: 'unknown', difficultWith: [] };
  return {
    profile: memory.visionProfile.profile,
    difficultWith: partnersFor({ pairs: memory.difficultyPairs }, colorId, limit).map((c) => c.name),
  };
}
