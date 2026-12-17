/** Per-macro flush hooks so MainApp can await save before LRU eviction. */

const flushers = new Map<string, () => Promise<void>>();

export function registerMacroEditorFlush(
  macroId: string,
  flush: () => Promise<void>,
): () => void {
  flushers.set(macroId, flush);
  return () => {
    if (flushers.get(macroId) === flush) flushers.delete(macroId);
  };
}

export async function flushMacroEditor(macroId: string): Promise<void> {
  const flush = flushers.get(macroId);
  if (!flush) return;
  await flush();
}
