import {
  carried,
  canCarry,
  closingSubject,
  validCarry,
  checkedCarry,
  sameCarry,
} from "./closing-sound";
import { validMusicPause } from "./mix";
import { canReduceWind, fieldMix } from "./wind";
import { editableFrames } from "./photo-time";
import { cutawayWindow } from "./cutaway";
import { editFrameLimit } from "./scores";
import { Schema as S } from "effect";
import { Finish, type Project } from "./schemas/commands";
import { Draft, KeptMoment } from "./schemas/contracts";
import { validMoment } from "./kept-moment";
import { lengthOf, type Sequence } from "./arrange";

export type DraftEdit = {
  acts: Sequence;
  closingReview?: string;
  keptMoment?: typeof KeptMoment.Type;
  finish: typeof Finish.Type;
  name: string;
  missing: string[];
};
// Reading a draft is separate from inspecting it. Check the receipt for
// an extension before offering either the imported edit or its undo step.
export async function checkedListening(p: Project, edit: DraftEdit) {
  const sound = carried(edit.acts.flat());
  if (!sound || sameCarry(sound, carried(p.edl?.acts.flat() ?? [])))
    return true;
  if (
    !edit.closingReview ||
    !p.output?.receipt?.final.passed ||
    p.output.revision !== p.revision ||
    p.proposal ||
    p.proposalId ||
    p.run.status !== "succeeded"
  )
    return false;
  const bytes = new TextEncoder().encode(
    JSON.stringify(closingSubject(p, sound)),
  );
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return (
    Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("") === edit.closingReview
  );
}
export type EditStep = { edit: DraftEdit; selection: number };

export const sameDraftDecisions = S.toEquivalence(
  S.Struct({
    acts: Draft.fields.acts,
    keptMoment: S.optional(KeptMoment),
    finish: Finish,
  }),
);

// A tab-local recovery point contains only edit decisions and captions.
// Never apply it automatically or transfer decisions to another source set.
export const recoveryKey = (p: Project) => "heirloom:edit:" + p.id;
const Checkpoint = S.Struct({
  revision: S.Natural,
  closingReview: S.optionalKey(S.String.check(S.isPattern(/^[0-9a-f]{64}$/))),
  durationFrames: S.optional(S.Natural),
  catalogHash: S.String,
  acts: Draft.fields.acts,
  keptMoment: S.optionalKey(S.NullOr(KeptMoment)),
  finish: Finish,
});
export function recover(p: Project, raw: string, reviewOlder = false) {
  try {
    const value = S.decodeUnknownSync(Checkpoint)(JSON.parse(raw));
    return checkedDraft(p, value, reviewOlder);
  } catch {
    return;
  }
}

export function checkedDraft(
  p: Project,
  value: typeof Checkpoint.Type,
  reviewOlder = false,
): DraftEdit | undefined {
  if (
    !p.edl ||
    !p.catalog ||
    (value.revision !== p.revision &&
      !(reviewOlder && value.revision < p.revision)) ||
    value.catalogHash !== p.edl.catalogHash
  )
    return;
  const acts: Sequence = value.acts.map((a) => [...a]);
  const cuts = acts.flat();
  const duration = value.durationFrames ?? p.edl.durationFrames;
  // A trim can shorten the current cut without changing project revision.
  // Apply the same score limit and structural checks to both recovery paths.
  if (duration !== p.edl.durationFrames && duration > editFrameLimit(p)) return;
  if (
    cuts.length > duration / 15 ||
    cuts.reduce((t, c) => t + lengthOf(c), 0) !== duration
  )
    return;
  for (const c of cuts) {
    const source = p.catalog.clips.find((x) => x.clipId === c.clipId);
    if (c.cutawayPhotoId) {
      const photo = p.catalog.clips.find((x) => x.clipId === c.cutawayPhotoId);
      if (
        !photo?.photo ||
        photo.hasAudio ||
        source?.photo ||
        !c.keepOriginalAudio ||
        !cutawayWindow(c, photo.frames)
      )
        return;
    }
    if (
      !source ||
      !validMusicPause(c, source) ||
      lengthOf(c) < 15 ||
      c.outFrame > editableFrames(source) ||
      (c.keepOriginalAudio && !source.hasAudio)
    )
      return;
    if (
      cuts.some(
        (x) =>
          x !== c &&
          x.clipId === c.clipId &&
          x.inFrame < c.outFrame &&
          x.outFrame > c.inFrame,
      )
    )
      return;
  }
  // An older draft may include a release or replacement the owner has
  // since superseded. Reconcile its shots against today's protection.
  const keptMoment =
    value.revision === p.revision && value.keptMoment !== undefined
      ? (value.keptMoment ?? undefined)
      : p.edl.keptMoment;
  if (keptMoment && !validMoment(keptMoment, p.catalog)) return;
  const sound = carried(cuts);
  if (!validCarry(p.catalog, cuts, keptMoment)) return;
  if (sound) {
    if (
      !sameCarry(sound, carried(p.edl.acts.flat())) &&
      (!value.closingReview ||
        value.revision !== p.revision ||
        !sameCarry(sound, canCarry(p, p.edl.acts.flat(), p.edl.keptMoment)))
    )
      return;
    if (!checkedCarry(p, cuts, keptMoment)) return;
  }
  if (
    value.finish.reduceWind &&
    (!fieldMix(p) || !canReduceWind(p, acts, value.finish, !!keptMoment))
  )
    return;
  return {
    acts,
    ...(value.closingReview &&
    sound &&
    !sameCarry(sound, carried(p.edl.acts.flat()))
      ? { closingReview: value.closingReview }
      : {}),
    keptMoment,
    finish: value.finish,
    name: "Borrador recuperado",
    missing: [],
  };
}
