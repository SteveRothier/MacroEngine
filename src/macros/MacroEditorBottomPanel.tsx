import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Pause, Play, TriangleAlert } from "lucide-react";
import { useRunSessionTimer } from "../app/RunSessionTimerContext";
import { useT } from "../i18n";
import type { ActionIssue } from "./validateMacroActions";
import { MacroJournalPreview } from "./MacroJournalPreview";
import { RuntimeVarsPanel } from "./RuntimeVarsPanel";
import type { MacroAction } from "./types";
import {
  getRunById,
  listRunHistory,
  type MacroRunSummary,
} from "./runHistory";
import { diffRuns } from "./runCompare";
import type { ActionPath } from "./types";
import type { JournalLine } from "../runs/useEngineLog";
import { JournalLogLine } from "../runs/JournalLogLine";
import type { StatusBarState } from "../ui/shell";

type TabId =
  | "journal"
  | "variables"
  | "timeline"
  | "compare"
  | "tests"
  | "errors"
  | "perf";

const STORAGE_KEY = "caster.macro.bottomPanel";

type Stored = { open: boolean; height: number; tab: TabId };

function loadStored(): Stored {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { open: false, height: 180, tab: "journal" };
    const parsed = JSON.parse(raw) as Partial<Stored>;
    const tab = (parsed.tab as string) || "journal";
    return {
      open: Boolean(parsed.open),
      height: Math.max(120, Math.min(420, Number(parsed.height) || 180)),
      tab: tab as TabId,
    };
  } catch {
    return { open: false, height: 180, tab: "journal" };
  }
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return String(ts);
  }
}

type Props = {
  actions: MacroAction[];
  issues: ActionIssue[];
  running?: boolean;
  macroId?: string;
  /** Bump when a run starts/ends to refresh history lists. */
  historyTick?: number;
  activeRunId?: string | null;
  journalLines?: JournalLine[];
  onClearJournal?: () => void;
  journalHighlight?: string | null;
  /** Open panel on journal tab (from shell shortcuts). */
  journalFocusToken?: number;
  onSelectIssue?: (issue: ActionIssue) => void;
  onSelectPath?: (path: ActionPath) => void;
  /** Fused status strip (replaces RunJournalDock footer while editing a macro). */
  statusState?: StatusBarState;
  statusLabel?: string | null;
  hotkeyHint?: string | null;
  paused?: boolean;
  selectedPath?: ActionPath | null;
  onDebugStep?: () => void;
  onDebugResume?: () => void;
  onDebugUntil?: () => void;
  onDebugGroup?: () => void;
  onDebugSkip?: () => void;
  visibleTabs?: string[];
};

