import { completeAudioAt, exchanges } from "../../dialogue";
import { EditRequestError } from "../../edit-request-error";
import { momentAt } from "../../kept-moment";
import { editableFrames } from "../../photo-time";
import {
  alternateOrders,
  clean,
  ideas,
  lengthOf,
  similar,
  type Sequence,
} from "../../arrange";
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
  // Retain the first cut against reversions after approval and the latest
  // 511 comparisons. A long editing session should not grow the manifest forever.
  p.otherCuts = {
    revision: p.revision,
    seen: [seen[0], ...seen.slice(1).slice(-510), key],
  };
}

export function rememberOtherCut(p: Project, candidate: Edl) {
  const key = selectionKey(clean(candidate));
  if (key === selectionKey(clean(p.edl!)) || seenCuts(p).includes(key))
    return false;
  remember(p, key);
  return true;
}

// Compare two openings against the same early exchange. For single-use
// stills the photographed instant is independent of its hold time. Let the
// score and the recordings stay exactly where the owner heard them.
function* photoOpenings(p: Project, acts: Sequence) {
  const shots = acts.flat();
  const [opening] = shots;
  const source = new Map(p.catalog!.clips.map((c) => [c.clipId, c]));
  const clip = (i: number) => source.get(shots[i].clipId)!;
  const used = new Map<string, number>();
  for (const c of shots)
    for (const id of [c.clipId, c.cutawayPhotoId])
      if (id) used.set(id, (used.get(id) ?? 0) + 1);
  function standalone(i: number) {
    const c = shots[i];
    return (
      clip(i).photo &&
      !clip(i).hasAudio &&
      !c.keepOriginalAudio &&
      !c.cutawayPhotoId &&
      !c.inFrame &&
      !c.originalReduction &&
      !!c.muteMusic === !!opening.muteMusic &&
      lengthOf(c) >= 72 &&
      used.get(c.clipId) === 1 &&
      p.edl!.keptMoment?.clipId !== c.clipId
    );
  }
  if (!standalone(0)) return;
  // A recording can start with footsteps or wind, or cross a technical
  // split before anyone speaks. Locate the sentence on the movie clock.
  let first = -1;
  for (let i = 0, clock = 0; i < shots.length && clock < 450; i++) {
    const shot = shots[i];
    if (
      shot.keepOriginalAudio &&
      exchanges(clip(i)).some(
        (cue) =>
          cue.inFrame >= shot.inFrame &&
          cue.inFrame < shot.outFrame &&
          clock + cue.inFrame - shot.inFrame < 450 &&
          completeAudioAt(shots, shot.clipId, cue) === i,
      )
    ) {
      first = i;
      break;
    }
    clock += lengthOf(shot);
  }
  if (first < 1) return;
  const conflict = (a: number, b: number) =>
    clip(a).sourceHash === clip(b).sourceHash || similar(clip(a), clip(b));
  const candidates = [];
  for (let i = first + 1; i < shots.length - 1; i++) {
    if (
      !standalone(i) ||
      editableFrames(clip(i)) < opening.outFrame ||
      editableFrames(clip(0)) < shots[i].outFrame ||
      conflict(0, i) ||
      conflict(i, 1) ||
      conflict(0, i - 1) ||
      conflict(0, i + 1)
    )
      continue;
    // Prefer a single still between two recordings, then a scene boundary.
    const neighbors =
      Number(shots[i - 1].keepOriginalAudio) +
      Number(shots[i + 1].keepOriginalAudio);
    candidates.push({ i, neighbors });
  }
  candidates.sort(
    (a, b) =>
      b.neighbors - a.neighbors ||
      Math.abs(2 * a.i - shots.length) - Math.abs(2 * b.i - shots.length),
  );
  for (const { i } of candidates.slice(0, 2)) {
    yield acts.map((act) =>
      act.map((c) =>
        c === opening
          ? { ...c, clipId: shots[i].clipId }
          : c === shots[i]
            ? { ...c, clipId: opening.clipId }
            : c,
      ),
    );
  }
}

function* orders(p: Project, acts: Sequence, editorial: boolean) {
  if (editorial) yield* photoOpenings(p, acts);
  yield* alternateOrders(acts, p.edl!.acts[0][0]);
  const mark = p.edl!.keptMoment;
  if (!editorial || !mark) return;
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

// Chat and the CLI can preview a choice without mutating the project.
// Remember a choice only after the proposal is actually staged.
export function findOtherCut(p: Project, acts: Sequence, editorial = true) {
  const saved = clean(p.edl!);
  const seen = new Set([
    selectionKey(saved),
    selectionKey(acts),
    ...seenCuts(p),
  ]);
  for (const next of orders(p, acts, editorial)) {
    const key = selectionKey(next);
    if (seen.has(key)) continue;
    seen.add(key);
    const mark = p.edl!.keptMoment;
    if (mark && momentAt(next.flat(), mark) < 0) continue;
    try {
      return proposedEdit(p, { acts: next });
    } catch (cause) {
      // An otherwise legal order may join previously separated parts of
      // a sensitive exchange. Never relax the rule or mask a broken project.
      if (
        !(cause instanceof EditRequestError) ||
        cause.next !== "review_in_studio"
      )
        throw cause;
    }
  }
}

export function nextLocalCut(p: Project) {
  const candidate = findOtherCut(p, clean(p.edl!));
  if (candidate) {
    rememberOtherCut(p, candidate);
    return candidate;
  }
  p.run.otherCutNotice = seenCuts(p).length ? "exhausted" : "continuous";
}

// An agent may suggest a new mix, a trim or a title. Continue comparing
// orders only for a permutation of the same shots at the same duration.
export function reorderedShots(p: Project, after: Edl) {
  const before = p.edl;
  if (!before || !p.catalog || before.durationFrames !== after.durationFrames)
    return false;
  const a = before.acts.flat(),
    b = after.acts.flat();
  if (a.length !== b.length || !a.some((c, i) => c.clipId !== b[i].clipId))
    return false;
  const stills = new Set(
    p.catalog.clips.filter((c) => c.photo && !c.hasAudio).map((c) => c.clipId),
  );
  // In a photo swap the picture can change while the hold stays in its
  // position. A changed video range is a different edit.
  const token = (c: (typeof a)[number]) =>
    JSON.stringify([
      c.clipId,
      ...(stills.has(c.clipId) ? [] : [c.inFrame, c.outFrame]),
      c.cutawayPhotoId,
      c.keepOriginalAudio,
      c.originalReduction ?? 0,
      ...(c.musicPause ? [[c.musicPause.inFrame, c.musicPause.outFrame]] : []),
      !!c.muteMusic,
    ]);
  const left = a.map(token).sort(),
    right = b.map(token).sort();
  return left.every((v, i) => v === right[i]);
}
