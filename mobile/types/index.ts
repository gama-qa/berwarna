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
}

export interface ExplainResponse {
  source: 'ai' | 'fallback';
  model: string | null;
  object_name: string | null;
  explanation: string;
  personalized_note: string | null;
  recommendation: string | null;
  fallback_reason: string | null;
  color: ColorResult;
  latency_ms: number;
}

export interface AIStatus {
  ollama_reachable: boolean;
  model: string;
  model_installed: boolean;
  vision_supported: boolean | null;
  ready: boolean;
  detail: string | null;
}

export interface HealthResponse {
  status: 'ok';
  color_engine: 'ok';
  reference_colors: number;
  ai: AIStatus | null;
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

/** A captured photo waiting to be analysed. Lives only in memory. */
export interface CapturedPhoto {
  uri: string;
  width: number;
  height: number;
  roi: RegionOfInterest;
}
