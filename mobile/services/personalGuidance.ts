/**
 * Personal Color Confusion Engine (Phase 3E): decides when a live measurement deserves extra guidance. Deterministic,
 * no AI, no storage reads, no probabilities. It never changes a measured color: it only reads `ColorResult`s and the
 * Personal Color Memory and returns separate guidance records.
 *
 * Sources, strongest first:
 *  1. My Color DNA: a pair the user explicitly reported (exact palette ids, order does not matter);
 *     a "similar" match is allowed only through the engine's own nearest-color list (see APPROX_*), and an explicit
 *     "not difficult" record for the two measured colors vetoes it.
 *  2. Vision profile: a QUALIFIED general note for a protan/deutan/tritan profile the user chose, and only for a
 *     current pair of regions (never for one color alone, never for a whole family) whose families appear in the
 *     project's existing approximate confusion table (services/explainText.ts) and whose lightness is close.
 *  3. Measurement quality: matched pairs with a not-quite-reliable reading are reported as uncertain, not highlighted.
 *
 * Pure (type-only imports plus other pure services) so it is unit-tested in Node (tests/personalGuidance.test.ts).
 */
import type { ColorResult } from '../types/index.ts';
import { pairKey, pairStatement } from './colorDna.ts';
import { confusionsFor, PROFILE_LABELS } from './explainText.ts';
import type { LiveRegion } from './liveRegions.ts';
import type { LiveLabel } from './liveScan.ts';
import type { PersonalColorMemory } from './personalMemory.ts';

export type GuidanceLevel = 'normal' | 'potential_difficulty' | 'reported_difficulty' | 'uncertain';
export type GuidanceSource = 'none' | 'vision_profile' | 'my_color_dna' | 'measurement_quality';

export interface PersonalColorGuidance {
  id: string;
  /** Temporary live-region ids (tracker ids, valid for the current scanner session only); empty in single-color mode. */
  regionIds: string[];
  level: GuidanceLevel;
  source: GuidanceSource;
  colorNames: string[];
  matchedDifficultyPairId?: string;
  /** 'exact' = the measured colors ARE the reported pair; 'similar' = measured colors are close to it. */
  match?: 'exact' | 'similar';
  message: string;
  frameTimestamp: number;
}

// Product heuristics, not clinical values (documented in docs/PHASE_3_PERSONALIZED_LIVE_VISION.md section 14).
/** A palette color counts as "similar" when it is among the 3 runner-ups and within this CIEDE2000 margin of the nearest one... */
export const APPROX_TIE_DE = 2;
/** ...and at most this far from the measured color in absolute terms. */
export const APPROX_MAX_DE = 10;
/** General profile note only when the two colors are about equally light (L* difference at most this); a clear lightness difference is a cue users can rely on. */
export const PROFILE_MAX_DL = 15;
/** Regions older than this are not evaluated (the tracker already drops them after 800 ms). */
export const GUIDANCE_STALE_MS = 1200;
export const MAX_GUIDANCE = 2;

export const UNCERTAIN_MESSAGE = 'Warna belum terbaca dengan jelas. Coba arahkan kamera ke area yang lebih terang.';
export const similarMessage = (a: string, b: string) =>
  `Warna yang terbaca mirip dengan ${a} dan ${b}, yang kamu tandai sebagai warna yang sulit dibedakan.`;
export const profileMessage = (profile: string) => `Kombinasi warna ini mungkin sulit dibedakan oleh sebagian pengguna dengan profil ${profile}.`;

const TYPED = new Set(['protan', 'deutan', 'tritan']);

/** Palette ids this measurement is close to: its nearest color, plus near-ties among the runner-ups. */
function closeIds(c: ColorResult): Set<string> {
  const ids = new Set([c.color_id]);
  for (const alt of c.alternatives) {
    if (alt.delta_e <= c.delta_e + APPROX_TIE_DE && alt.delta_e <= APPROX_MAX_DE) ids.add(alt.id);
  }
  return ids;
}

