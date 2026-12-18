import { createContext, useContext, type ReactNode } from "react";

const RunSessionTimerContext = createContext("00:00:00");

/** Provides the live session timer so heavy editor trees can skip re-renders. */
export function RunSessionTimerProvider({
  value,
  children,
}: {
  value: string;
  children: ReactNode;
}) {
  return (
    <RunSessionTimerContext.Provider value={value}>
      {children}
    </RunSessionTimerContext.Provider>
  );
}

export function useRunSessionTimer(): string {
  return useContext(RunSessionTimerContext);
}
