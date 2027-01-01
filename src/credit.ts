import { cutawayWindow } from "./cutaway";
import type { Edl } from "./schemas/contracts";

// Use the same film coordinates in the proxy and the export. Allow for
// variation between the browser's Serif and the host's Fontconfig font.
// Round Latin advances up from Noto Serif and DejaVu Serif. In particular,
// a string of lowercase names is much narrower than a string of capitals.
const advances: readonly [string, number][] = [
  [" .·,'ijl", 0.34],
  ["fIJt:;", 0.43],
  ["rsz¡!", 0.54],
  ["aceovxy¿?", 0.61],
  ["bdghknpqu0123456789", 0.66],
  ["FLPSTYZ", 0.7],
  ["ABCEGKRVDX", 0.81],
  ["wHNOQU", 0.89],
  ["m", 0.96],
  ["MW", 1.06],
];

function advance(letter: string) {
  const base = letter.normalize("NFD")[0];
  return advances.find(([letters]) => letters.includes(base))?.[1] ?? 1.18;
}

function units(line: string) {
  return Array.from(line.normalize("NFC")).reduce((n, c) => n + advance(c), 0);
}

// Pick the most even pair of lines, or trio on a narrow frame. The credit
// field holds at most 44 characters. Keep punctuation with the preceding word.
function balanced(text: string, breaks: number[], count: number) {
  let best: string[] | undefined;
  let narrowest = Infinity;
  function split(start: number, lines: string[]) {
    if (lines.length === count - 1) {
      const candidate = [...lines, text.slice(start).trim()];
      const widest = Math.max(...candidate.map(units));
      if (widest < narrowest) {
        best = candidate;
        narrowest = widest;
      }
      return;
    }
    for (const end of breaks) {
      if (end <= start) continue;
      const line = text.slice(start, end).trim();
      if (line) split(end, [...lines, line]);
    }
  }
  split(0, []);
  return best;
}

export function creditLayout(
  raw: string,
  width: number,
  height: number,
  large: boolean | "title" | "opening" = false,
) {
  const text = raw.replace(/\s+/gu, " ").trim();
  if (!text) return;
  const wide = width > height;
  const target = Math.floor(
    large === "title"
      ? height * 0.098
      : large === "opening"
        ? wide
          ? height * 0.078
          : width * 0.075
        : (wide ? height * 0.069 : width * 0.055) * (large ? 1.4 : 1),
  );
  const fit = (lines: string[]) =>
    Math.min(
      target,
      Math.floor((width * 0.82) / Math.max(...lines.map(units))),
    );
  let lines = [text];
  let size = fit(lines);
  const wrap = (breaks: number[]) => {
    for (
      let count = 2;
      count <= (wide ? 2 : 3) && size < target * 0.95;
      count++
    ) {
      const candidate = balanced(text, breaks, count);
      if (candidate && fit(candidate) > size) {
        lines = candidate;
        size = fit(lines);
      }
    }
  };
  if (size < target * 0.95) {
    const breaks = [...text.matchAll(/ (?![·,.;:!?])/gu)].map(
      (match) => match.index + 1,
    );
    wrap(breaks);
    // Only break inside a name when even three whole-word lines on a narrow
    // screen would still be tiny. A grapheme can contain several code points.
    // A large preferred size should not introduce a line break inside
    // a name that already fits legibly across whole-word lines.
    const minimum = wide ? height * 0.069 : width * 0.055;
    if (size < Math.floor(minimum) * 0.8) {
      const segments = new Intl.Segmenter("und", { granularity: "grapheme" });
      wrap(Array.from(segments.segment(text), ({ index }) => index).slice(1));
    }
  }
  return {
    text: lines.join("\n"),
    size,
    padding: Math.round(size * 0.27),
    bottom: Math.round(height * 0.075),
  };
}

// Act boundaries can divide a continuous recording. An inserted photograph
// or a jump in source time starts a genuinely different image.
export function finalImageFrames(
  cuts: readonly Pick<
    Edl["acts"][number][number],
    "clipId" | "inFrame" | "outFrame" | "cutawayPhotoId"
  >[],
  photoFrames: (id: string) => number | undefined,
) {
  let frames = 0;
  for (let i = cuts.length - 1; i >= 0; i--) {
    const cut = cuts[i];
    const overlay =
      cut.cutawayPhotoId && cutawayWindow(cut, photoFrames(cut.cutawayPhotoId));
    frames += cut.outFrame - cut.inFrame - (overlay ? overlay.end : 0);
    const previous = cuts[i - 1];
    if (
      overlay ||
      previous?.clipId !== cut.clipId ||
      previous.outFrame !== cut.inFrame
    )
      break;
  }
  return frames;
}

export function openingLayout(
  title: string,
  width: number,
  height: number,
  large?: boolean,
  lower?: boolean,
) {
  if (!lower && !large) return;
  const card = creditLayout(title, width, height, large ? "title" : "opening");
  return lower && card ? { ...card, bottom: Math.round(height * 0.1) } : card;
}

// An opening can cross technical act boundaries without a change of
// picture. End the new treatment before the first different image.
type OpeningPiece = Pick<
  Edl["acts"][number][number],
  "clipId" | "inFrame" | "outFrame" | "cutawayPhotoId"
>;
export function openingTiming(
  total: number,
  cuts: readonly OpeningPiece[],
  photoFrames: (id: string) => number | undefined,
  lower?: boolean,
) {
  const first = cuts[0];
  if (!lower)
    return {
      length: Math.min(
        86,
        Math.floor(total * 0.42),
        Math.max(50, first.outFrame - first.inFrame - 5),
      ),
      fade: 6,
    };
  let frames = 0;
  for (let i = 0; i < cuts.length; i++) {
    const shot = cuts[i],
      prev = cuts[i - 1];
    if (prev && (prev.clipId !== shot.clipId || prev.outFrame !== shot.inFrame))
      break;
    const insert =
      shot.cutawayPhotoId &&
      cutawayWindow(shot, photoFrames(shot.cutawayPhotoId));
    frames += insert ? insert.start : shot.outFrame - shot.inFrame;
    if (insert) break;
  }
  const length = Math.max(
    1,
    Math.min(
      120,
      Math.floor(total * 0.42),
      frames - Math.min(5, Math.floor(frames / 8)),
    ),
  );
  return { length, fade: Math.max(1, Math.min(6, Math.floor(length / 5))) };
}

// Existing editions, including a deliberate return to the previous style,
// retain their typography when the family changes the words.
export function retitle<T extends { title: string; lowerTitle?: boolean }>(
  look: T,
  title: string,
) {
  const next = { ...look, title };
  if (look.lowerTitle !== undefined) return next;
  if (!look.title.trim() && title.trim()) return { ...next, lowerTitle: true };
  // Clearing a legacy heading is also the first step of typing a new one.
  if (look.title.trim() && !title.trim()) return { ...next, lowerTitle: false };
  return next;
}

export function creditTiming(total: number, lastShot: number) {
  // A short closing shot still gets its own credit. On a longer shot let
  // the picture settle, then allow up to 4.6 seconds for the attribution.
  const settle = Math.min(8, Math.floor(lastShot / 6));
  const length = Math.max(
    1,
    Math.min(138, Math.floor(total * 0.55), lastShot - settle),
  );
  return {
    start: total - length,
    fade: Math.max(1, Math.min(8, Math.floor(length / 4))),
  };
}
