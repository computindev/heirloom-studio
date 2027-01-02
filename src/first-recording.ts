import { clean, lengthOf } from "./arrange";
import { replaceAt } from "./cutting";
import { validClipRange } from "./clip-search";
import { canUseOriginalAudio, exchanges, sensitiveAudio } from "./dialogue";
import { earlierVoice, firstVoiceCue } from "./first-voice";
import type { Project } from "./schemas/commands";
import { editFrameLimit } from "./scores";

// A first cut can show all the right pictures yet leave the microphone off.
// Keep every existing picture. Never move an edit to a different occurrence
// merely because the words would fit better there.
export function firstRecording(p: Project) {
  const cue = firstVoiceCue(p);
  const { catalog, edl, output } = p;
  const final = output?.receipt?.final;
  if (
    !cue ||
    cue.outside ||
    !catalog ||
    !edl ||
    !output ||
    !final?.decoded ||
    !final.hasAudio ||
    final.frames !== edl.durationFrames ||
    output.frames !== final.frames ||
    final.fps !== 30 ||
    !/^[0-9a-f]{64}$/.test(final.sha256) ||
    edl.keptMoment ||
    p.stories?.length ||
    p.proposalId ||
    p.finish?.sourceReduction ||
    p.finish?.reduceWind
  )
    return;
  const clip = catalog.clips[cue.clipNumber - 1];
  if (
    !clip?.hasAudio ||
    clip.photo ||
    !p.editingDigests?.[clip.clipId] ||
    ![
      ...(clip.voice ?? []),
      ...(clip.transcript ?? []),
      ...(clip.reservedVoice ?? []),
    ].every((e) => validClipRange(clip, e))
  )
    return;
  const acts = clean(edl);
  const cuts = acts.flat();
  if (cuts.reduce((s, c) => s + lengthOf(c), 0) !== edl.durationFrames) return;
  // Offer a single contiguous run, even across technical act boundaries.
  const first = cuts.findIndex((c) => c.clipId === clip.clipId);
  if (first < 0) return;
  let last = first;
  while (
    cuts[last + 1]?.clipId === clip.clipId &&
    cuts[last].outFrame === cuts[last + 1].inFrame
  )
    last++;
  if (cuts.slice(last + 1).some((c) => c.clipId === clip.clipId)) return;
  const run = cuts.slice(first, last + 1);
  if (
    run.some(
      (c) =>
        c.originalReduction ||
        c.musicPause ||
        c.cutawayPhotoId ||
        !validClipRange(clip, c) ||
        lengthOf(c) < 15,
    )
  )
    return;
  const from = cuts[first].inFrame,
    to = cuts[last].outFrame;
  const earlier = earlierVoice(clip, cue);
  const pictured = exchanges(clip).filter(
    (e) => e.inFrame < to && from < e.outFrame,
  );
  if (
    !pictured.some(
      (e) =>
        (e.inFrame <= cue.at && cue.at <= e.outFrame) ||
        (earlier &&
          e.inFrame < earlier.outFrame &&
          earlier.inFrame < e.outFrame),
    )
  )
    return;
  // An excerpt pointing just past the cut can still be part of an exchange
  // already in frame. Admit only the missing edges of those same exchanges.
  const inFrame = Math.min(from, pictured[0].inFrame);
  const outFrame = Math.max(to, pictured.at(-1)!.outFrame);
  // A surviving word can mark the edge of missing text. Ending on that
  // same edge, without any evidence on the missing side, risks clipping
  // the very sound the editor came here to hear.
  if (
    clip.transcript?.some(
      (line) =>
        (line.omissionBefore && line.inFrame === inFrame) ||
        (line.omissionAfter && line.outFrame === outFrame),
    )
  )
    return;
  const earlierOnly =
    cue.evidence === "omission" && (cue.at < inFrame || cue.at > outFrame);
  const added = from - inFrame + outFrame - to;
  const span = { inFrame, outFrame };
  if (
    added > 240 ||
    edl.durationFrames + added > editFrameLimit(p) ||
    outFrame - inFrame > 1800 ||
    !canUseOriginalAudio(clip, span) ||
    sensitiveAudio(clip, span)
  )
    return;
  const audible = run.map((c, i) => ({
    ...c,
    ...(i === 0 && { inFrame }),
    ...(i === last - first && { outFrame }),
    keepOriginalAudio: true,
    muteMusic: true,
  }));
  return {
    first,
    last,
    earlierOnly,
    inFrame,
    outFrame,
    added,
    before: from - inFrame,
    after: outFrame - to,
    acts: replaceAt(acts, first, ...audible),
    clip,
  };
}
export type FirstRecording = NonNullable<ReturnType<typeof firstRecording>>;