function matchReported(memory: PersonalColorMemory, a: ColorResult, b: ColorResult) {
  if (a.color_id === b.color_id) return null; // two regions of the same color are not a pair
  const key = pairKey(a.color_id, b.color_id);
  const keyOf = (p: { colorA: { colorId: string }; colorB: { colorId: string } }) => pairKey(p.colorA.colorId, p.colorB.colorId);
  if (memory.notDifficultPairs.some((p) => keyOf(p) === key)) return null; // the user said these two are fine
  const exact = memory.difficultyPairs.find((p) => keyOf(p) === key);
  if (exact) return { pair: exact, match: 'exact' as const };
  const ca = closeIds(a);
  const cb = closeIds(b);
  const similar = memory.difficultyPairs.find((p) => {
    const x = p.colorA.colorId;
    const y = p.colorB.colorId;
    return (ca.has(x) && cb.has(y)) || (ca.has(y) && cb.has(x));
  });
  return similar ? { pair: similar, match: 'similar' as const } : null;
}

const usable = (r: LiveRegion, now: number) =>
  r.label.result !== null && (r.label.state === 'live' || r.label.state === 'uncertain') && now - r.frameTimestamp <= GUIDANCE_STALE_MS;

/**
 * Guidance for the current color regions (Multi-color mode): at most MAX_GUIDANCE records, one per distinct
 * reported pair (several regions of the same two colors share one record and one message).
 */
export function evaluateRegions(memory: PersonalColorMemory, regions: LiveRegion[], now: number): PersonalColorGuidance[] {
  if (!memory.preferences.personalizationEnabled) return [];
  const list = regions.filter((r) => usable(r, now));
  const reported = new Map<string, PersonalColorGuidance>();
  const uncertain = new Map<string, PersonalColorGuidance>();
  let potential: PersonalColorGuidance | null = null;
  const profile = memory.visionProfile;
  const profileOk = TYPED.has(profile.profile) && profile.confirmed;

  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]!;
      const b = list[j]!;
      const ra = a.label.result!;
      const rb = b.label.result!;
      const frameTimestamp = Math.max(a.frameTimestamp, b.frameTimestamp);
      const hit = matchReported(memory, ra, rb);
      if (hit) {
        const reliable = a.label.state === 'live' && b.label.state === 'live';
        const bucket = reliable ? reported : uncertain;
        const id = `${reliable ? 'reported' : 'uncertain'}:${hit.pair.id}`;
        const existing = bucket.get(id);
        const regionIds = new Set([...(existing?.regionIds ?? []), a.trackingId, b.trackingId]);
        const names = new Set([...(existing?.colorNames ?? []), ra.color_name, rb.color_name]);
        bucket.set(id, {
          id,
          regionIds: [...regionIds],
          level: reliable ? 'reported_difficulty' : 'uncertain',
          source: reliable ? 'my_color_dna' : 'measurement_quality',
          colorNames: [...names],
          matchedDifficultyPairId: hit.pair.id,
          match: hit.match,
          message: !reliable
            ? UNCERTAIN_MESSAGE
            : hit.match === 'exact'
              ? pairStatement(hit.pair.colorA.name, hit.pair.colorB.name)
              : similarMessage(hit.pair.colorA.name, hit.pair.colorB.name),
          frameTimestamp: Math.max(existing?.frameTimestamp ?? 0, frameTimestamp),
        });
        continue;
      }
      if (
        !potential &&
        profileOk &&
        a.label.state === 'live' &&
        b.label.state === 'live' &&
        ra.family !== rb.family &&
        (confusionsFor(profile.profile, ra.family).includes(rb.family) || confusionsFor(profile.profile, rb.family).includes(ra.family)) &&
        Math.abs(ra.measured_lab[0] - rb.measured_lab[0]) <= PROFILE_MAX_DL
      ) {
        potential = {
          id: `potential:${pairKey(ra.color_id, rb.color_id)}`,
          regionIds: [a.trackingId, b.trackingId],
          level: 'potential_difficulty',
          source: 'vision_profile',
          colorNames: [ra.color_name, rb.color_name],
          message: profileMessage(PROFILE_LABELS[profile.profile]),
          frameTimestamp,
        };
      }
    }
  }
  // explicit personal feedback first, then a reliable general note, then "could not read it well enough"
  return [...reported.values(), ...(potential ? [potential] : []), ...uncertain.values()].slice(0, MAX_GUIDANCE);
}

/**
 * Guidance for the single center color: one short note when this exact color belongs to a reported pair.
 * It says what the user reported, never that the other color is in view, and stays silent unless the reading is reliable.
 */
