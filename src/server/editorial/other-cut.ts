import { alternateOrders, clean, ideas, type Sequence } from "../../arrange";
import type { Project } from "../../schemas/commands";
import type { Edl } from "../../schemas/contracts";
import { proposedEdit } from "../agent/proposal";
import { hash } from "./bounds";

// A different revision, cut number or technical act boundary can describe
// the same material on screen. Compare the source sequence for this request.
function selectionKey(acts: Sequence) {
  const ranges: [string, number, number, string | undefined][] = [];
  for (const cut of acts.flat()) {
    const last = ranges.at(-1);
    if (
      last &&
      !last[3] &&
      !cut.cutawayPhotoId &&
      last[0] === cut.clipId &&
      last[2] === cut.inFrame
    )
      last[2] = cut.outFrame;
    else
      ranges.push([cut.clipId, cut.inFrame, cut.outFrame, cut.cutawayPhotoId]);
  }
  return hash(ranges);
}

function seenCuts(p: Project) {
  return p.otherCuts?.revision === p.revision ? p.otherCuts.seen : [];
}

function remember(p: Project, key: string) {
  const previous = seenCuts(p);
  const seen = previous.length ? previous : [selectionKey(clean(p.edl!))];
  p.otherCuts = { revision: p.revision, seen: [...seen, key] };
}

export function rememberOtherCut(p: Project, candidate: Edl) {
  const key = selectionKey(clean(candidate));
  if (key === selectionKey(clean(p.edl!)) || seenCuts(p).includes(key))
    return false;
  remember(p, key);
  return true;
}

function* orders(p: Project, acts: Sequence) {
  yield* alternateOrders(acts, acts[0][0]);
  const mark = p.edl!.keptMoment;
  if (!mark) return;
  // A protected recording can have deliberately silent lead-in and tail
  // shots from the same source. Try moving the marked passage as a unit.
  const cuts = acts.flat();
  for (const idea of ideas(p, "", { acts, keptMoment: mark })) {
    const positions = new Map(idea.acts.flat().map((c, index) => [c, index]));
    const lastAudible = new Map<string, number>();
    const preserved = cuts.every((cut, i) => {
      const at = positions.get(cut)!;
      const prev = cuts[i - 1];
      if (
        prev?.clipId === cut.clipId &&
        prev.outFrame === cut.inFrame &&
        prev.keepOriginalAudio === cut.keepOriginalAudio &&
        positions.get(prev)! + 1 !== at
      )
        return false;
      if (!cut.keepOriginalAudio) return true;
      const last = lastAudible.get(cut.clipId) ?? -1;
      lastAudible.set(cut.clipId, at);
      return at > last;
    });
    if (preserved) yield idea.acts;
  }
}

export function nextLocalCut(p: Project) {
  const acts = clean(p.edl!);
  const previous = seenCuts(p);
  const seen = new Set([selectionKey(acts), ...previous]);
  for (const next of orders(p, acts)) {
    const key = selectionKey(next);
    if (seen.has(key)) continue;
    const candidate = proposedEdit(p, { acts: next });
    remember(p, key);
    return candidate;
  }
  p.run.otherCutNotice = previous.length ? "exhausted" : "continuous";
}
