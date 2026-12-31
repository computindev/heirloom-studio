import { accessSync, constants, readFileSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, delimiter, isAbsolute } from "node:path";
import type { Catalog } from "../../schemas/contracts";
import { execute, ff, isStorageFailure } from "./process";
import { Schema as S } from "effect";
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
    }),
  ),
});
// Whisper timestamps can overrun the last frame. Keep speech supported by
// the local detector and trim excess silence, retaining Silero's handles.
export function alignWords(raw: unknown, clip: Clip) {
  const { transcription } = S.decodeUnknownSync(Whisper)(raw);
  const voice = clip.voice ?? [];
  return transcription.flatMap(({ offsets, text }) => {
    text = text
      .trim()
      .replace(/^"(.+)"$/, "$1")
      .trim();
    const a = Math.floor(offsets.from * 0.03),
      b = Math.min(clip.frames, Math.ceil(offsets.to * 0.03));
    if (!text || b <= a || /^\[.*\]$/.test(text)) return [];
    const hits = voice.filter((v) => v.inFrame < b && a < v.outFrame);
    if (!hits.length) return [];
    return [
      {
        inFrame: Math.max(a, hits[0].inFrame),
        outFrame: Math.min(b, hits.at(-1)!.outFrame),
        text,
        intent: "unknown" as const,
      },
    ];
  });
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
        "-oj",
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
    return {
      lines: alignWords(JSON.parse(readFileSync(base + ".json", "utf8")), clip),
    };
  } catch (error) {
    signal.throwIfAborted();
    if (isStorageFailure(error)) throw error;
    return { issue: "failed" as const };
  } finally {
    rmSync(base + ".wav", { force: true });
    rmSync(base + ".json", { force: true });
  }
}
