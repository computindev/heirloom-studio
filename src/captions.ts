import { completeAudioAt, exchanges, interpretSpanish } from "./dialogue";
import type { Project } from "./schemas/commands";

export type Caption = {
  inFrame: number;
  outFrame: number;
  cutId: string;
  text: string;
};

const clean = (text: string) =>
  text
    .normalize("NFC")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();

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
        group.some((line) => line.intent === "delicate") ||
        interpretSpanish(group.map((line) => line.text).join(" ")) ===
          "delicate"
      )
        continue;
      let index = at;
      const seen = new Set<string>();
      for (const line of group) {
        const text = clean(line.text);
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
        cues.push({
          inFrame: line.inFrame + offsets[at],
          outFrame: line.outFrame + offsets[at],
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

export function searchCaptions(cues: readonly Caption[], query: string) {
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

export function captionFile(cues: readonly Caption[], format: Format) {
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
