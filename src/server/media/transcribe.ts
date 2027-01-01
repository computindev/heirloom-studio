import { accessSync, constants, readFileSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, delimiter, isAbsolute } from "node:path";
import type { Catalog } from "../../schemas/contracts";
import { execute, ff, isStorageFailure } from "./process";
import { Schema as S } from "effect";
import {
  exchanges,
  interpretSpanish,
  exchangePauseFrames,
} from "../../dialogue";
type Clip = Catalog["clips"][number];
function file(path: string, mode: number) {
  if (!isAbsolute(path)) return false;
  try {
    accessSync(path, mode);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
export function whisperSetup() {
  const model =
    process.env.WHISPER_MODEL || join(homedir(), ".heirloom", "ggml-base.bin");
  if (!file(model, constants.R_OK)) return;
  const candidates = process.env.WHISPER_PATH
    ? [process.env.WHISPER_PATH]
    : (process.env.PATH ?? "")
        .split(delimiter)
        .map((d) => join(d, "whisper-cli"));
  const binary = candidates.find((x) => file(x, constants.X_OK));
  if (binary) return { binary, model };
}

const Whisper = S.Struct({
  transcription: S.Array(
    S.Struct({
      offsets: S.Struct({ from: S.Natural, to: S.Natural }),
      text: S.String,
      tokens: S.optional(S.Array(S.Struct({ text: S.String, p: S.Finite }))),
    }),
  ),
});
// The detector supports a listening window, not the spelling of a quote.
// Whisper supplies probabilities for word pieces in full JSON. Ignore
// punctuation and control tokens. Weak guesses are unsafe to index as words.
function reliable(
  tokens: readonly { text: string; p: number }[] | undefined,
  requireTokens: boolean,
) {
  if (!tokens) return !requireTokens;
  const words = tokens.filter(
    (t) => !t.text.startsWith("[_") && /[\p{L}\p{N}]/u.test(t.text),
  );
  return (
    words.length > 0 &&
    words.every((t) => t.p >= 0.3 && t.p <= 1) &&
    words.reduce((sum, t) => sum + t.p, 0) >= 0.65 * words.length
  );
}

export function alignTranscript(
  raw: unknown,
  clip: Clip,
  requireTokens = false,
) {
  const { transcription } = S.decodeUnknownSync(Whisper)(raw);
  const voice = clip.voice ?? [];
  const candidates = transcription.flatMap(({ offsets, text, tokens }) => {
    text = text
      .trim()
      .replace(/^"(.+)"$/, "$1")
      .trim();
    const a = Math.floor(offsets.from * 0.03),
      b = Math.min(clip.frames, Math.ceil(offsets.to * 0.03));
    if (!text || b <= a || /^\[.*\]$/.test(text)) return [];
    const hits = voice.filter((v) => v.inFrame < b && a < v.outFrame);
    const covered = hits.reduce(
      (sum, v) => sum + Math.min(b, v.outFrame) - Math.max(a, v.inFrame),
      0,
    );
    const crossesGap = hits.some(
      (v, i) => i > 0 && v.inFrame - hits[i - 1].outFrame > exchangePauseFrames,
    );
    // Very brief intersections cannot support a whole sentence. Dead air
    // between replies contributes no evidence for the words.
    // Allow quick replies without publishing an entire sentence in a
    // fraction of a second (at least 100 ms of voice per written word).
    const wordCount = text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
    const supported =
      covered >= Math.max(6, (b - a) / 5, 3 * wordCount) &&
      !crossesGap &&
      reliable(tokens, requireTokens);
    return [
      {
        a,
        b,
        text,
        supported,
        inFrame: hits.length ? Math.max(a, hits[0].inFrame) : a,
        outFrame: hits.length ? Math.min(b, hits.at(-1)!.outFrame) : b,
      },
    ];
  });
  // Find the smallest consecutive lines supporting a privacy request.
  // Their original ASR interval includes any tail or masked speech missed
  // by Silero. Never expand through unrelated lines simply because a
  // neighbour was uncertain. The longest sensitive phrase spans five words.
  const guards: { inFrame: number; outFrame: number; bounded: true }[] = [];
  const windows = exchanges({ ...clip, transcript: null });
  // A hesitation can be longer than the usual pause when background
  // voices continue. Use the actual exchange in that case.
  const connected = (end: number, start: number) =>
    start - end <= exchangePauseFrames ||
    windows.some((v) => v.inFrame < end && start < v.outFrame);
  for (let i = 0; i < candidates.length; i++) {
    let text = "";
    let uncertain = false;
    const end = candidates[i];
    for (let start = i; start >= Math.max(0, i - 5); start--) {
      const line = candidates[start];
      if (start < i && !connected(line.b, candidates[start + 1].a)) break;
      text = (line.text + " " + text).trim();
      // Even a confident line may be clipped at the VAD boundary.
      // Its unaligned leading and trailing words still need review.
      uncertain ||=
        !line.supported || line.a < line.inFrame || line.b > line.outFrame;
      if (interpretSpanish(text) !== "delicate") continue;
      // A shorter request ending earlier belongs to that earlier line.
      if (
        start < i &&
        interpretSpanish(
          candidates
            .slice(start, i)
            .map((x) => x.text)
            .join(" "),
        ) === "delicate"
      )
        break;
      if (!uncertain) break;
      let inFrame = line.a,
        outFrame = end.b;
      for (const v of windows) {
        if (v.inFrame < end.b && line.a < v.outFrame) {
          inFrame = Math.min(inFrame, v.inFrame);
          outFrame = Math.max(outFrame, v.outFrame);
        }
      }
      guards.push({ inFrame, outFrame, bounded: true });
      break;
    }
  }
  const reservedVoice: typeof guards = [];
  for (const guard of guards.sort((a, b) => a.inFrame - b.inFrame)) {
    const prev = reservedVoice.at(-1);
    if (prev && guard.inFrame <= prev.outFrame)
      prev.outFrame = Math.max(prev.outFrame, guard.outFrame);
    else reservedVoice.push(guard);
  }
  const lines: NonNullable<Clip["transcript"]>[number][] = [];
  let omitted: { start: number; end: number } | undefined;
  // Mark a middle gap once, on the following line. With no more words
  // in this exchange the surviving quote needs its own trailing marker.
  function finishGap(nextStart?: number) {
    if (!omitted) return false;
    const previous = lines.at(-1);
    const leading =
      nextStart !== undefined && connected(omitted.end, nextStart);
    if (
      previous &&
      connected(previous.outFrame, omitted.start) &&
      (!leading ||
        nextStart === undefined ||
        !connected(previous.outFrame, nextStart))
    )
      lines[lines.length - 1] = { ...previous, omissionAfter: true };
    omitted = undefined;
    return leading;
  }
  for (const { supported, inFrame, outFrame, text } of candidates) {
    if (
      !supported ||
      reservedVoice.some((v) => v.inFrame < outFrame && inFrame < v.outFrame)
    ) {
      // An omitted first line may be a negation. Treat the next
      // interpretation as uncertain even when no earlier quote survived.
      omitted = { start: omitted?.start ?? inFrame, end: outFrame };
      continue;
    }
    lines.push({
      inFrame,
      outFrame,
      text,
      intent: "unknown",
      ...(finishGap(inFrame) ? { omissionBefore: true } : {}),
    });
  }
  finishGap();
  return { lines, ...(reservedVoice.length ? { reservedVoice } : {}) };
}

export function alignWords(raw: unknown, clip: Clip) {
  return alignTranscript(raw, clip).lines;
}
export async function transcribe(
  wav: string,
  clip: Clip,
  tmp: string,
  signal: AbortSignal,
  language: "es" | "en" = "es",
) {
  const setup = whisperSetup();
  if (!setup) return { issue: "unavailable" as const };
  const base = join(tmp, clip.clipId + "-" + language);
  try {
    await ff(
      [
        "-i",
        wav,
        "-map",
        "0:a:0",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        base + ".wav",
      ],
      signal,
    );
    await execute(
      setup.binary,
      [
        "-m",
        setup.model,
        "-l",
        language,
        "-f",
        base + ".wav",
        "-ojf",
        "-of",
        base,
        "-t",
        "3",
        "-np",
        "-ml",
        "52",
        "-sow",
      ],
      signal,
    );
    return alignTranscript(
      JSON.parse(readFileSync(base + ".json", "utf8")),
      clip,
      true,
    );
  } catch (error) {
    signal.throwIfAborted();
    if (isStorageFailure(error)) throw error;
    return { issue: "failed" as const };
  } finally {
    rmSync(base + ".wav", { force: true });
    rmSync(base + ".json", { force: true });
  }
}
