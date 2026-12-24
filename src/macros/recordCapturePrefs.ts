const STORAGE_KEY = "macro.recordOptions";

export type RecordCaptureSource = "both" | "mouse" | "keyboard";

export type RecordCapturePrefs = {
  source: RecordCaptureSource;
  ignoreMouseMoves: boolean;
  cleanup: boolean;
  windowRelative: boolean;
  moveThresholdPx: number;
  roundCoordsPx: number;
  dropDelayBelowMs: number;
  sampleHz: number;
  referenceRelative: boolean;
  refX: number;
  refY: number;
};

export const DEFAULT_RECORD_CAPTURE_PREFS: RecordCapturePrefs = {
  source: "both",
  ignoreMouseMoves: true,
  cleanup: true,
  windowRelative: false,
  moveThresholdPx: 8,
  roundCoordsPx: 0,
  dropDelayBelowMs: 0,
  sampleHz: 0,
  referenceRelative: false,
  refX: 0,
  refY: 0,
};

function isSource(v: unknown): v is RecordCaptureSource {
  return v === "both" || v === "mouse" || v === "keyboard";
}

export function loadRecordCapturePrefs(): RecordCapturePrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_RECORD_CAPTURE_PREFS };
    const parsed = JSON.parse(raw) as Partial<RecordCapturePrefs>;
    return {
      source: isSource(parsed.source)
        ? parsed.source
        : DEFAULT_RECORD_CAPTURE_PREFS.source,
      ignoreMouseMoves:
        typeof parsed.ignoreMouseMoves === "boolean"
          ? parsed.ignoreMouseMoves
          : DEFAULT_RECORD_CAPTURE_PREFS.ignoreMouseMoves,
      cleanup:
        typeof parsed.cleanup === "boolean"
          ? parsed.cleanup
          : DEFAULT_RECORD_CAPTURE_PREFS.cleanup,
      windowRelative:
        typeof parsed.windowRelative === "boolean"
          ? parsed.windowRelative
          : DEFAULT_RECORD_CAPTURE_PREFS.windowRelative,
      moveThresholdPx:
        typeof parsed.moveThresholdPx === "number" &&
        Number.isFinite(parsed.moveThresholdPx)
          ? Math.max(1, Math.min(64, Math.floor(parsed.moveThresholdPx)))
          : DEFAULT_RECORD_CAPTURE_PREFS.moveThresholdPx,
      roundCoordsPx:
        typeof parsed.roundCoordsPx === "number" &&
        Number.isFinite(parsed.roundCoordsPx)
          ? Math.max(0, Math.min(20, Math.floor(parsed.roundCoordsPx)))
          : DEFAULT_RECORD_CAPTURE_PREFS.roundCoordsPx,
      dropDelayBelowMs:
        typeof parsed.dropDelayBelowMs === "number" &&
        Number.isFinite(parsed.dropDelayBelowMs)
          ? Math.max(0, Math.floor(parsed.dropDelayBelowMs))
          : DEFAULT_RECORD_CAPTURE_PREFS.dropDelayBelowMs,
      sampleHz:
        typeof parsed.sampleHz === "number" && Number.isFinite(parsed.sampleHz)
          ? Math.max(0, Math.min(240, Math.floor(parsed.sampleHz)))
          : DEFAULT_RECORD_CAPTURE_PREFS.sampleHz,
      referenceRelative:
        typeof parsed.referenceRelative === "boolean"
          ? parsed.referenceRelative
          : DEFAULT_RECORD_CAPTURE_PREFS.referenceRelative,
      refX:
        typeof parsed.refX === "number" && Number.isFinite(parsed.refX)
          ? Math.round(parsed.refX)
          : DEFAULT_RECORD_CAPTURE_PREFS.refX,
      refY:
        typeof parsed.refY === "number" && Number.isFinite(parsed.refY)
          ? Math.round(parsed.refY)
          : DEFAULT_RECORD_CAPTURE_PREFS.refY,
    };
  } catch {
    return { ...DEFAULT_RECORD_CAPTURE_PREFS };
  }
}

export function saveRecordCapturePrefs(prefs: RecordCapturePrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore quota / private mode */
  }
}

/** Args for Tauri `start_record` from UI prefs. */
export function recordPrefsToStartArgs(prefs: RecordCapturePrefs) {
  return {
    replace: false as const,
    mouseOnly: prefs.source === "mouse",
    keyboardOnly: prefs.source === "keyboard",
    ignoreMouseMoves: prefs.ignoreMouseMoves,
    mergeDelayBelowMs: prefs.cleanup ? 40 : 0,
    normalizeDelayMs: prefs.cleanup ? 10 : 0,
    windowRelative: prefs.windowRelative && !prefs.referenceRelative,
    moveThresholdPx: prefs.moveThresholdPx,
    roundCoordsPx: prefs.roundCoordsPx,
    dropDelayBelowMs: prefs.dropDelayBelowMs,
    sampleHz: prefs.sampleHz,
    referenceRelative: prefs.referenceRelative,
    refX: prefs.refX,
    refY: prefs.refY,
  };
}
