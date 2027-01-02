import { pausedSource } from "./mix";
import type { Piece } from "./arrange";
import { indexTimeline } from "./comparison";
import { momentAt, validMoment } from "./kept-moment";
import { canUseOriginalAudio, exchanges, sensitiveAudio } from "./dialogue";
import type { Project } from "./schemas/commands";
import type { Catalog } from "./schemas/contracts";

type Clip = Catalog["clips"][number];
type Span = Pick<Piece, "inFrame" | "outFrame">;
const overlaps = (a: Span, b: Span) =>
  a.inFrame < b.outFrame && b.inFrame < a.outFrame;

// This is also the complete CLI/WebMCP payload. All positions are in the
// approved film at 30 fps. Neither the envelope nor its reference leaves here.
export type RecordingCheck = {
  shot: number;
  movieInFrame: number;
  movieOutFrame: number;
  listenInFrame: number;
  listenOutFrame: number;
};

function binsInside(p: Project, clip: Clip, cut: Span) {
  const evidence = p.evidence?.[clip.clipId];
  const levels = evidence?.levels;
  if (
    evidence?.provider === "fixture" ||
    evidence?.localTranscriptionIssue ||
    p.indexErrors?.[clip.clipId] ||
    typeof levels !== "string" ||
    levels.length !== Math.ceil(clip.frames / 3) ||
    /[^0-9a-f]/.test(levels) ||
    cut.inFrame < 0 ||
    cut.outFrame > clip.frames
  )
    return [];
  // Ingest already corrected the audio offset when making this envelope.
  const first = Math.ceil(cut.inFrame / 3);
  return Array.from(
    levels.slice(first, Math.floor(cut.outFrame / 3)),
    (digit) => parseInt(digit, 16),
  );
}

function sustainedDigit(bins: number[]) {
  // Fourth-smallest of 12 means at least nine bins sustained this level.
  let best = 0;
  for (let i = 0; i + 12 <= bins.length; i++) {
    const window = bins.slice(i, i + 12).sort((a, b) => a - b);
    best = Math.max(best, window[3]);
  }
  return best;
}