export function evaluateSingle(memory: PersonalColorMemory, label: LiveLabel, now: number): PersonalColorGuidance | null {
  const color = label.result;
  if (!memory.preferences.personalizationEnabled || label.state !== 'live' || !color) return null;
  const pair = [...memory.difficultyPairs]
    .sort((x, y) => y.updatedAt - x.updatedAt)
    .find((p) => p.colorA.colorId === color.color_id || p.colorB.colorId === color.color_id);
  if (!pair) return null;
  const other = pair.colorA.colorId === color.color_id ? pair.colorB : pair.colorA;
  return {
    id: `single:${pair.id}`,
    regionIds: [],
    level: 'reported_difficulty',
    source: 'my_color_dna',
    colorNames: [color.color_name],
    matchedDifficultyPairId: pair.id,
    match: 'exact',
    message: pairStatement(color.color_name, other.name),
    frameTimestamp: now,
  };
}

export const GUIDANCE_SHOW_AFTER = 2;
export const GUIDANCE_HOLD_MS = 700;

/**
 * Keeps guidance from blinking: a record is shown after it was produced by 2 consecutive evaluations, and kept for
 * GUIDANCE_HOLD_MS after it was last produced (one missed update does not hide it, a vanished region does).
 */
export function createGuidanceTracker() {
  const seen = new Map<string, { count: number; last: number; guidance: PersonalColorGuidance }>();
  let shownKey = '';

  const visible = (now: number) =>
    [...seen.values()].filter((e) => e.count >= GUIDANCE_SHOW_AFTER && now - e.last <= GUIDANCE_HOLD_MS).map((e) => e.guidance).slice(0, MAX_GUIDANCE);

  const prune = (now: number) => {
    for (const [id, e] of seen) if (now - e.last > GUIDANCE_HOLD_MS) seen.delete(id);
  };

  return {
    update(list: PersonalColorGuidance[], now: number): PersonalColorGuidance[] {
      for (const guidance of list) {
        const e = seen.get(guidance.id);
        const consecutive = e !== undefined && now - e.last <= GUIDANCE_HOLD_MS;
        seen.set(guidance.id, { count: consecutive ? e.count + 1 : 1, last: now, guidance });
      }
      prune(now);
      const out = visible(now);
      shownKey = out.map((g) => g.id).join('|');
      return out;
    },
    /** The new list when something expired, otherwise null. Call while no updates arrive. */
    tick(now: number): PersonalColorGuidance[] | null {
      prune(now);
      const out = visible(now);
      const key = out.map((g) => g.id).join('|');
      if (key === shownKey) return null;
      shownKey = key;
      return out;
    },
    clear() {
      seen.clear();
      shownKey = '';
    },
  };
}

/** Compact context for Phase 3F (Qwen explains these results; it never decides them). Nothing unrelated is included. */
export interface LivePersonalContext {
  profile: { type: string; source: string; status: string; confirmed: boolean };
  personalizationEnabled: boolean;
  colors: { regionId: string; colorId: string; name: string; hex: string; quality: 'live' | 'uncertain' }[];
  /** Only reported pairs where at least one color is currently measured. */
  difficultPairs: { id: string; colors: [string, string] }[];
  guidance: PersonalColorGuidance[];
  qualityWarnings: string[];
}

export function buildLiveContext(
  memory: PersonalColorMemory,
  regions: LiveRegion[],
  guidance: PersonalColorGuidance[],
  now: number,
): LivePersonalContext {
  const enabled = memory.preferences.personalizationEnabled;
  const current = regions.filter((r) => usable(r, now));
  const visible = new Set(current.map((r) => r.label.result!.color_id));
  return {
    profile: {
      type: memory.visionProfile.profile,
      source: memory.visionProfile.source,
      status: memory.visionProfile.status,
      confirmed: memory.visionProfile.confirmed,
    },
    personalizationEnabled: enabled,
    colors: current.map((r) => ({
      regionId: r.trackingId,
      colorId: r.label.result!.color_id,
      name: r.label.result!.color_name,
      hex: r.label.result!.measured_hex,
      quality: r.label.state === 'live' ? 'live' : 'uncertain',
    })),
    difficultPairs: enabled
      ? memory.difficultyPairs
          .filter((p) => visible.has(p.colorA.colorId) || visible.has(p.colorB.colorId))
          .map((p) => ({ id: p.id, colors: [p.colorA.name, p.colorB.name] as [string, string] }))
      : [],
    guidance: enabled ? guidance : [],
    qualityWarnings: regions.filter((r) => r.label.state === 'poor' && r.label.warning).map((r) => r.label.warning!),
  };
}
