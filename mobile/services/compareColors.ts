/**
 * Color Compare: deterministic, no AI. Uses the Color Engine's CIEDE2000 on the measured Lab values.
 * The profile only changes wording (an optional note), never the distance or the category.
 */
import type { ColorComparison, ColorMeasurement, ColorResult, ComparisonCategory, ProfileType } from '../types/index.ts';
import { deltaE2000 } from './colorEngine.ts';
import { confusionsFor, PROFILE_LABELS } from './explainText.ts';

/**
 * ΔE00 limits. Product heuristics for this prototype, not clinically validated thresholds and not
 * a guarantee of how two physical objects look.
 */
export interface CompareThresholds {
  verySimilar: number;
  similar: number;
}

export const COMPARE_THRESHOLDS: CompareThresholds = { verySimilar: 3, similar: 10 };

/** L* difference worth mentioning as "lebih terang / lebih gelap". */
const LIGHTNESS_NOTE_DL = 8;

export const CATEGORY_LABELS: Record<ComparisonCategory, string> = {
  very_similar: 'Sangat mirip',
  similar: 'Mirip, tetapi ada perbedaan',
  different: 'Berbeda',
  uncertain: 'Belum dapat dibandingkan',
};

export function measurementFromResult(color: ColorResult): ColorMeasurement {
  return {
    name: color.color_name,
    hex: color.measured_hex,
    rgb: [...color.measured_rgb],
    lab: [...color.measured_lab],
    family: color.family,
    quality: color.quality.level,
    warnings: color.quality.warnings.map((w) => w.message),
  };
}

export function categorize(deltaE: number, thresholds: CompareThresholds = COMPARE_THRESHOLDS): Exclude<ComparisonCategory, 'uncertain'> {
  if (deltaE <= thresholds.verySimilar) return 'very_similar';
  if (deltaE <= thresholds.similar) return 'similar';
  return 'different';
}

const lower = (s: string) => s.toLowerCase();

function describe(m: ColorMeasurement): string {
  const name = lower(m.name);
  return name.includes(m.family) ? name : `${name} (kelompok ${m.family})`;
}

export function compareColors(
  a: ColorMeasurement | null | undefined,
  b: ColorMeasurement | null | undefined,
  profile: ProfileType,
  thresholds: CompareThresholds = COMPARE_THRESHOLDS,
): ColorComparison {
  if (!a || !b) {
    return {
      deltaE: null,
      measuredCategory: null,
      category: 'uncertain',
      explanation: 'Belum dapat dibandingkan karena warna salah satu benda belum terukur.',
      warnings: [],
      personalNote: null,
    };
  }

  const deltaE = deltaE2000(a.lab, b.lab);
  const measured = categorize(deltaE, thresholds);

  const warnings: string[] = [];
  for (const [label, m] of [['A', a], ['B', b]] as const) {
    if (m.quality === 'poor') {
      warnings.push(`Kualitas gambar benda ${label} buruk, sehingga hasil perbandingan mungkin tidak dapat diandalkan. Sebaiknya pindai ulang. ${m.warnings[0] ?? ''}`.trim());
    } else if (m.quality === 'uncertain') {
      warnings.push(`Hasil pengukuran benda ${label} kurang pasti.`);
    }
  }
  const unreliable = a.quality === 'poor' || b.quality === 'poor';

  const parts: string[] = [];
  if (unreliable) {
    parts.push('Kedua warna belum dapat dibandingkan dengan andal karena kualitas gambar kurang baik. Ganti benda yang kualitasnya buruk.');
  } else {
    // Same palette name (e.g. both "Hijau") still can differ in shade: say so instead of "A hijau, B hijau".
    const names = a.name === b.name ? `Keduanya bernama ${describe(a)}` : `Benda A ${describe(a)}, sedangkan benda B ${describe(b)}`;
    if (measured === 'very_similar') {
      parts.push(`Kedua warna sangat mirip berdasarkan hasil pengukuran. ${names}. Perbedaannya kecil, tetapi bukan berarti warnanya pasti sama.`);
    } else if (measured === 'similar') {
      parts.push(`Kedua warna mirip, tetapi ada perbedaan yang bisa terlihat. ${names}.`);
    } else {
      parts.push(`Kedua warna terlihat berbeda berdasarkan hasil pengukuran. ${names}${a.name === b.name ? ', tetapi nuansanya cukup berbeda' : ''}.`);
    }
  }
  const dL = b.lab[0] - a.lab[0];
  if (!unreliable && measured !== 'very_similar' && Math.abs(dL) >= LIGHTNESS_NOTE_DL) {
    parts.push(`Benda B lebih ${dL > 0 ? 'terang' : 'gelap'} daripada benda A.`);
  }

  let personalNote: string | null = null;
  if (a.family !== b.family && (confusionsFor(profile, a.family).includes(b.family) || confusionsFor(profile, b.family).includes(a.family))) {
    personalNote = `Bagi sebagian orang dengan profil ${PROFILE_LABELS[profile]}, warna ${a.family} dan ${b.family} bisa terlihat lebih mirip daripada hasil pengukurannya. Pengalaman setiap orang bisa berbeda.`;
  }

  return {
    deltaE,
    measuredCategory: measured,
    category: unreliable ? 'uncertain' : measured,
    explanation: parts.join(' '),
    warnings,
    personalNote,
  };
}
