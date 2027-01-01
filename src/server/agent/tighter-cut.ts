import { lengthOf, similar, type Piece, type Sequence } from "../../arrange";
import { endingRamp, musicPauses } from "../../mix";
import type { Project } from "../../schemas/commands";
import type { Catalog } from "../../schemas/contracts";

type Clip = Catalog["clips"][number];
type Span = Pick<Piece, "clipId" | "inFrame" | "outFrame">;
const overlaps = (a: Span, b: Span) =>
  a.clipId === b.clipId && a.inFrame < b.outFrame && b.inFrame < a.outFrame;

// Compare the same 32 × 18 area samples channel by channel. Limit both the
// average and worst difference so a small distinct detail survives review.
function samePhotoPixels(x?: string, y?: string) {
  if (x?.length !== 2304 || y?.length !== 2304) return false;
  const a = Buffer.from(x, "base64"),
    b = Buffer.from(y, "base64");
  if (a.length !== 1728 || b.length !== 1728) return false;
  let total = 0;
  for (let i = 0; i < a.length; i++) {
    const delta = Math.abs(a[i] - b[i]);
    if (delta > 12) return false;
    total += delta;
  }
  return total <= a.length * 1.5;
}

function match(a: Piece, x: Clip, b: Piece, y: Clip) {
  if (Boolean(x.photo) !== Boolean(y.photo)) return;
  if (
    /^[a-f0-9]{64}$/.test(x.sourceHash) &&
    x.sourceHash === y.sourceHash &&
    (x.photo || (a.inFrame <= b.inFrame && a.outFrame >= b.outFrame))
  )
    return "mismo original";
  // Video signatures summarize a whole asset, not the chosen interval.
  if (
    x.photo &&
    /^[a-f0-9]{216}$/i.test(x.signature ?? "") &&
    /^[a-f0-9]{216}$/i.test(y.signature ?? "") &&
    similar(x, y) &&
    samePhotoPixels(x.photoRgb, y.photoRgb)
  )
    return "fotos visualmente similares";
}

// Work on original positions throughout, including when two consecutive
// pictures disappear. A removed picture can never be another one's witness.
export function tighterCut(
  project: Project,
  acts: Sequence,
  saved: Piece[],
  uncovered: readonly Span[],
  requests: { removeRepeats: boolean; trim: boolean },
) {
  const edl = project.edl!;
  const savedWindows = new Map(
    saved.map((c) => [JSON.stringify([c.clipId, c.inFrame, c.outFrame]), c]),
  );
  const sources = new Map(project.catalog!.clips.map((c) => [c.clipId, c]));
  const cuts = acts.flat();
  const closing = project.finish?.quietEnding
    ? endingRamp(edl.durationFrames, musicPauses(cuts)).start
    : edl.durationFrames;
  const changes: string[] = [];
  const result: Sequence = [];
  let removed = 0,
    trimmed = 0;
  let shot = 0,
    frame = 0;
  for (const act of acts) {
    const retained: Piece[] = [];
    let prior: { cut: Piece; source: Clip; shot: number } | undefined;
    for (const [i, cut] of act.entries()) {
      shot++;
      const start = frame;
      const duration = lengthOf(cut);
      frame += duration;
      const source = sources.get(cut.clipId)!;
      const original = savedWindows.get(
        JSON.stringify([cut.clipId, cut.inFrame, cut.outFrame]),
      );
      const cues = [
        ...(source.moments ?? []),
        ...(source.voice ?? []),
        ...(source.transcript ?? []),
        ...(source.reservedVoice ?? []),
        ...(source.laughter ?? []),
      ];
      // Keep act entrances/exits, held stills, current-draft adjustments and
      // contiguous portions of one recording. Treat an open mic as meaningful
      // even if no voice or transcript was found.
      const eligible =
        i > 0 &&
        i + 1 < act.length &&
        frame <= closing &&
        !cut.keepOriginalAudio &&
        !cut.muteMusic &&
        !cut.cutawayPhotoId &&
        !cut.originalReduction &&
        !cut.musicPause &&
        !original?.musicPause &&
        (!source.photo || duration <= 120) &&
        (!edl.keptMoment || !overlaps(cut, edl.keptMoment)) &&
        !uncovered.some((c) => overlaps(c, cut)) &&
        original &&
        original.keepOriginalAudio === cut.keepOriginalAudio &&
        !!original.muteMusic === !!cut.muteMusic &&
        original.cutawayPhotoId === cut.cutawayPhotoId &&
        original.originalReduction === cut.originalReduction &&
        act[i - 1].clipId !== cut.clipId &&
        act[i + 1].clipId !== cut.clipId &&
        !cues.some((c) => c.inFrame < cut.outFrame && cut.inFrame < c.outFrame);
      const reason =
        eligible && prior && !prior.cut.cutawayPhotoId
          ? match(prior.cut, prior.source, cut, source)
          : undefined;
      if (
        reason &&
        requests.removeRepeats &&
        prior &&
        prior.cut.clipId !== act[i + 1].clipId &&
        !(prior.cut.muteMusic && act[i + 1].muteMusic) &&
        !(prior.cut.keepOriginalAudio && act[i + 1].keepOriginalAudio)
      ) {
        removed++;
        changes.push(
          `Toma ${shot} · retiré ${duration} fotogramas del montaje [${start}, ${frame}). Conservo la toma ${prior.shot} (${reason}).`,
        );
        continue;
      }
      let next = cut;
      if (
        eligible &&
        requests.trim &&
        duration > 90 &&
        ((source.photo && !source.hasAudio) || reason === "mismo original")
      ) {
        trimmed++;
        const trim = Math.min(15, duration - 90);
        next = { ...cut, outFrame: cut.outFrame - trim };
        changes.push(
          `Toma ${shot} · ${source.photo ? "foto" : "fragmento repetido"} de ${duration} a ${duration - trim} fotogramas. Retiré el final [${frame - trim}, ${frame}) del montaje (−${trim} f).`,
        );
      }
      prior = { cut: next, source, shot };
      retained.push(next);
    }
    result.push(retained);
  }
  return { acts: result, changes, removed, trimmed };
}
