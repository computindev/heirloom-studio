import type { Project } from "./schemas/commands";
import type { Catalog } from "./schemas/contracts";
import { laughterEvents, sensitiveAudio, quoteText } from "./dialogue";

type Clip = Catalog["clips"][number];
type Source = Pick<Project, "catalog" | "edl" | "indexErrors" | "evidence">;
type Span = { inFrame: number; outFrame: number };
type Event =
  "listen" | "voice" | "laughter" | "transcript" | "sonrisa" | "abrazo";

export type ClipFilters = {
  text?: string;
  moment?: "all" | Event | "gestures";
  media?: "all" | "photo" | "video";
  usage?: "all" | "used" | "unused";
  pending?: boolean;
  order?: "original" | "longest" | "shortest" | "timeline";
};

export type ClipHit = {
  clipId: string;
  kind: Event | "description";
  inFrame: number;
  outFrame?: number;
  text: string;
};

// Names, punctuation and decomposed accents vary between phones and transcripts.
export function foldClipText(text: string) {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function validClipRange(c: Clip, s: Span) {
  return (
    Number.isSafeInteger(s.inFrame) &&
    Number.isSafeInteger(s.outFrame) &&
    s.inFrame >= 0 &&
    s.inFrame < s.outFrame &&
    s.outFrame <= c.frames
  );
}

// Keep every timed occurrence, but only one row for each matching clip.
// Event filters select clips. Within one clip an exact quote takes precedence
// over a description or an unrelated event elsewhere in the recording.
function occurrences(
  c: Clip,
  matches: ((text: string) => boolean) | undefined,
  moment: ClipFilters["moment"],
  samples?: readonly number[],
): ClipHit[] {
  const { clipId, description } = c;
  // An archive may keep timing-only boundaries for deliberately withheld words.
  if (
    moment === "listen" &&
    (c.photo ||
      !c.hasAudio ||
      c.reservedVoice?.length ||
      c.transcript?.some((line) => line.text.trim()))
  )
    return [];
  const lines =
    c.hasAudio && (matches || moment === "voice" || moment === "transcript")
      ? (c.transcript ?? []).filter(
          (t) => validClipRange(c, t) && t.text.trim(),
        )
      : [];
  const quotes = lines
    .filter((t) => matches?.(t.text))
    .map((line) => ({
      clipId,
      kind: "transcript" as const,
      inFrame: line.inFrame,
      outFrame: line.outFrame,
      text: quoteText(line),
    }));
  if (matches && !quotes.length && !matches(description)) return [];

  const events: ClipHit[] = [];
  function add(kind: Event, s: Span, text = description) {
    if (validClipRange(c, s))
      events.push({
        clipId,
        kind,
        inFrame: s.inFrame,
        outFrame: s.outFrame,
        text,
      });
  }
  if (moment && moment !== "all") {
    if (moment === "listen") {
      for (const span of c.voice ?? []) add("listen", span);
    } else if (moment === "voice" || moment === "transcript") {
      const voice =
        c.hasAudio && moment === "voice"
          ? (c.voice ?? []).filter((v) => validClipRange(c, v))
          : [];
      for (const v of voice) add("voice", v);
      // A timed transcript also supports speech when there is no matching VAD interval.
      for (const line of lines)
        if (
          !voice.some(
            (v) => v.inFrame < line.outFrame && v.outFrame > line.inFrame,
          )
        )
          add("transcript", line, quoteText(line));
    } else if (moment === "laughter") {
      for (const e of laughterEvents(c)) add("laughter", e);
    } else {
      for (const e of c.moments ?? [])
        if (
          (moment === "gestures" || e.kind === moment) &&
          e.outFrame === e.inFrame + 1 &&
          (!samples || samples.includes(e.inFrame))
        )
          add(e.kind, e);
    }
    if (!events.length) return [];
  }
  if (quotes.length) return quotes.sort((a, b) => a.inFrame - b.inFrame);
  if (events.length) return events.sort((a, b) => a.inFrame - b.inFrame);
  return [{ clipId, kind: "description", inFrame: 0, text: description }];
}

export function searchClips(
  source: Source,
  filters: ClipFilters = {},
  matchText?: (text: string) => boolean,
) {
  const clips = source.catalog?.clips ?? [];
  const query = foldClipText(filters.text ?? "");
  const matches =
    matchText ??
    (query ? (text: string) => foldClipText(text).includes(query) : undefined);
  const timeline = new Map<string, number>();
  for (const cut of source.edl?.acts.flat() ?? []) {
    if (!timeline.has(cut.clipId)) timeline.set(cut.clipId, timeline.size);
    if (cut.cutawayPhotoId && !timeline.has(cut.cutawayPhotoId))
      timeline.set(cut.cutawayPhotoId, timeline.size);
  }
  const order = filters.order;
  let pending = 0;
  const results = clips.flatMap((clip, position) => {
    const failed = Object.hasOwn(source.indexErrors ?? {}, clip.clipId);
    if (failed) pending++;
    if (filters.pending && !failed) return [];
    if (
      (filters.media === "photo" && !clip.photo) ||
      (filters.media === "video" && clip.photo)
    )
      return [];
    const index = timeline.get(clip.clipId);
    if (
      filters.usage &&
      filters.usage !== "all" &&
      (!source.edl || (index !== undefined) !== (filters.usage === "used"))
    )
      return [];
    if (
      filters.moment === "listen" &&
      source.evidence?.[clip.clipId]?.provider === "fixture"
    )
      return [];
    const hits = occurrences(
      clip,
      matches,
      filters.moment,
      source.evidence?.[clip.clipId]?.sampleFrames,
    );
    if (!hits.length) return [];
    const rank =
      order === "longest"
        ? -clip.frames
        : order === "shortest"
          ? clip.frames
          : order === "timeline"
            ? (index ?? timeline.size)
            : position;
    return [{ clip, position, rank, hits }];
  });
  results.sort((a, b) => a.rank - b.rank || a.position - b.position);
  return {
    total: clips.length,
    pending,
    rows: results.map((r) => r.clip),
    hits: results.flatMap((r) => r.hits),
  };
}

export function momentUrl(
  src: string,
  clipId: string,
  from: number,
  to: number,
  reviewed?: boolean,
) {
  return (
    src +
    "?" +
    new URLSearchParams({
      moment: clipId,
      from: String(from),
      to: String(to),
      ...(reviewed && { reviewed: "1" }),
    })
  );
}

// A sampled gesture is only evidence for one frame. Give viewers context
// without changing the timestamps or the evidence stored in the catalog.
export function previewRange(
  clip: Clip,
  frame: number,
  outFrame?: number,
): Span {
  const start =
    Number.isSafeInteger(frame) && frame >= 0 && frame < clip.frames
      ? frame
      : 0;
  const end =
    outFrame !== undefined && validClipRange(clip, { inFrame: start, outFrame })
      ? outFrame
      : clip.frames;
  if (
    end === start + 1 &&
    clip.moments?.some((m) => m.inFrame === start && m.outFrame === end)
  )
    return {
      inFrame: Math.max(0, start - 15),
      outFrame: Math.min(clip.frames, end + 30),
    };
  return { inFrame: start, outFrame: end };
}

export function previewNeedsReview(
  clip: Clip,
  frame: number,
  outFrame?: number,
) {
  return sensitiveAudio(clip, previewRange(clip, frame, outFrame));
}

// Use the same source clock in the library and beside a long recording.
// For short clips keep both endpoints in seconds, including the unit.
export function sourceTime(value: string) {
  const match = /^(?:(\d+):)?(\d+)(?:[.,](\d{1,3}))?$/.exec(value.trim());
  if (!match || (match[1] !== undefined && Number(match[2]) >= 60)) return;
  const seconds = Number(match[1] ?? 0) * 60 + Number(match[2]);
  const ms = Number((match[3] ?? "").padEnd(3, "0"));
  const result = seconds * 30 + Math.round((ms * 30) / 1000);
  return Number.isSafeInteger(result) ? result : undefined;
}
export function cueTime(frame: number) {
  const seconds = frame / 30;
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(2).padStart(5, "0").replace(".", ",")}`;
}
export function clipTime(frame: number) {
  return frame >= 1800
    ? cueTime(frame)
    : (frame / 30).toFixed(2).replace(".", ",") + " s";
}
export function previewClock(start: number, end: number) {
  const format = end >= 1800 ? cueTime : clipTime;
  return format(start) + " – " + format(end);
}
