/**
 * State machine of Live Scan's "Analisis dengan AI" (Phase 3F). One request at a time; every response is checked
 * against the scene and personalization it was built for and is discarded when either has changed.
 * On demand only: a tap starts one snapshot and one inference. There is no automatic mode (see docs section 15).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { CameraRef } from 'react-native-vision-camera';

import { BerwarnaNative } from '@/modules/berwarna-native';
import {
  measureSnapshotFile,
  runFollowUp,
  runInsight,
  snapshotToFile,
  type AiError,
} from '@/services/liveAi';
import {
  appendExchange,
  buildLiveAiContext,
  contextRevisionOf,
  createAiGate,
  type Exchange,
  type LiveAIContext,
  type LiveAIInsight,
  type SceneRegion,
  type ScannerMode,
} from '@/services/liveAiCore';
import { cancelAi, resolveAiSource } from '@/services/aiSource';
import type { PersonalColorMemory } from '@/services/personalMemory';
import type { RegionOfInterest } from '@/types';

export interface AiState {
  open: boolean;
  phase: 'idle' | 'processing' | 'done';
  context: LiveAIContext | null;
  insight: LiveAIInsight | null;
  /** The snapshot the analysis was made from, shown while the sheet is open; deleted when it closes. */
  thumbUri: string | null;
  error: AiError | null;
  latencyMs: number | null;
  /** True when the model could not receive an image and only the measurements were explained. */
  textOnly: boolean;
  exchanges: Exchange[];
  asking: boolean;
  askNote: string | null;
  needsNewAnalysis: boolean;
}

const IDLE: AiState = {
  open: false,
  phase: 'idle',
  context: null,
  insight: null,
  thumbUri: null,
  error: null,
  latencyMs: null,
  textOnly: false,
  exchanges: [],
  asking: false,
  askNote: null,
  needsNewAnalysis: false,
};

const toPath = (uri: string) => decodeURIComponent(uri.replace(/^file:\/\//, ''));

export function useLiveAi(args: {
  cameraRef: RefObject<CameraRef | null>;
  memory: PersonalColorMemory;
  mode: ScannerMode;
  /** The reticle as a normalized ROI of the view, used for single mode and as the flat-scene fallback. */
  reticle: RegionOfInterest | null;
  /** The stabilized live measurements, used only when no snapshot can be taken. */
  liveScene: SceneRegion[];
  /** Camera running (focused, foreground, permitted). */
  active: boolean;
}) {
  const [state, setState] = useState<AiState>(IDLE);
  const gate = useMemo(() => createAiGate(0), []);
  const epoch = useRef(0);
  const latest = useRef(args);
  latest.current = args;
  const stateRef = useRef(state);
  stateRef.current = state;
  const thumb = useRef<string | null>(null);

  const dropThumb = useCallback(() => {
    if (thumb.current) BerwarnaNative.deleteFile(toPath(thumb.current));
    thumb.current = null;
  }, []);

  /** Throws away whatever is running or shown: used when the scene, the mode or the personal data stop matching. */
  const invalidate = useCallback(() => {
    epoch.current++;
    if (gate.busy) {
      gate.cancel();
      cancelAi();
    }
    dropThumb();
    setState(IDLE);
  }, [gate, dropThumb]);

  const revision = contextRevisionOf(args.memory);
  useEffect(() => {
    invalidate();
  }, [revision, args.mode, args.active, invalidate]);
  useEffect(() => () => invalidate(), [invalidate]);

  const analyze = useCallback(async () => {
    const a = latest.current;
    if (gate.busy) {
      setState((s) => ({ ...s, open: true })); // already running: just show it
      return;
    }
    setState({ ...IDLE, open: true, phase: 'processing' });
    const mine = epoch.current;
    // May show the dialog for an unreachable laptop; follow-ups reuse this decision and never ask again.
    const source = await resolveAiSource(true);
    if (epoch.current !== mine) return; // closed or invalidated while waiting
    if (source === 'none') {
      setState({ ...IDLE, open: true, phase: 'done', error: 'not_ready' });
      return;
    }
    const begun = gate.begin('manual', Date.now(), true);
    if (!begun.ok) {
      setState((s) => ({ ...s, open: true })); // already running: just show it
      return;
    }
    const id = begun.id;
    const current = () => gate.isCurrent(id) && epoch.current === mine;
    dropThumb();
    setState({ ...IDLE, open: true, phase: 'processing' });
    try {
      const capturedAt = Date.now();
      const file = await snapshotToFile(a.cameraRef.current);
      let regions: SceneRegion[] = [];
      let hasImage = false;
      if (file && a.reticle) {
        try {
          regions = await measureSnapshotFile(file, a.mode, a.reticle);
          hasImage = regions.length > 0;
        } catch {
          regions = [];
        }
      }
      if (!hasImage) regions = a.liveScene; // text-only: the stabilized live measurements, never mixed with an image
      if (file && hasImage) thumb.current = file;
      else if (file) BerwarnaNative.deleteFile(toPath(file));
      if (!current()) {
        dropThumb();
        return;
      }
      if (!regions.some((r) => r.result.quality.level !== 'poor')) {
        dropThumb();
        setState({ ...IDLE, open: true, phase: 'done', error: 'no_regions' });
        return;
      }
      const context = buildLiveAiContext({
        requestId: `req-${capturedAt.toString(36)}-${id}`,
        capturedAt,
        mode: a.mode,
        hasImage,
        regions,
        memory: a.memory,
        now: Date.now(),
      });
      setState((s) => ({ ...s, context, thumbUri: hasImage ? file : null, textOnly: !hasImage }));
      const run = await runInsight(context, hasImage ? file : null);
      if (!current()) {
        dropThumb();
        return;
      }
      setState((s) => ({
        ...s,
        phase: 'done',
        insight: run.insight,
        error: run.error,
        latencyMs: run.latencyMs,
        exchanges: [],
        needsNewAnalysis: false,
      }));
      // closed while it ran: the snapshot is not needed any more
      if (!stateRef.current.open) dropThumb();
    } finally {
      gate.finish(id, Date.now());
    }
  }, [gate, dropThumb]);

  const ask = useCallback(
    async (question: string) => {
      const s = stateRef.current;
      const text = question.trim().slice(0, 200);
      if (!s.context || s.phase !== 'done' || !text) return;
      const begun = gate.begin('ask', Date.now(), true);
      if (!begun.ok) return;
      const id = begun.id;
      const mine = epoch.current;
      setState((prev) => ({ ...prev, asking: true, askNote: null, needsNewAnalysis: false }));
      try {
        const run = await runFollowUp(s.context, s.exchanges, text);
        if (!gate.isCurrent(id) || epoch.current !== mine) return;
        setState((prev) => ({
          ...prev,
          asking: false,
          exchanges: run.answer.source === 'qwen' ? appendExchange(prev.exchanges, text, run.answer.answer) : prev.exchanges,
          askNote: run.answer.source === 'qwen' ? null : run.answer.answer,
          needsNewAnalysis: run.answer.needsNewAnalysis,
        }));
      } finally {
        gate.finish(id, Date.now());
      }
    },
    [gate],
  );

  const open = useCallback(() => setState((s) => ({ ...s, open: true })), []);
  const close = useCallback(() => {
    setState((s) => ({ ...s, open: false, thumbUri: s.phase === 'processing' ? s.thumbUri : null }));
    if (stateRef.current.phase !== 'processing') dropThumb();
  }, [dropThumb]);

  return { state, analyze, ask, open, close, cancel: invalidate };
}
