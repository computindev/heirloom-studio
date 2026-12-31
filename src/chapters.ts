import { Schema as S } from "effect";

export const StoryProject = S.String.check(
  S.isPattern(/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/),
);
const digest = S.String.check(S.isPattern(/^[a-f0-9]{64}$/));
const text = S.String.check(S.isBetweenLength(1, 120), S.isPattern(/\S/u));
const film = {
  projectId: StoryProject,
  revision: S.Int.check(S.isGreaterThan(0)),
  movieId: S.String.check(S.isPattern(/^[a-f0-9]{64}\.mp4$/)),
  sha256: digest,
};
export type ChapterFilm = Pick<Chapter, keyof typeof film>;
export const Chapter = S.Struct({
  ...film,
  title: text,
  credit: S.optionalKey(text),
});
export type Chapter = typeof Chapter.Type;

// The first proposal pairs an existing film with its continuation.
// Subsequent approvals only append. Array positions are zero-based.
const addition = { first: S.optionalKey(Chapter), next: Chapter };
export const LivingStory = S.Struct({
  projectId: StoryProject,
  version: S.Natural,
  chapters: S.Array(Chapter),
  proposal: S.optionalKey(S.Struct({ id: digest, ...addition })),
});
export type LivingStory = typeof LivingStory.Type;

const target = { projectId: StoryProject, expectedVersion: S.Natural };
export const ProposeChapter = S.Struct({ ...target, ...addition });
export type ProposeChapter = typeof ProposeChapter.Type;
export const DecideChapter = S.Struct({
  ...target,
  proposalId: digest,
  decision: S.Literals(["approve", "dismiss"]),
});
export type DecideChapter = typeof DecideChapter.Type;
