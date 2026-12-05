import {
  Clock,
  GitBranch,
  Image,
  Keyboard,
  MessageSquare,
  MousePointer2,
  Move,
  Repeat,
  Type,
} from "lucide-react";
import { useT } from "../i18n";
import type { MacroAction } from "./types";

type Props = {
  disabled?: boolean;
  onInsert: (kind: MacroAction["type"]) => void;
  filterQuery?: string;
  onFilterChange?: (query: string) => void;
  onStartRecord?: () => void;
  recording?: boolean;
};

const RAIL: {
  kind: MacroAction["type"];
  icon: typeof MousePointer2;
  labelKey: string;
}[] = [
  { kind: "mouse.click", icon: MousePointer2, labelKey: "macros.menu.add.click" },
  { kind: "key.tap", icon: Keyboard, labelKey: "macros.menu.add.key" },
  { kind: "text.type", icon: Type, labelKey: "macros.action.title.textType" },
  { kind: "delay", icon: Clock, labelKey: "macros.menu.add.delay" },
  { kind: "mouse.move", icon: Move, labelKey: "macros.menu.add.move" },
  { kind: "control.while", icon: Repeat, labelKey: "macros.menu.add.while" },
  { kind: "control.if", icon: GitBranch, labelKey: "macros.menu.add.if" },
  { kind: "screen.image", icon: Image, labelKey: "macros.menu.add.screenImage" },
  {
    kind: "meta.comment",
    icon: MessageSquare,
    labelKey: "macros.action.title.metaComment",
  },
];

/** Horizontal mockup strip: AJOUTER + chips + Filtrer + Enregistrer. */
export function ActionInsertRail({
  disabled,
  onInsert,
  filterQuery = "",
  onFilterChange,
  onStartRecord,
  recording = false,
}: Props) {
  const t = useT();
  return (
    <div
      className="action-insert-rail"
      role="toolbar"
      aria-label={t("macros.menu.add.railAria")}
    >
      <div className="action-insert-rail-main">
        <span className="action-insert-rail-label">
          {t("macros.menu.add.railLabel")}
        </span>
        <div className="action-insert-rail-chips">
          {RAIL.map(({ kind, icon: Icon, labelKey }) => {
            const label = t(labelKey);
            return (
              <button
                key={kind}
                type="button"
                className="action-insert-rail-btn"
                disabled={disabled}
                title={label}
                aria-label={label}
                onClick={() => onInsert(kind)}
              >
                <Icon size={14} aria-hidden />
                <span className="action-insert-rail-btn-text">{label}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="action-insert-rail-tools">
        {onFilterChange ? (
          <input
            type="search"
            className="action-insert-rail-filter"
            value={filterQuery}
            disabled={disabled}
            placeholder={t("macros.menu.add.filterPlaceholder")}
            aria-label={t("macros.menu.add.filterPlaceholder")}
            onChange={(e) => onFilterChange(e.target.value)}
          />
        ) : null}
        {onStartRecord ? (
          <button
            type="button"
            className={[
              "caster-btn",
              "action-insert-rail-record",
              recording ? "is-recording" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            disabled={disabled && !recording}
            onClick={onStartRecord}
          >
            {t("macros.menu.add.record")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
