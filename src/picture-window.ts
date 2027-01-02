import type { Project } from "./schemas/commands";
import { clean } from "./arrange";
import { indexTimeline } from "./comparison";
import { albumPhotos } from "./cutaway";
import { momentAt, validMoment } from "./kept-moment";

// Which of the photographed seconds actually cover words the owner pinned?
// This checks the first complete occurrence, even if a recording is repeated.
export function answerOverlay(
  p: Project,
  film: ReturnType<typeof indexTimeline>,
  index: number,
) {
  const shot = film.shots[index];
  const pin = p.edl?.keptMoment;
  if (
    !p.catalog ||
    !shot?.overlay ||
    !pin?.answer ||
    !validMoment(pin, p.catalog)
  )
    return;
  const { cut, overlay } = shot;
  if (
    !cut.keepOriginalAudio ||
    cut.clipId !== pin.clipId ||
    !albumPhotos(p.catalog).some(({ c }) => c.clipId === cut.cutawayPhotoId)
  )
    return;
  const first = momentAt(
    film.shots.map(({ cut }) => cut),
    pin,
  );
  if (first < 0) return;
  const offset = film.shots[first].start - film.shots[first].cut.inFrame;
  const left = offset + pin.answer.inFrame,
    right = offset + pin.answer.outFrame;
  const start = shot.start + overlay.start,
    end = shot.start + overlay.end;
  if (start >= right || end <= left || cut.inFrame + offset !== shot.start)
    return;
  return { first, left, right, start, end };
}

// Movie frames are half-open. The camera starts at "source" in its own
// recording. Play the whole reply and overlay, with up to one extra second
// inside each boundary shot. Never reach into an adjacent, unrelated take.
export function pictureWindow(p: Project, index: number) {
  if (!p.edl || !p.catalog || !Number.isSafeInteger(index) || index < 0) return;
  const film = indexTimeline(
    clean(p.edl).flat(),
    new Map(albumPhotos(p.catalog).map(({ c }) => [c.clipId, c.frames])),
  );
  const overlap = answerOverlay(p, film, index);
  if (!overlap || film.frames !== p.edl.durationFrames) return;
  const { start, end, left, right } = overlap;
  const { cut, overlay } = film.shots[index];
  const clipId = cut.clipId,
    source = cut.inFrame + overlay!.start;
  const begin = Math.min(left, start),
    finish = Math.max(right, end);
  const spare = 450 - (finish - begin);
  if (spare < 0) return;
  const from = Math.max(
    film.shots[film.locate(begin).index].start,
    begin - Math.min(30, Math.ceil(spare / 2)),
  );
  const to = Math.min(
    film.shots[film.locate(finish - 1).index].end,
    finish + 30,
    from + 450,
  );
  const clip = p.catalog.clips.find((c) => c.clipId === clipId);
  if (
    !clip ||
    ![from, to, start, end, source].every(Number.isSafeInteger) ||
    from < 0 ||
    source < 0 ||
    start >= end ||
    source + end - start > clip.frames ||
    to > film.frames
  )
    return;
  return { from, to, start, end, source, clipId };
}
