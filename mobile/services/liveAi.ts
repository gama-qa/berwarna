/**
 * Phase 3F glue: snapshot -> measure THE SNAPSHOT -> context -> on-device Qwen -> validation. Everything decided
 * here is in services/liveAiCore.ts (pure, tested); this file only touches the camera, the decoder and the model.
 * Nothing leaves the phone: the model is llama.rn (services/localAi.ts), there is no server request.
 */
import type { CameraRef } from 'react-native-vision-camera';

import colorsJson from '@/constants/colors.json';
import { RUNTIME } from '@/constants/model';
import { BerwarnaNative } from '@/modules/berwarna-native';
import { base64ToBytes } from '@/services/colorEngine';
import {
  buildFollowUpMessage,
  buildSceneMessage,
  configureColorVocabulary,
  fallbackInsight,
  followUpSchema,
  FOLLOW_UP_FALLBACK,
  INSIGHT_TASK,
  insightSchema,
  LIVE_SYSTEM_PROMPT,
  measureScene,
  validateFollowUp,
  validateInsight,
  type Exchange,
  type FollowUpAnswer,
  type LiveAIContext,
  type LiveAIInsight,
  type SceneRegion,
  type ScannerMode,
} from '@/services/liveAiCore';
import { LIVE_PERF_LOG } from '@/services/liveScan';
import { LocalAiError, runLiveCompletion } from '@/services/localAi';
import { getModelPaths, getModelState } from '@/services/modelManager';
import { palette } from '@/services/scan';
import type { RegionOfInterest } from '@/types';

configureColorVocabulary((colorsJson as unknown as { colors: { name_id: string; family: string }[] }).colors);

/** Decoding limit for the snapshot (the model sees 384 px; Live Scan measures a coarse grid): keeps memory and time small. */
const SNAPSHOT_MAX_PIXELS = 400_000;

export type AiError = 'not_ready' | 'timeout' | 'unavailable' | 'no_regions' | 'invalid';

export const aiReady = () => getModelState().status === 'ready';

/** One preview snapshot of the current view, as a temporary JPEG. Null when the preview cannot provide one. */
export async function snapshotToFile(camera: CameraRef | null | undefined): Promise<string | null> {
  if (!camera) return null;
  try {
    const image = await camera.takeSnapshot();
    const path = await image.saveToTemporaryFileAsync('jpg', 85);
    try {
      image.dispose();
    } catch {
      // already released
    }
    return path.startsWith('file://') ? path : `file://${path}`;
  } catch {
    return null;
  }
}

/** The scene, measured from the snapshot itself with the Color Engine, so image and numbers are the same moment. */
export async function measureSnapshotFile(uri: string, mode: ScannerMode, reticle: RegionOfInterest): Promise<SceneRegion[]> {
  const decoded = await BerwarnaNative.decodeImageRgb(uri, SNAPSHOT_MAX_PIXELS);
  return measureScene({ width: decoded.width, height: decoded.height, data: base64ToBytes(decoded.data) }, mode, palette, reticle);
}

function errorKind(error: unknown): AiError {
  return error instanceof LocalAiError && error.code === 'timeout' ? 'timeout' : 'unavailable';
}

export interface InsightRun {
  insight: LiveAIInsight;
  error: AiError | null;
  latencyMs: number | null;
  promptTokens: number | null;
  predictedTokens: number | null;
}

/** Runs the model for one scene. Never throws: any failure becomes the deterministic fallback plus the reason. */
export async function runInsight(ctx: LiveAIContext, imageUri: string | null): Promise<InsightRun> {
  try {
    const out = await runLiveCompletion(getModelPaths(), {
      system: LIVE_SYSTEM_PROMPT,
      text: buildSceneMessage(ctx, INSIGHT_TASK),
      imageUri,
      schema: insightSchema(ctx),
      maxTokens: RUNTIME.liveInsightTokens,
    });
    const insight = validateInsight(out.content, ctx);
    if (LIVE_PERF_LOG && !insight) console.log(`[LiveAI] unusable output: ${JSON.stringify(out.content.slice(0, 400))}`);
    if (LIVE_PERF_LOG) console.log(`[LiveAI] insight ${out.latencyMs} ms, prompt ${out.promptTokens} tok, answer ${out.predictedTokens} tok, valid ${!!insight}, dropped ${insight?.dropped.join(',') || '-'}`);
    return insight
      ? { insight, error: null, latencyMs: out.latencyMs, promptTokens: out.promptTokens, predictedTokens: out.predictedTokens }
      : { insight: fallbackInsight(ctx), error: 'invalid', latencyMs: out.latencyMs, promptTokens: out.promptTokens, predictedTokens: out.predictedTokens };
  } catch (error) {
    return { insight: fallbackInsight(ctx), error: errorKind(error), latencyMs: null, promptTokens: null, predictedTokens: null };
  }
}

export interface FollowUpRun {
  answer: FollowUpAnswer;
  error: AiError | null;
  latencyMs: number | null;
}

/** A text-only answer about the SAME analyzed scene (no new snapshot, no new measurement). */
export async function runFollowUp(ctx: LiveAIContext, history: Exchange[], question: string): Promise<FollowUpRun> {
  try {
    const out = await runLiveCompletion(getModelPaths(), {
      system: LIVE_SYSTEM_PROMPT,
      text: buildFollowUpMessage(ctx, history, question),
      imageUri: null,
      schema: followUpSchema(ctx),
      maxTokens: RUNTIME.followUpTokens,
    });
    const answer = validateFollowUp(out.content, ctx);
    if (LIVE_PERF_LOG && answer.source === 'fallback') console.log(`[LiveAI] unusable follow-up: ${JSON.stringify(out.content.slice(0, 300))}`);
    if (LIVE_PERF_LOG) console.log(`[LiveAI] follow-up ${out.latencyMs} ms, answer ${out.predictedTokens} tok, source ${answer.source}`);
    return { answer, error: null, latencyMs: out.latencyMs };
  } catch (error) {
    return { answer: { answer: FOLLOW_UP_FALLBACK, regionIds: [], needsNewAnalysis: false, source: 'fallback', dropped: [] }, error: errorKind(error), latencyMs: null };
  }
}
