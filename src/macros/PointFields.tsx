import { useState } from "react";
import { Segmented } from "../ui";
import { Tooltip, useToast } from "../ui/shell";
import { WheelNumberInput } from "../ui/WheelNumberInput";
import {
  cancelScreenPick,
  pickScreenPointDetailed,
  type PixelPickPreview,
} from "../pick";
import { PixelPickBanner } from "../ui/PixelPickBanner";
import { useT } from "../i18n";

export type PointFieldsProps = {
  x: number | null | undefined;
  y: number | null | undefined;
  optional?: boolean;
  disabled?: boolean;
  onChangeXY: (x: number | null, y: number | null) => void;
};

export function PointFields({
  x,
  y,
  optional = false,
  disabled,
  onChangeXY,
}: PointFieldsProps) {
  const t = useT();
  const toast = useToast();
  const [picking, setPicking] = useState(false);
  const [pickPreview, setPickPreview] = useState<PixelPickPreview>(null);
  const mode: "cursor" | "position" =
    optional && x == null && y == null ? "cursor" : "position";

  async function onPickScreen() {
    if (disabled) return;
    if (picking) {
      void cancelScreenPick();
      return;
    }
    setPicking(true);
    setPickPreview(null);
    try {
      const result = await pickScreenPointDetailed(setPickPreview);
      if (result.ok) {
        onChangeXY(result.point.x, result.point.y);
      } else if (result.reason !== "cancel") {
        toast.error(t("macros.params.pickCancelled"));
      }
    } finally {
      setPickPreview(null);
      setPicking(false);
    }
  }

  const banner = (
    <PixelPickBanner
      active={picking}
      preview={pickPreview}
      showColor={false}
    />
  );

  const pickButton = (
    <Tooltip side="top" content={t("macros.params.pickScreen")}>
      <button
        type="button"
        className={[
          "caster-btn",
          "caster-btn-ghost",
          "action-props-pick-btn",
          picking ? "is-capturing" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        disabled={disabled}
        aria-label={t("macros.params.pickScreen")}
        aria-pressed={picking}
        onClick={() => void onPickScreen()}
      >
        <span aria-hidden>⌖</span>
      </button>
    </Tooltip>
  );

  if (optional) {
    return (
      <>
        {banner}
        <div className="caster-field" style={{ gridColumn: "1 / -1" }}>
          <div className="action-props-point-mode-row">
            <Segmented
              ariaLabel={t("macros.params.positionModeAria")}
              value={mode}
              disabled={disabled || picking}
              options={[
                { value: "cursor", label: t("macros.params.cursor") },
                { value: "position", label: t("macros.params.position") },
              ]}
              onChange={(v) => {
                if (v === "cursor") {
                  onChangeXY(null, null);
                } else if (x == null && y == null) {
                  onChangeXY(0, 0);
                }
              }}
            />
          </div>
          {mode === "position" ? (
            <div className="action-props-xy-row">
              <WheelNumberInput
                className="action-props-xy-input"
                disabled={disabled || picking}
                value={x ?? ""}
                aria-label={t("macros.params.coordX")}
                onValueChange={(n) => onChangeXY(n, y ?? null)}
                onEmptyChange={() => onChangeXY(null, y ?? null)}
              />
              <span className="action-props-xy-sep" aria-hidden>
                ×
              </span>
              <WheelNumberInput
                className="action-props-xy-input"
                disabled={disabled || picking}
                value={y ?? ""}
                aria-label={t("macros.params.coordY")}
                onValueChange={(n) => onChangeXY(x ?? null, n)}
                onEmptyChange={() => onChangeXY(x ?? null, null)}
              />
              {pickButton}
            </div>
          ) : null}
        </div>
      </>
    );
  }

  return (
    <>
      {banner}
      <div
        className="caster-field action-props-xy-field"
        style={{ gridColumn: "1 / -1" }}
      >
        <div className="action-props-xy-row">
          <WheelNumberInput
            className="action-props-xy-input"
            disabled={disabled || picking}
            value={x ?? ""}
            aria-label={t("macros.params.coordX")}
            onValueChange={(n) => onChangeXY(n, y ?? 0)}
          />
          <span className="action-props-xy-sep" aria-hidden>
            ×
          </span>
          <WheelNumberInput
            className="action-props-xy-input"
            disabled={disabled || picking}
            value={y ?? ""}
            aria-label={t("macros.params.coordY")}
            onValueChange={(n) => onChangeXY(x ?? 0, n)}
          />
          {pickButton}
        </div>
      </div>
    </>
  );
}
