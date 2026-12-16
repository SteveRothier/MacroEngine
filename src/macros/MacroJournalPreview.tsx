import { JournalLogView } from "../runs/JournalLogView";
import type { JournalLine } from "../runs/useEngineLog";

type Props = {
  lines: JournalLine[];
  onClear: () => void;
  highlightNeedle?: string | null;
};

/** Journal onglet — mêmes filtres / lignes que le dock (fusionné). */
export function MacroJournalPreview({
  lines,
  onClear,
  highlightNeedle,
}: Props) {
  return (
    <JournalLogView
      lines={lines}
      onClear={onClear}
      preferredFilter="macro"
      highlightNeedle={highlightNeedle}
      embedded
    />
  );
}