export function recordingCheck(p: Project): RecordingCheck | undefined {
  const { edl, catalog, output } = p;
  const final = output?.receipt?.final;
  if (
    !edl ||
    !catalog ||
    !output?.id ||
    !final?.passed ||
    !final.hasAudio ||
    !final.decoded ||
    !final.sha256 ||
    final.fps !== 30 ||
    catalog.fps !== 30 ||
    edl.fps !== 30 ||
    output.frames !== final.frames ||
    output.frames !== edl.durationFrames ||
    catalog.projectId !== p.id ||
    p.revision !== edl.revision ||
    p.revision !== output.revision ||
    p.mode === "fixture" ||
    p.proposal ||
    p.proposalId ||
    p.stories?.length ||
    p.run.status !== "succeeded"
  )
    return;
  const cuts = edl.acts.flat();
  const mark = edl.keptMoment;
  if (mark && (!validMoment(mark, catalog) || momentAt(cuts, mark) < 0)) return;
  const timeline = indexTimeline(cuts);
  if (timeline.frames !== edl.durationFrames) return;
  const clips = new Map(catalog.clips.map((clip) => [clip.clipId, clip]));
  const protectedSpans = (cut: Piece) =>
    [pausedSource(cut), mark?.clipId === cut.clipId ? mark : undefined].filter(
      (span): span is Span => !!span && overlaps(cut, span),
    );
  // Integer tenths of a dB keep the threshold boundaries exact.
  const absoluteFloor = -252,
    minimumContrast = 108;
  const levelTenthsDb = (digit: number, reduction = 0) =>
    -540 + 36 * digit - 10 * ((p.finish?.sourceReduction ?? 0) + reduction);

  // An excerpt can contain detector-only crowd voices. A recognized exchange,
  // gesture, reservation or deliberate recording-only pause needs its own review.
  function ordinary(cut: Piece, span: Span) {
    const clip = clips.get(cut.clipId);
    if (
      !clip ||
      protectedSpans(cut).some((s) => overlaps(s, span)) ||
      clip.reservedVoice?.some((r) => overlaps(r, span))
    )
      return false;
    if (!cut.keepOriginalAudio || !clip.hasAudio) {
      return !exchanges(clip).some(
        (e) => overlaps(e, span) && sensitiveAudio(clip, e),
      );
    }
    return (
      !clip.photo &&
      !cut.cutawayPhotoId &&
      clip.voice != null &&
      !p.indexErrors?.[clip.clipId] &&
      !p.evidence?.[clip.clipId]?.localTranscriptionIssue &&
      canUseOriginalAudio(clip, span) &&
      ![
        ...(clip.transcript ?? []),
        ...(clip.laughter ?? []),
        ...(clip.moments ?? []),
      ].some((e) => overlaps(e, span))
    );
  }

  let reference = -Infinity;
  let strongest = -Infinity;
  let result: RecordingCheck | undefined;
  for (const { cut } of timeline.shots) {
    const clip = clips.get(cut.clipId);
    if (
      !cut.keepOriginalAudio ||
      !clip?.hasAudio ||
      clip.photo ||
      !canUseOriginalAudio(clip, cut)
    )
      continue;
    const voices = [...(clip.voice ?? []), ...(clip.transcript ?? [])];
    const protectedRanges = protectedSpans(cut);
    if (!protectedRanges.length) continue;
    const first = Math.ceil(cut.inFrame / 3);
    const bins = binsInside(p, clip, cut).filter((_, i) => {
      const frame = (first + i) * 3;
      const center = frame + 1.5;
      return (
        protectedRanges.some(
          (s) => s.inFrame <= frame && frame + 3 <= s.outFrame,
        ) && voices.some((v) => v.inFrame <= center && center < v.outFrame)
      );
    });
    if (bins.length < 8) continue;
    bins.sort((a, b) => a - b);
    const p75 = bins[Math.ceil(bins.length * 0.75) - 1];
    if (p75 > 0)
      reference = Math.max(
        reference,
        levelTenthsDb(p75, cut.originalReduction),
      );
  }
  if (!Number.isFinite(reference)) return;
  for (const { cut, index, start, end } of timeline.shots) {
    const before = timeline.shots[index - 1],
      after = timeline.shots[index + 1];
    if (
      !before ||
      !after ||
      !cut.keepOriginalAudio ||
      cut.originalReduction !== undefined ||
      !ordinary(cut, cut)
    )
      continue;
    const clip = clips.get(cut.clipId)!;
    if (!clip.hasAudio || clip.photo) continue;
    const bins = binsInside(p, clip, cut);
    if (
      bins.length < 12 ||
      bins.filter((digit) => levelTenthsDb(digit) >= absoluteFloor).length <
        Math.ceil(bins.length * 0.6)
    )
      continue;
    const level = levelTenthsDb(sustainedDigit(bins));
    if (
      level < absoluteFloor ||
      level - reference < minimumContrast ||
      level <= strongest
    )
      continue;

    // A short neighbor supplies only its own tail/head. Do not reach into
    // another shot just to make up a second of context.
    const lead = Math.min(30, before.end - before.start);
    const tail = Math.min(30, after.end - after.start);
    if (
      !ordinary(before.cut, {
        inFrame: before.cut.outFrame - lead,
        outFrame: before.cut.outFrame,
      }) ||
      !ordinary(after.cut, {
        inFrame: after.cut.inFrame,
        outFrame: after.cut.inFrame + tail,
      })
    )
      continue;
    strongest = level;
    result = {
      shot: index + 1,
      movieInFrame: start,
      movieOutFrame: end,
      listenInFrame: start - lead,
      listenOutFrame: end + tail,
    };
  }
  return result;
}
