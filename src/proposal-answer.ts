import { sameMusicPause } from "./mix";
import { Schema as S } from "effect";
import { plainLook, type Candidate } from "./agent/types";
import { archivalSilence } from "./archival-silence";
import { canUseOriginalAudio } from "./dialogue";
import { answerChoices, sameMoment } from "./kept-moment";
import { Finish, type Command, type Project } from "./schemas/commands";
import type { Draft, Edl, KeptMoment } from "./schemas/contracts";

export const ownerAnswerRequired =
  "Esta propuesta pide que escuches y elijas una respuesta en Studio.";

const equalFinish = S.toEquivalence(Finish);

// Compare only the cut structure already available to the caller. The request
// is valid even on a recording with no detectable (or shareable) answer.
export function changedAnswerPhoto(
  saved: Edl,
  draft: typeof Draft.Type,
  cutId: string,
) {
  let photoChange: (typeof draft.acts)[number][number] | undefined;
  if (saved.keptMoment || saved.acts.length !== draft.acts.length) return;
  for (const [i, act] of saved.acts.entries()) {
    if (act.length !== draft.acts[i].length) return;
    for (const [j, before] of act.entries()) {
      const after = draft.acts[i][j];
      if (
        before.clipId !== after.clipId ||
        before.inFrame !== after.inFrame ||
        before.outFrame !== after.outFrame ||
        before.keepOriginalAudio !== after.keepOriginalAudio ||
        before.originalReduction !== after.originalReduction ||
        !sameMusicPause(before, after) ||
        !!before.muteMusic !== !!after.muteMusic
      )
        return;
      if (before.cutawayPhotoId !== after.cutawayPhotoId) {
        if (before.cutId !== cutId || !before.keepOriginalAudio) return;
        photoChange = after;
      }
    }
  }
  return photoChange;
}

// Local chat can offer listening only when it has a complete candidate.
// Headless requests only inspect the public shape of the picture change.
export function chatAnswerCut(p: Project, candidate: Candidate) {
  const saved = p.edl;
  if (
    !saved ||
    !p.catalog ||
    !equalFinish(candidate.finish, p.finish ?? plainLook)
  )
    return;
  const shots = saved.acts.flat();
  const after = candidate.acts.flat();
  const at = shots.findIndex(
    (shot, i) => shot.cutawayPhotoId !== after[i]?.cutawayPhotoId,
  );
  const cut = shots[at];
  if (!cut || !changedAnswerPhoto(saved, candidate, cut.cutId)) return;
  if (availableAnswers(p, saved, saved, cut.cutId, false).length)
    return cut.cutId;
}

export function proposalAnswerChoices(
  p: Project,
  context = false,
): KeptMoment[] {
  const { edl, proposal, proposalReviewAnswerFor: cutId } = p;
  if (
    !cutId ||
    !p.proposalId ||
    !edl ||
    !proposal ||
    !p.catalog ||
    p.proposalSource !== "agent" ||
    p.proposalFromRevision !== undefined ||
    p.run.status === "running" ||
    p.run.status === "queued" ||
    edl.revision !== p.revision ||
    proposal.revision !== p.revision + 1 ||
    proposal.catalogHash !== edl.catalogHash ||
    proposal.beatsHash !== edl.beatsHash ||
    proposal.keptMoment ||
    !equalFinish(p.finish ?? plainLook, p.proposalFinish ?? plainLook) ||
    !changedAnswerPhoto(edl, proposal, cutId)
  )
    return [];
  return availableAnswers(p, edl, proposal, cutId, context);
}

function availableAnswers(
  p: Project,
  edl: Edl,
  proposal: Edl,
  cutId: string,
  context: boolean,
) {
  if (!p.catalog || p.mode === "fixture" || p.musicId === archivalSilence)
    return [];
  const before = edl.acts.flat();
  const after = proposal.acts.flat();
  const at = before.findIndex((c) => c.cutId === cutId);
  if (at < 0 || after[at]?.cutId !== cutId) return [];
  const { clipId } = before[at];
  const source = p.catalog.clips.find((c) => c.clipId === clipId);
  if (
    !source ||
    p.evidence?.[clipId]?.provider === "fixture" ||
    Object.hasOwn(p.indexErrors ?? {}, clipId)
  )
    return [];
  const proposed = answerChoices(after, at, source, context);
  return answerChoices(before, at, source, context).filter(
    (mark) =>
      canUseOriginalAudio(source, mark) &&
      proposed.some((next) => sameMoment(mark, next)),
  );
}

// Create this command from the same pending snapshot that supplied the listen
// choices. Its revision, proposal ID and catalog bind the selection on submit.
export function acceptProposalAnswer(
  p: Project,
  answer: KeptMoment,
  commandId: string,
) {
  if (!p.proposalId || !p.edl || !p.proposalReviewAnswerFor)
    throw Error(ownerAnswerRequired);
  return {
    action: "accept",
    projectId: p.id,
    commandId,
    expectedRevision: p.revision,
    expectedCatalogHash: p.edl.catalogHash,
    proposalId: p.proposalId,
    keepAnswer: answer,
  } as const satisfies Command;
}
