import type { Project } from "./schemas/commands";
import type { ScreeningCopy } from "./server/functions/screening-copy";
import { clean } from "./arrange";
import { indexTimeline } from "./comparison";
import { albumPhotos } from "./cutaway";
import { replaceAt } from "./cutting";
import { exportStatus } from "./export-state";
import { momentAt, validMoment } from "./kept-moment";

export type ScreeningMark = { seconds: number; choice: "keep" | "skip" };
export type ScreeningResponse = {
  preference: "this" | "other" | null;
  marks: ScreeningMark[];
};
export const responseLimit = 32 * 1024;
export const invalidResponse =
  "Elige el archivo de respuesta de Ver en familia.";
const digest = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

export function matchesScreeningCopy(
  p: Project,
  copy: ScreeningCopy | null,
): copy is ScreeningCopy {
  return !!(
    copy &&
    exportStatus(p, false) === "Lista para ver" &&
    p.catalog &&
    !p.proposal &&
    !p.proposalId &&
    copy.runId === p.run.id &&
    copy.revision === p.revision &&
    copy.movieId === p.output?.id &&
    copy.frames === p.output.frames &&
    copy.frames === p.edl?.durationFrames &&
    copy.frames > 0 &&
    digest(copy.sha256) &&
    digest(copy.masterSha256) &&
    copy.masterSha256 === p.output.receipt?.final.sha256 &&
    Number.isFinite(copy.seconds) &&
    copy.seconds > 0
  );
}

function exact(
  value: unknown,
  keys: string[],
): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((k) => Object.hasOwn(value, k))
  );
}

// This is the public/ver-en-familia.html v1 format. Keep it in memory
// only. A null preference with no marks is an explicit withdrawal.
export function readScreeningResponse(
  text: string,
  copy: ScreeningCopy,
): ScreeningResponse {
  let raw: unknown;
  try {
    if (
      text.length > responseLimit ||
      new TextEncoder().encode(text).length > responseLimit
    )
      throw Error();
    raw = JSON.parse(text);
  } catch {
    throw Error(invalidResponse);
  }
  if (
    !exact(raw, ["format", "sha256", "preference", "marks"]) ||
    raw.format !== "heirloom.screening-response.v1" ||
    !digest(raw.sha256) ||
    !(
      raw.preference === null ||
      raw.preference === "this" ||
      raw.preference === "other"
    ) ||
    !Array.isArray(raw.marks) ||
    raw.marks.length > 100
  )
    throw Error(invalidResponse);
  if (raw.sha256 !== copy.sha256)
    throw Error(
      "Esta respuesta corresponde a otra copia. Montaje solo acepta la versión actual. Para una versión anterior, ábrela junto a su respuesta en el visor familiar.",
    );
  const times = new Set<number>(),
    marks: ScreeningMark[] = [];
  for (const item of raw.marks) {
    if (
      !exact(item, ["seconds", "choice"]) ||
      (item.choice !== "keep" && item.choice !== "skip") ||
      typeof item.seconds !== "number" ||
      !Number.isFinite(item.seconds) ||
      item.seconds < 0 ||
      item.seconds > copy.seconds ||
      times.has(item.seconds)
    )
      throw Error(invalidResponse);
    times.add(item.seconds);
    marks.push({ seconds: item.seconds, choice: item.choice });
  }
  return {
    preference: raw.preference,
    marks: marks.sort((a, b) => a.seconds - b.seconds),
  };
}

// The offline viewer records HTMLMediaElement.currentTime. A paused frame
// can report a timestamp one microsecond below its 30 fps boundary. Convert
// once on a whole-microsecond clock, without rounding half a frame early.
export function screeningFrame(seconds: number) {
  const micros = Math.round(seconds * 1_000_000);
  const next = Math.ceil((micros * 30) / 1_000_000);
  return next * 1_000_000 - micros * 30 <= 30 ? next : next - 1;
}

export function screeningPoint(p: Project, mark: ScreeningMark) {
  const edl = p.edl!,
    catalog = p.catalog!;
  const acts = clean(edl),
    cuts = acts.flat();
  const photos = new Map(
    albumPhotos(catalog).map(({ c }) => [c.clipId, c.frames]),
  );
  const film = indexTimeline(cuts, photos);
  const frame = screeningFrame(mark.seconds);
  const at = film.locate(frame);
  const view = { ...at, trial: undefined };
  const pin = edl.keptMoment;
  // The mux can outlast the picture by some AAC padding. We can show the
  // final frame for a mark at the end without attributing it to a shot.
  if (
    mark.choice !== "keep" ||
    frame >= film.frames ||
    !pin?.answer ||
    !validMoment(pin, catalog)
  )
    return view;
  const { cut, overlay, start } = film.shots[at.index];
  if (
    !cut.keepOriginalAudio ||
    !cut.cutawayPhotoId ||
    !photos.has(cut.cutawayPhotoId) ||
    !overlay ||
    at.offset < overlay.start ||
    at.offset >= overlay.end
  )
    return view;
  const first = momentAt(cuts, pin);
  if (first < 0) return view;
  // Anchor to this occurrence of the protected reply. The same movie
  // can reuse a recording, and a pin may include air around the words.
  const offset = film.shots[first].start - cuts[first].inFrame;
  if (
    frame < offset + pin.answer.inFrame ||
    frame >= offset + pin.answer.outFrame
  )
    return view;
  const { cutawayPhotoId, ...recording } = cut;
  const next = replaceAt(acts, at.index, recording);
  if (momentAt(next.flat(), pin) !== first) return view;
  return {
    ...at,
    trial: {
      acts: next,
      range: { start: start + overlay.start, end: start + overlay.end },
    },
  };
}
