import type { AssistantReply, Provider } from "./types";

type Turn = AssistantReply & {
  message: string;
  provider: Provider;
  session: number;
  base: string;
};
export type Entry = Turn & {
  number: number;
  boundary?: true;
  through?: number;
};

export const undoDepth = 15;

export const isEdit = (e: Entry) => !!e.candidate || !!e.restoredSaved;

function latestTurn(log: readonly Entry[]) {
  const tail = log.at(-1);
  return tail?.through ?? tail?.number ?? 0;
}

// Undo must not make earlier messages eligible for provider context again.
export function undoLastEdit(log: readonly Entry[]) {
  const index = log.findLastIndex(isEdit);
  if (index < 0 || log[index].boundary) return [...log];
  const kept = log.slice(0, index);
  const last = kept.at(-1);
  if (last) kept[kept.length - 1] = { ...last, through: latestTurn(log) };
  return kept;
}

// Retain the previous draft for each available undo, even if it is older
// than the visible questions. Keep a floor so undoing a long session never
// silently discards the changes that fell out of history.
export function remember(log: readonly Entry[], reply: Turn): Entry[] {
  const number = latestTurn(log) + 1;
  const all: Entry[] = [...log, { ...reply, number }];
  let edits = 0;
  const kept: Entry[] = [];
  for (const entry of all.reverse()) {
    if (isEdit(entry)) {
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
  const latest = latestTurn(log);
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
