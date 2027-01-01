import {
  completeAudioAt,
  exchanges,
  interpretLines,
  quoteText,
  sensitiveAudio,
} from "./dialogue";
import type { Catalog } from "./schemas/contracts";
import type { Project } from "./schemas/commands";

export type FilmCue = { inFrame: number; outFrame: number; text: string };
export type Caption = FilmCue & { cutId: string };

const clean = (text: string) =>
  text
    .normalize("NFC")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();

// Clip auditions run on a local clock starting at zero. A line crossing
// either edge has no reliable word timing, so keep only complete lines.
export function clipCaptions(
  clip: Catalog["clips"][number],
  start: number,
  end: number,
): Caption[] {
  if (!clip.hasAudio || clip.photo || !clip.transcript?.length) return [];
  const privateExchanges = exchanges(clip).filter((span) =>
    sensitiveAudio(clip, span),
  );
  return clip.transcript
    .flatMap((line) => {
      if (
        !line.text.trim() ||
        !Number.isSafeInteger(line.inFrame) ||
        !Number.isSafeInteger(line.outFrame) ||
        line.inFrame < start ||
        line.outFrame > end ||
        line.inFrame >= line.outFrame ||
        privateExchanges.some(
          (span) =>
            span.inFrame < line.outFrame && span.outFrame > line.inFrame,
        )
      )
        return [];
      return [
        {
          inFrame: line.inFrame - start,
          outFrame: line.outFrame - start,
          cutId: clip.clipId,
          text: quoteText(line),
        },
      ];
    })
    .sort((a, b) => a.inFrame - b.inFrame);
}

// Never use a proposal, a proxy, or the last QA run as proof of what the
// published film contains. A later QA-only run can have no final report.
export function captionsFor(p: Project): Caption[] {
  const { edl, catalog, output } = p;
  const final = output?.receipt?.final;
  if (
    p.mode === "fixture" ||
    !edl ||
    !catalog ||
    catalog.projectId !== p.id ||
    edl.revision !== p.revision ||
    !output?.id ||
    output.revision !== p.revision ||
    !final?.passed ||
    !final.sha256 ||
    !final.hasAudio ||
    !final.decoded ||
    final.fps !== 30 ||
    catalog.fps !== 30 ||
    edl.fps !== 30 ||
    output.frames !== final.frames ||
    Math.abs(final.frames - edl.durationFrames) > 1
  )
    return [];

  const cuts = edl.acts.flat();
  let duration = 0;
  const offsets = cuts.map((cut) => {
    const offset = duration - cut.inFrame;
    duration += cut.outFrame - cut.inFrame;
    return offset;
  });
  if (duration !== edl.durationFrames) return [];

  const cues: Caption[] = [];
  for (const clip of catalog.clips) {
    const { clipId, transcript } = clip;
    if (
      !clip.hasAudio ||
      clip.photo ||
      !transcript?.length ||
      p.indexErrors?.[clipId] ||
      p.evidence?.[clipId]?.provider === "fixture" ||
      !cuts.some((cut) => cut.clipId === clipId && cut.keepOriginalAudio)
    )
      continue;
    const lines = [...transcript].sort((a, b) => a.inFrame - b.inFrame);
    let first = 0;
    for (const exchange of exchanges(clip)) {
      // Keep each line's actual timing, but require the whole exchange
      // (including replies and VAD) to be audible and safe to share.
      while (first < lines.length && lines[first].inFrame < exchange.inFrame)
        first++;
      let end = first;
      while (end < lines.length && lines[end].inFrame < exchange.outFrame)
        end++;
      const group = lines.slice(first, end);
      first = end;
      if (!group.length) continue;
      const at = completeAudioAt(cuts, clipId, exchange);
      if (
        at < 0 ||
        exchange.outFrame + offsets[at] > final.frames ||
        clip.reservedVoice?.some(
          (v) => v.inFrame < exchange.outFrame && exchange.inFrame < v.outFrame,
        ) ||
        interpretLines(group) === "delicate"
      )
        continue;
      // Whisper can round consecutive boundaries to the same video frame.
      // Limit display adjustments to this already approved exchange.
      const start = cues.length;
      let index = at;
      const seen = new Set<string>();
      let omittedAfterPrevious = false;
      for (const line of group) {
        const text = clean(quoteText(line));
        if (
          !text ||
          line.inFrame >= line.outFrame ||
          line.outFrame > exchange.outFrame
        )
          continue;
        while (cuts[index].outFrame <= line.inFrame) index++;
        const key = [line.inFrame, line.outFrame, text].join("/");
        if (seen.has(key)) continue;
        seen.add(key);
        const inFrame = line.inFrame + offsets[at];
        const outFrame = line.outFrame + offsets[at];
        const prev = cues.length > start ? cues.at(-1) : undefined;
        const omitted = omittedAfterPrevious || line.omissionBefore;
        omittedAfterPrevious = !!line.omissionAfter;
        if (prev && prev.cutId === cuts[index].cutId) {
          const gap = inFrame - prev.outFrame;
          // A one-syllable caption followed immediately by a reaction
          // is unreadable as a separate flash. Keep both words, the first
          // onset and final release. Never join two clips or long lines.
          if (
            !omitted &&
            gap >= -1 &&
            gap <= 2 &&
            (prev.outFrame - prev.inFrame < 12 || outFrame - inFrame < 12) &&
            prev.text.length + text.length + 1 <= 72 &&
            outFrame - prev.inFrame <= 180 &&
            inFrame >= prev.inFrame &&
            outFrame > prev.outFrame
          ) {
            prev.text += " " + text;
            prev.outFrame = outFrame;
            continue;
          }
          if (gap === -1 && prev.inFrame < inFrame) prev.outFrame = inFrame;
        }
        cues.push({
          inFrame,
          outFrame,
          cutId: cuts[index].cutId,
          text,
        });
      }
    }
  }
  return cues.sort((a, b) => a.inFrame - b.inFrame || a.outFrame - b.outFrame);
}

