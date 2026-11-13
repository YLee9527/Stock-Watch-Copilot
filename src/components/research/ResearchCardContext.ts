import { createContext } from "react";
export type Change = {
  instrument: string;
  task: string;
  run: string;
  change: string;
  reason: string;
};
export const ResearchCardContext = createContext<{
  changes: Map<string, Change>;
  open: (change: Change) => void;
}>({ changes: new Map(), open: () => {} });
