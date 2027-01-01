import type { AssistantReply, Provider } from "./types";

type Turn = AssistantReply & {
  message: string;
  provider: Provider;
  session: number;
  base: string;
};
export type Entry = Turn & { number: number; boundary?: true };

export const undoDepth = 15;

// Retain the previous draft for each available undo, even if it is older
// than the visible questions. Keep a floor so undoing a long session never
// silently discards the changes that fell out of history.
export function remember(log: readonly Entry[], reply: Turn): Entry[] {
  const number = (log.at(-1)?.number ?? 0) + 1;
  const all: Entry[] = [...log, { ...reply, number }];
  let edits = 0;
  const kept: Entry[] = [];
  for (const entry of all.reverse()) {
    if (entry.candidate) {
      if (++edits > undoDepth + 1) break;
      kept.push(edits === undoDepth + 1 ? { ...entry, boundary: true } : entry);
    } else if (entry.number > number - undoDepth) {
      kept.push(entry);
    }
  }
  return kept.reverse();
}

export function messageContext(
  log: readonly Entry[],
  provider: Provider,
  session: number,
) {
  const latest = log.at(-1)?.number ?? 0;
  return log
    .filter(
      (entry) =>
        entry.number > latest - undoDepth &&
        entry.session === session &&
        entry.provider === provider &&
        !entry.error,
    )
    .slice(-3)
    .map((entry) => entry.message);
}