// Ignore accents in a search without conflating Spanish ñ and n. The original
// spelling is retained for playback, navigation and both download formats.
function searchKey(text: string) {
  return text
    .toLocaleLowerCase("es")
    .normalize("NFD")
    .replace(/[\u0301\u0308]/g, "")
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function searchCaptions<T extends FilmCue>(
  cues: readonly T[],
  query: string,
) {
  const term = searchKey(query);
  return cues.filter((cue) => !term || searchKey(cue.text).includes(term));
}

type Format = "srt" | "vtt";
export function captionTimestamp(frame: number, format: Format = "vtt") {
  const ms = Math.round((frame * 1000) / 30);
  const time = [
    Math.floor(ms / 3600000),
    Math.floor(ms / 60000) % 60,
    Math.floor(ms / 1000) % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  return (
    time + (format === "srt" ? "," : ".") + String(ms % 1000).padStart(3, "0")
  );
}

export function captionFile(cues: readonly FilmCue[], format: Format) {
  const srt = format === "srt";
  const lines = srt ? [] : ["WEBVTT", ""];
  let count = 0;
  for (const cue of cues) {
    const text = clean(cue.text);
    if (
      !text ||
      !Number.isSafeInteger(cue.inFrame) ||
      !Number.isSafeInteger(cue.outFrame) ||
      cue.inFrame < 0 ||
      cue.outFrame <= cue.inFrame
    )
      continue;
    if (srt) lines.push(String(++count));
    lines.push(
      captionTimestamp(cue.inFrame, format) +
        " --> " +
        captionTimestamp(cue.outFrame, format),
      text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;"),
      "",
    );
  }
  const newline = srt ? "\r\n" : "\n";
  return lines.join(newline) + newline;
}
