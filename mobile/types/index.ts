export type ProfileType = 'protan' | 'deutan' | 'tritan' | 'normal' | 'unknown';

export type QualityLevel = 'good' | 'uncertain' | 'poor';

export interface RegionOfInterest {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface QualityWarning {
  code: string;
  message: string;
}

export interface ImageQuality {
  level: QualityLevel;
  mean_lightness: number;
  dark_fraction: number;
  overexposed_fraction: number;
  color_spread: number;
  warnings: QualityWarning[];
}

export interface ColorMatch {
  id: string;
  name_id: string;
  name_en: string;
  hex: string;
  family: string;
  delta_e: number;
}

export interface ColorResult {
  color_name: string;
  color_name_en: string;
  color_id: string;
  family: string;
  measured_hex: string;
  measured_rgb: [number, number, number];
  measured_lab: [number, number, number];
  reference_hex: string;
  delta_e: number;
  alternatives: ColorMatch[];
  quality: ImageQuality;
  region_of_interest: RegionOfInterest;
  image_size: [number, number];
}

export interface ScanResponse {
  scan_id: string;
  profile_type: ProfileType;
  color: ColorResult;
  /** Phase 3I.3: surface-color estimate next to the measurement; only for camera photos (never for gallery/Inspector pixels). */
  recognition?: import('../services/colorIdentity').ColorRecognition;
}

export interface ExplainResponse {
  source: 'ai' | 'fallback';
  model: string | null;
  /** Where the AI ran (absent for templates). */
  via?: 'laptop' | 'local';
  object_name: string | null;
  explanation: string;
  personalized_note: string | null;
  recommendation: string | null;
  fallback_reason: string | null;
  color: ColorResult;
  latency_ms: number;
}

export interface HistoryItem {
  id: string;
  objectName: string | null;
  colorName: string;
  hex: string;
  family: string;
  timestamp: number;
  explanation: string;
  personalizedNote: string | null;
  explanationSource: 'ai' | 'fallback';
}

export type PhotoSource = 'camera' | 'gallery';

/** A captured or picked photo waiting to be analysed. Lives only in memory. */
export interface CapturedPhoto {
  uri: string;
  width: number;
  height: number;
  roi: RegionOfInterest;
  /** Missing = camera (the pre-Phase-2 default). */
  source?: PhotoSource;
}

/** The measured color, copied from a ColorResult. Never recomputed or edited afterwards. */
export interface ColorMeasurement {
  name: string;
  hex: string;
  rgb: [number, number, number];
  lab: [number, number, number];
  family: string;
  quality: QualityLevel;
  /** Indonesian warning messages from the Color Engine. */
  warnings: string[];
}

/** Something with a measured color: a fresh scan, a gallery pick or a saved object. */
export interface ColorSubject {
  measurement: ColorMeasurement;
  imageUri?: string;
  roi?: RegionOfInterest;
  source: PhotoSource;
  objectName?: string | null;
  aiExplanation?: string | null;
  originalScanId?: string;
  scannedAt: number;
  /** Set when the subject is an object already in the library. */
  savedObjectId?: string;
}

export interface ColorCollection {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface SavedObject {
  id: string;
  /** null = "Tanpa koleksi". */
  collectionId: string | null;
  name: string;
  /** file:// URI of an app-owned thumbnail in files/objects. */
  imageUri?: string;
  roi?: RegionOfInterest;
  color: ColorMeasurement;
  source: PhotoSource;
  originalScanId?: string;
  scannedAt: number;
  aiExplanation?: string;
  note?: string;
  createdAt: number;
  updatedAt: number;
}

export interface LibraryData {
  version: 1;
  collections: ColorCollection[];
  objects: SavedObject[];
}

export type ComparisonCategory = 'very_similar' | 'similar' | 'different' | 'uncertain';

export interface ColorComparison {
  deltaE: number | null;
  /** Category from ΔE alone, also when quality makes the final category 'uncertain'. */
  measuredCategory: Exclude<ComparisonCategory, 'uncertain'> | null;
  category: ComparisonCategory;
  explanation: string;
  warnings: string[];
  personalNote: string | null;
}

// My Color DNA: only what the user explicitly reported. Stored under 'berwarna.dna.v1'.
export interface DifficultyColor {
  /** Id in the reference palette (constants/colors.json). */
  colorId: string;
  name: string;
  hex: string;
}

export type DifficultyStatus = 'difficult' | 'not_difficult';
export type DifficultySource = 'manual' | 'comparison_feedback' | 'scan_feedback';

export interface ColorDifficultyPair {
  id: string;
  /** Always stored in palette-id order, so A/B and B/A are the same pair. */
  colorA: DifficultyColor;
  colorB: DifficultyColor;
  status: DifficultyStatus;
  source: DifficultySource;
  createdAt: number;
  updatedAt: number;
}

export interface DnaData {
  version: 1;
  pairs: ColorDifficultyPair[];
  preferences: { includePersonalNotes: boolean };
  updatedAt: number;
}
