import type { Project, StoryOption } from "./schemas/commands";
import type { Draft, Edl } from "./schemas/contracts";
import { archivalSilence } from "./archival-silence";

type Finish = NonNullable<Project["finish"]>;
type Sequence = (typeof Draft.Type)["acts"];

// The offer concerns the complete audible passage of ONE short recording.
// Never carry the treatment to a score, another excerpt, speech or a splice.
export function canReduceWind(
  p: Project,
  acts: Sequence,
  finish: Finish | undefined,
  kept = false,
) {
  const clip = p.catalog?.clips[0];
  if (
    !clip ||
    !p.fieldRecording ||
    p.mode !== "manual" ||
    !p.protectVoices ||
    p.voiceNote ||
    kept ||
    finish?.sourceReduction ||
    p.musicId === archivalSilence ||
    p.catalog!.clips.length !== 1 ||
    clip.photo ||
    !clip.hasAudio ||
    p.evidence?.[clip.clipId]?.provider !== "local" ||
    clip.voice?.length !== 0 ||
    clip.transcript?.length ||
    clip.reservedVoice?.length ||
    clip.laughter?.length ||
    clip.frames > 900 ||
    p.targetFrames < 45 ||
    p.targetFrames > clip.frames ||
    p.targetFrames * 3 < 2 * clip.frames ||
    acts.length !== 3
  )
    return false;
  return acts.every((a, i) => {
    const shot = a[0];
    return (
      a.length === 1 &&
      shot.clipId === clip.clipId &&
      shot.keepOriginalAudio &&
      !!shot.muteMusic &&
      !shot.originalReduction &&
      !shot.cutawayPhotoId &&
      shot.inFrame === Math.floor((i * p.targetFrames) / 3) &&
      shot.outFrame === Math.floor(((i + 1) * p.targetFrames) / 3)
    );
  });
}

export function windOption(p: Project, s: StoryOption) {
  return (
    s.kind === "ambience" &&
    s.soundExcerpt?.inFrame === 0 &&
    s.soundExcerpt.outFrame === p.targetFrames &&
    s.soundExcerpt.clipId === p.catalog?.clips[0]?.clipId &&
    canReduceWind(p, s.edl.acts, p.finish, !!s.edl.keptMoment)
  );
}

export function withWind(finish: Finish, enabled: boolean): Finish {
  const { reduceWind, ...rest } = finish;
  return enabled ? { ...rest, reduceWind: true } : rest;
}

// A rejected catalog refresh leaves the approved edit intact. The media
// endpoint also requires an exact published checkpoint in that case.
export function canAuditionRecording(p: Project) {
  return (
    p.run.status === "succeeded" ||
    (p.run.status === "failed" &&
      p.run.operation === "index" &&
      !!p.finish?.reduceWind &&
      p.edl?.revision === p.revision &&
      p.output?.revision === p.revision &&
      !!p.output.receipt?.final.passed)
  );
}

export function fieldMix(p: Project) {
  if (!p.edl || p.chosenStory !== "ambience" || !p.fieldRecording) return;
  for (const [edl, finish] of [
    [p.edl, p.finish],
    // A historical edition with no finish is the original untreated mix.
    [
      p.proposal,
      p.proposalSource === "history"
        ? p.proposalFinish
        : (p.proposalFinish ?? p.finish),
    ],
  ] as const) {
    if (
      edl &&
      edl.durationFrames === p.targetFrames &&
      canReduceWind(p, edl.acts, finish, !!edl.keptMoment)
    )
      return { edl, finish };
  }
}

// A comparison needs a verified saved or staged source as well as a
// compatible draft. A chat candidate alone cannot authorize the microphone.
export function canCompareWind(
  p: Project,
  acts: Sequence,
  finish: Finish | undefined,
  kept: boolean,
) {
  return (
    canAuditionRecording(p) &&
    !!fieldMix(p) &&
    canReduceWind(p, acts, finish, kept)
  );
}

export function compatibleFinish(p: Project, edl: Edl, finish = p.finish) {
  return finish?.reduceWind &&
    !canReduceWind(p, edl.acts, finish, !!edl.keptMoment)
    ? withWind(finish, false)
    : finish;
}

export function checkWind(p: Project, edl?: Edl, finish = p.finish) {
  if (
    finish?.reduceWind &&
    ((p.chosenStory !== "ambience" &&
      !p.stories?.some((s) => windOption(p, s))) ||
      !edl ||
      edl.durationFrames !== p.targetFrames ||
      !canReduceWind(p, edl.acts, finish, !!edl.keptMoment))
  )
    throw Error(
      "Quita «Reducir viento» antes de cambiar la grabación o la mezcla.",
    );
}

export function windQuery(runId: string, enabled: boolean) {
  return (
    "&" + new URLSearchParams({ recording: runId, wind: enabled ? "1" : "0" })
  );
}
