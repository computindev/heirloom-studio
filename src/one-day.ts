import type { YearNote } from "./server/editorial/years";
import { isConfirmedNote } from "./year-date";

export type CameraPhoto = {
  sourceHash: string;
  year: number;
  month: number;
  day: number;
  clock: string;
  position: number;
};

export function fitsNote(photo: CameraPhoto, note?: YearNote) {
  return (
    !note ||
    (isConfirmedNote(note) &&
      note.year === photo.year &&
      (!note.month || note.month === photo.month) &&
      (!note.day || note.day === photo.day))
  );
}

// Camera clocks describe civil time. Never convert them through a timezone,
// or use filenames or import positions to decide the sequence.
export function cameraDays(photos: readonly CameraPhoto[]) {
  const groups = new Map<string, CameraPhoto[]>();
  const seen = new Set<string>();
  for (const photo of photos) {
    if (seen.has(photo.sourceHash)) continue;
    seen.add(photo.sourceHash);
    const key = [photo.year, photo.month, photo.day]
      .map((n) => String(n).padStart(2, "0"))
      .join("-");
    const group = groups.get(key) ?? [];
    group.push(photo);
    groups.set(key, group);
  }
  return [...groups]
    .filter(([, items]) => items.length >= 2)
    .map(([day, items]) => ({
      day,
      photos: items.sort(
        (a, b) =>
          a.clock.localeCompare(b.clock) ||
          a.sourceHash.localeCompare(b.sourceHash),
      ),
    }))
    .sort(
      (a, b) => b.photos.length - a.photos.length || a.day.localeCompare(b.day),
    );
}