export function MacroEditorBottomPanel({
  actions,
  issues,
  running = false,
  macroId,
  historyTick = 0,
  activeRunId = null,
  journalLines = [],
  onClearJournal,
  journalHighlight = null,
  journalFocusToken = 0,
  onSelectIssue,
  onSelectPath,
  statusState = "idle",
  statusLabel = null,
  hotkeyHint = null,
  paused = false,
  selectedPath = null,
  onDebugStep,
  onDebugResume,
  onDebugUntil,
  onDebugGroup,
  onDebugSkip,
  visibleTabs,
}: Props) {
  const t = useT();
  const timerLabel = useRunSessionTimer();
  const [stored, setStored] = useState<Stored>(() => loadStored());
  const { open, height, tab } = stored;
  const runLabel =
    statusLabel?.trim() ||
    (statusState === "running"
      ? t("shell.exec.running")
      : statusState === "paused"
        ? t("shell.exec.paused")
        : statusState === "error"
          ? t("shell.errorTitle")
          : t("shell.exec.ready"));
  const statusDotClass =
    statusState === "running"
      ? "is-running"
      : statusState === "paused"
        ? "is-paused"
        : statusState === "error"
          ? "is-error"
          : "is-ready";
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [compareA, setCompareA] = useState<string | null>(null);
  const [compareB, setCompareB] = useState<string | null>(null);

  useEffect(() => {
    if (!journalFocusToken) return;
    setStored((s) => ({ ...s, open: true, tab: "journal" }));
  }, [journalFocusToken]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  }, [stored]);

  const history = useMemo(
    () => listRunHistory(macroId),
    [macroId, historyTick],
  );

  useEffect(() => {
    if (activeRunId) setSelectedRunId(activeRunId);
    else if (!selectedRunId && history[0]) setSelectedRunId(history[0].id);
  }, [activeRunId, history, selectedRunId]);

  const selectedRun: MacroRunSummary | null = useMemo(() => {
    const id = selectedRunId ?? activeRunId;
    if (!id) return history[0] ?? null;
    return getRunById(id) ?? history.find((r) => r.id === id) ?? null;
  }, [selectedRunId, activeRunId, history, historyTick]);

  useEffect(() => {
    if (history.length < 2) return;
    if (!compareA && history[0]) setCompareA(history[0].id);
    if (!compareB && history[1]) setCompareB(history[1].id);
  }, [history, compareA, compareB]);

  const compareDiff = useMemo(() => {
    const a =
      (compareA && (getRunById(compareA) ?? history.find((r) => r.id === compareA))) ||
      null;
    const b =
      (compareB && (getRunById(compareB) ?? history.find((r) => r.id === compareB))) ||
      null;
    if (!a || !b) return null;
    return diffRuns(a, b);
  }, [compareA, compareB, history, historyTick]);

  const tabs: { id: TabId; label: string }[] = [
    { id: "journal", label: t("macros.bottomPanel.journal") },
    { id: "variables", label: t("macros.bottomPanel.variables") },
    { id: "timeline", label: t("macros.bottomPanel.timeline") },
    { id: "compare", label: t("macros.bottomPanel.compare") },
    { id: "tests", label: t("macros.bottomPanel.tests") },
    { id: "errors", label: t("macros.bottomPanel.errors") },
    { id: "perf", label: t("macros.bottomPanel.perf") },
  ].filter((item): item is { id: TabId; label: string } =>
    !visibleTabs || visibleTabs.includes(item.id),
  );

  const errorIssues = issues.filter((i) => i.severity === "error");
  const runFailures = selectedRun?.failures ?? [];
  const testsRuns = history.filter((r) => r.dryRun);
  const perfAvg =
    history.filter((r) => r.durationMs != null).length > 0
      ? Math.round(
          history
            .filter((r) => r.durationMs != null)
            .reduce((s, r) => s + (r.durationMs ?? 0), 0) /
            history.filter((r) => r.durationMs != null).length,
        )
      : null;
  const perfFreq =
    history.length >= 2
      ? Math.round(
          (history.length /
            Math.max(
              1 / 60,
              (history[0]!.startedAt - history[history.length - 1]!.startedAt) /
                60000,
            )) *
            10,
        ) / 10
      : null;
  const divergentOnB = useMemo(() => {
    if (!compareDiff || !compareB) return new Set<string>();
    if (selectedRun?.id !== compareB) return new Set<string>();
    return new Set(
      compareDiff.rows.filter((r) => r.divergent).map((r) => r.pathLabel),
    );
  }, [compareDiff, compareB, selectedRun?.id]);
  const journalDiffNeedles = useMemo(() => {
    if (!compareDiff) return [] as string[];
    return compareDiff.rows.filter((r) => r.divergent).map((r) => r.pathLabel);
  }, [compareDiff]);

  const runSelect = (
    <label className="macro-editor-bottom-run-select">
      <span>{t("macros.bottomPanel.runSelect")}</span>
      <select
        value={selectedRun?.id ?? ""}
        onChange={(e) => setSelectedRunId(e.target.value || null)}
        disabled={history.length === 0}
      >
        {history.length === 0 ? (
          <option value="">{t("macros.bottomPanel.runEmpty")}</option>
        ) : (
          history.map((r) => (
            <option key={r.id} value={r.id}>
              {formatTime(r.startedAt)}
              {r.dryRun ? ` · ${t("macros.toolbar.dryRun")}` : ""}
              {r.durationMs != null ? ` · ${r.durationMs} ms` : ""}
            </option>
          ))
        )}
      </select>
    </label>
  );

  return (
    <div
      className={[
        "macro-editor-bottom-panel",
        open ? "is-open" : "is-collapsed",
      ]
        .filter(Boolean)
        .join(" ")}
      style={open ? { height } : undefined}
    >
      {open ? (
        <>
          <div
            className="macro-editor-bottom-resize"
            onPointerDown={(e) => {
              e.preventDefault();
              const startY = e.clientY;
              const startH = height;
              const onMove = (ev: PointerEvent) => {
                const next = Math.max(
                  120,
                  Math.min(420, startH + (startY - ev.clientY)),
                );
                setStored((s) => ({ ...s, height: next }));
              };
              const onUp = () => {
                window.removeEventListener("pointermove", onMove);
                window.removeEventListener("pointerup", onUp);
              };
              window.addEventListener("pointermove", onMove);
              window.addEventListener("pointerup", onUp);
            }}
          />
          <div className="macro-editor-bottom-panel-body" role="tabpanel">
            {tab === "journal" ? (
              <MacroJournalPreview
                lines={journalLines}
                onClear={onClearJournal ?? (() => undefined)}
                highlightNeedle={journalHighlight}
                highlightNeedles={journalDiffNeedles}
              />
            ) : null}
            {tab === "variables" ? (
              <RuntimeVarsPanel actions={actions} live={running} />
            ) : null}
            {tab === "timeline" ? (
              <div className="macro-editor-bottom-timeline">
                {runSelect}
                {!selectedRun || selectedRun.steps.length === 0 ? (
                  <p className="macro-editor-bottom-stub">
                    {t("macros.bottomPanel.timelineEmpty")}
                  </p>
                ) : (
                  <ul className="macro-editor-bottom-timeline-list">
                    {selectedRun.steps.map((step, i) => (
                      <li
                        key={`${step.pathLabel}-${i}`}
                        className={[
                          step.ok === false
                            ? "is-fail"
                            : step.ok
                              ? "is-ok"
                              : "",
                          divergentOnB.has(step.pathLabel) ? "is-divergent" : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                      >
                        <strong>{step.pathLabel}</strong>
                        <span>
                          {step.durationMs != null
                            ? `${step.durationMs} ms`
                            : "…"}
                        </span>
                        <span>
                          {step.ok === false
                            ? t("macros.bottomPanel.stepFail")
                            : step.ok
                              ? t("macros.bottomPanel.stepOk")
                              : "—"}
                          {step.detail ? ` · ${step.detail}` : ""}
                          {step.condition ? ` · ${step.condition}` : ""}
                          {divergentOnB.has(step.pathLabel)
                            ? ` · ${t("macros.bottomPanel.compareDiffMark")}`
                            : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
            {tab === "compare" ? (
              <div className="macro-editor-bottom-compare">
                {history.length < 2 ? (
                  <p className="macro-editor-bottom-stub">
                    {t("macros.bottomPanel.compareNeedTwo")}
                  </p>
                ) : (
                  <>
                    <div className="macro-editor-bottom-compare-picks">
                      <label>
                        <span>A</span>
                        <select
                          value={compareA ?? ""}
                          onChange={(e) => setCompareA(e.target.value || null)}
                        >
                          {history.map((r) => (
                            <option key={r.id} value={r.id}>
                              {formatTime(r.startedAt)}
                              {r.durationMs != null
                                ? ` · ${r.durationMs} ms`
                                : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span>B</span>
                        <select
                          value={compareB ?? ""}
                          onChange={(e) => setCompareB(e.target.value || null)}
                        >
                          {history.map((r) => (
                            <option key={r.id} value={r.id}>
                              {formatTime(r.startedAt)}
                              {r.durationMs != null
                                ? ` · ${r.durationMs} ms`
                                : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    {compareDiff ? (
                      <>
                        <dl className="macro-editor-bottom-perf-grid">
                          <div>
                            <dt>{t("macros.bottomPanel.compareDelta")}</dt>
                            <dd>
                              {compareDiff.summary.deltaDurationMs != null
                                ? `${compareDiff.summary.deltaDurationMs >= 0 ? "+" : ""}${compareDiff.summary.deltaDurationMs} ms`
                                : "—"}
                            </dd>
                          </div>
                          <div>
                            <dt>{t("macros.bottomPanel.compareDivergent")}</dt>
                            <dd>{compareDiff.summary.divergentCount}</dd>
                          </div>
                          <div>
                            <dt>{t("macros.bottomPanel.perfFail")} A / B</dt>
                            <dd>
                              {compareDiff.summary.failsA} /{" "}
                              {compareDiff.summary.failsB}
                            </dd>
                          </div>
                          <div>
                            <dt>{t("macros.bottomPanel.perfSteps")} A / B</dt>
                            <dd>
                              {compareDiff.summary.stepsA} /{" "}
                              {compareDiff.summary.stepsB}
                            </dd>
                          </div>
                        </dl>
                        <ul className="macro-editor-bottom-compare-list">
                          {compareDiff.rows.map((row) => {
                            const maxDur = Math.max(
                              row.durationA ?? 0,
                              row.durationB ?? 0,
                              1,
                            );
                            return (
                            <li
                              key={row.pathLabel}
                              className={
                                row.divergent ? "is-divergent" : ""
                              }
                            >
                              <button
                                type="button"
                                className="macro-editor-bottom-compare-row"
                                onClick={() =>
                                  row.path.length > 0 &&
                                  onSelectPath?.(row.path)
                                }
                              >
                                <strong>{row.pathLabel}</strong>
                                <span>
                                  {row.durationA ?? "—"} → {row.durationB ?? "—"}
                                  {row.deltaMs != null
                                    ? ` (${row.deltaMs >= 0 ? "+" : ""}${row.deltaMs})`
                                    : ""}
                                </span>
                                <span>
                                  {row.onlyIn
                                    ? t("macros.bottomPanel.compareOnly", {
                                        side: row.onlyIn.toUpperCase(),
                                      })
                                    : `${row.okA === false ? "✗" : row.okA ? "✓" : "—"} / ${row.okB === false ? "✗" : row.okB ? "✓" : "—"}`}
                                  {row.detailA || row.detailB
                                    ? ` · ${row.detailA ?? "—"} → ${row.detailB ?? "—"}`
                                    : ""}
                                  {row.conditionA || row.conditionB
                                    ? ` · ${row.conditionA ?? "—"} → ${row.conditionB ?? "—"}`
                                    : ""}
                                </span>
                                <span className="macro-editor-bottom-compare-bars" aria-hidden>
                                  <i
                                    style={{
                                      width: `${((row.durationA ?? 0) / maxDur) * 100}%`,
                                    }}
                                  />
                                  <i
                                    style={{
                                      width: `${((row.durationB ?? 0) / maxDur) * 100}%`,
                                    }}
                                  />
                                </span>
                              </button>
                            </li>
                            );
                          })}
                        </ul>
                      </>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}
            {tab === "tests" ? (
              <div className="macro-editor-bottom-tests">
                {testsRuns.length === 0 ? (
                  <p className="macro-editor-bottom-stub">
                    {t("macros.bottomPanel.testsEmpty")}
                  </p>
                ) : (
                  <ul className="macro-editor-bottom-timeline-list">
                    {testsRuns.map((r) => (
                      <li
                        key={r.id}
                        className={r.stepsFail > 0 ? "is-fail" : "is-ok"}
                      >
                        <strong>{formatTime(r.startedAt)}</strong>
                        <span>
                          {r.durationMs != null ? `${r.durationMs} ms` : "…"}
                        </span>
                        <span>
                          {r.stepsFail > 0
                            ? t("macros.bottomPanel.stepFail")
                            : t("macros.bottomPanel.stepOk")}
                          {r.logs && r.logs.length > 0
                            ? ` · ${r.logs.slice(-1)[0]}`
                            : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
            {tab === "perf" ? (
              <div className="macro-editor-bottom-perf">
                {runSelect}
                {!selectedRun ? (
                  <p className="macro-editor-bottom-stub">
                    {t("macros.bottomPanel.perfEmpty")}
                  </p>
                ) : (
                  <>
                  <dl className="macro-editor-bottom-perf-grid">
                    <div>
                      <dt>{t("macros.bottomPanel.perfDuration")}</dt>
                      <dd>
                        {selectedRun.durationMs != null
                          ? `${selectedRun.durationMs} ms`
                          : running
                            ? "…"
                            : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt>{t("macros.bottomPanel.perfSteps")}</dt>
                      <dd>{selectedRun.stepsTotal}</dd>
                    </div>
                    <div>
                      <dt>{t("macros.bottomPanel.perfOk")}</dt>
                      <dd>{selectedRun.stepsOk}</dd>
                    </div>
                    <div>
                      <dt>{t("macros.bottomPanel.perfFail")}</dt>
                      <dd>{selectedRun.stepsFail}</dd>
                    </div>
                    <div>
                      <dt>{t("macros.bottomPanel.perfAvg")}</dt>
                      <dd>{perfAvg != null ? `${perfAvg} ms` : "—"}</dd>
                    </div>
                    <div>
                      <dt>{t("macros.bottomPanel.perfFreq")}</dt>
                      <dd>
                        {perfFreq != null ? `${perfFreq} / min` : "—"}
                      </dd>
                    </div>
                  </dl>
                  <ul className="macro-editor-bottom-timeline-list">
                    {[...selectedRun.steps]
                      .filter((s) => s.durationMs != null)
                      .sort((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0))
                      .slice(0, 8)
                      .map((step, i) => (
                        <li key={`${step.pathLabel}-slow-${i}`}>
                          <strong>{step.pathLabel}</strong>
                          <span>{step.durationMs} ms</span>
                          <span>{step.detail ?? ""}</span>
                        </li>
                      ))}
                  </ul>
                  {selectedRun.logs && selectedRun.logs.length > 0 ? (
                    <div className="macro-editor-bottom-run-logs" role="log">
                      {selectedRun.logs.map((line, i) => (
                        <JournalLogLine
                          key={`${i}-${line.slice(0, 24)}`}
                          line={{ text: line, level: "info" }}
                        />
                      ))}
                    </div>
                  ) : null}
                  </>
                )}
              </div>
            ) : null}
            {tab === "errors" ? (
              errorIssues.length === 0 && runFailures.length === 0 ? (
                <p className="macro-editor-bottom-stub">
                  {t("macros.bottomPanel.errorsEmpty")}
                </p>
              ) : (
                <>
                  {runSelect}
                  <ul className="macro-editor-bottom-errors">
                    {runFailures.map((fail, i) => (
                      <li key={`${fail.actionId}-${i}`}>
                        <button
                          type="button"
                          className="macro-editor-bottom-error-btn"
                          onClick={() =>
                            fail.path.length > 0 && onSelectPath?.(fail.path)
                          }
                        >
                          <strong>
                            {t("macros.bottomPanel.errorAction")} {fail.actionId}
                          </strong>
                          <span>
                            {t("macros.bottomPanel.errorPath")}{" "}
                            {fail.path.join(".") || "—"}
                          </span>
                          <span>
                            {t("macros.bottomPanel.errorKind")} {fail.errorKind}
                          </span>
                          <span>
                            {t("macros.bottomPanel.errorMessage")} {fail.message}
                          </span>
                          <span>
                            {t("macros.bottomPanel.errorTime")}{" "}
                            {formatTime(fail.timestampMs)}
                          </span>
                        </button>
                      </li>
                    ))}
                    {errorIssues.map((issue) => (
                      <li key={issue.id}>
                        <button
                          type="button"
                          className="macro-editor-bottom-error-btn"
                          onClick={() => onSelectIssue?.(issue)}
                        >
                          <strong>{issue.pathKey || "—"}</strong>
                          <span>
                            {t(issue.messageKey, issue.messageParams)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )
            ) : null}
          </div>
        </>
      ) : null}

      <div className="macro-editor-bottom-panel-bar">
        <button
          type="button"
          className="macro-editor-bottom-toggle"
          aria-expanded={open}
          aria-label={
            open ? t("macros.bottomPanel.hide") : t("macros.bottomPanel.show")
          }
          title={
            open ? t("macros.bottomPanel.hide") : t("macros.bottomPanel.show")
          }
          onClick={() => setStored((s) => ({ ...s, open: !s.open }))}
        >
          <ChevronDown
            size={14}
            aria-hidden
            className={[
              "macro-editor-bottom-status-chevron",
              open ? "is-open" : "",
            ]
              .filter(Boolean)
              .join(" ")}
          />
        </button>
        <div className="macro-editor-bottom-status" aria-live="polite">
          <span
            className={`caster-status-bar-dot ${statusDotClass}`}
            aria-hidden
          />
          {statusState === "running" ? (
            <Play
              className={`caster-status-bar-icon ${statusDotClass}`}
              size={12}
              aria-hidden
            />
          ) : statusState === "paused" ? (
            <Pause
              className={`caster-status-bar-icon ${statusDotClass}`}
              size={12}
              aria-hidden
            />
          ) : statusState === "error" ? (
            <TriangleAlert
              className={`caster-status-bar-icon ${statusDotClass}`}
              size={12}
              aria-hidden
            />
          ) : null}
          <span className="macro-editor-bottom-status-label">{runLabel}</span>
        </div>
        {running || paused ? (
          <div className="macro-editor-bottom-debug">
            <button
              type="button"
              className="caster-btn caster-btn-ghost"
              onClick={() => onDebugStep?.()}
            >
              {t("macros.bottomPanel.debugStep")}
            </button>
            <button
              type="button"
              className="caster-btn caster-btn-ghost"
              disabled={!paused}
              onClick={() => onDebugResume?.()}
            >
              {t("macros.bottomPanel.debugResume")}
            </button>
            <button
              type="button"
              className="caster-btn caster-btn-ghost"
              disabled={!selectedPath || !onDebugUntil}
              onClick={() => onDebugUntil?.()}
            >
              {t("macros.bottomPanel.debugUntil")}
            </button>
            <button
              type="button"
              className="caster-btn caster-btn-ghost"
              disabled={!selectedPath || !onDebugGroup}
              onClick={() => onDebugGroup?.()}
            >
              {t("macros.bottomPanel.debugGroup")}
            </button>
            <button
              type="button"
              className="caster-btn caster-btn-ghost"
              disabled={!selectedPath || !onDebugSkip}
              onClick={() => onDebugSkip?.()}
            >
              {t("macros.bottomPanel.debugSkip")}
            </button>
          </div>
        ) : (
          <div className="macro-editor-bottom-debug">
            <button
              type="button"
              className="caster-btn caster-btn-ghost"
              onClick={() => onDebugStep?.()}
            >
              {t("macros.bottomPanel.debugStep")}
            </button>
            <button
              type="button"
              className="caster-btn caster-btn-ghost"
              disabled={!selectedPath || !onDebugUntil}
              onClick={() => onDebugUntil?.()}
            >
              {t("macros.bottomPanel.debugUntil")}
            </button>
            <button
              type="button"
              className="caster-btn caster-btn-ghost"
              disabled={!selectedPath || !onDebugGroup}
              onClick={() => onDebugGroup?.()}
            >
              {t("macros.bottomPanel.debugGroup")}
            </button>
            <button
              type="button"
              className="caster-btn caster-btn-ghost"
              disabled={!selectedPath || !onDebugSkip}
              onClick={() => onDebugSkip?.()}
            >
              {t("macros.bottomPanel.debugSkip")}
            </button>
          </div>
        )}
        <div className="macro-editor-bottom-panel-tabs" role="tablist">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={open && tab === item.id}
              className={[
                "macro-editor-bottom-tab",
                open && tab === item.id ? "is-active" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onClick={() =>
                setStored((s) => ({
                  ...s,
                  open: true,
                  tab: item.id,
                }))
              }
            >
              {item.label}
              {item.id === "errors" &&
              errorIssues.length + runFailures.length > 0 ? (
                <span className="macro-editor-bottom-tab-badge">
                  {errorIssues.length + runFailures.length}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <span className="macro-editor-bottom-spacer" />
        {(hotkeyHint || timerLabel) && (
          <div className="macro-editor-bottom-meta-group">
            {hotkeyHint ? (
              <span className="macro-editor-bottom-meta">{hotkeyHint}</span>
            ) : null}
            {timerLabel ? (
              <span className="macro-editor-bottom-timer">{timerLabel}</span>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
