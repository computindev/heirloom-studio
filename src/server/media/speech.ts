// Silero VAD v6 (MIT, Silero Team). Local model and CPU WASM runtime only.
// Recurrent state and the 64-sample context belong to one recording.
import { createRequire } from "node:module";
import {
  readFileSync,
  existsSync,
  readSync,
  openSync,
  closeSync,
} from "node:fs";
import { setImmediate } from "node:timers/promises";
import { join } from "node:path";
import type { Project } from "../../schemas/commands";
import { artifact, atomic } from "../jobs/db";
import { ff } from "./process";
import type { Catalog } from "../../schemas/contracts";
import { exchangePauseFrames } from "../../dialogue";

type Clip = Catalog["clips"][number];
const local = createRequire(import.meta.url);
const rate = 16000,
  size = 512;
async function init() {
  const ort = await import("onnxruntime-web");
  ort.env.wasm.numThreads = 1;
  const weights = readFileSync(
    local.resolve("@ricky0123/vad-web/dist/silero_vad_v6.onnx"),
  );
  const session = await ort.InferenceSession.create(weights, {
    executionProviders: ["wasm"],
  });
  return { ort, session };
}
let model: ReturnType<typeof init> | undefined;

export function speechRegions(
  scores: number[],
  frames: number,
  filtered = false,
) {
  const attack = filtered ? 0.5 : 0.68;
  const release = filtered ? 0.25 : 0.38;
  const minimum = filtered ? 4 : 5;
  const voice: { inFrame: number; outFrame: number }[] = [];
  let start = -1,
    last = -1,
    confident = 0;
  for (let i = 0; i <= scores.length; i++) {
    const value = scores[i] ?? 0;
    if (value >= attack) {
      if (start < 0) start = i;
      confident++;
    }
    if (start < 0) continue;
    if (value >= release) last = i;
    if (i < scores.length && i - last < 7) continue;
    const inFrame = Math.max(0, Math.floor((start * size * 30) / rate) - 3);
    const outFrame = Math.min(
      frames,
      Math.ceil(((last + 1) * size * 30) / rate) + 4,
    );
    if (confident >= minimum && outFrame > inFrame) {
      const prior = voice.at(-1);
      if (prior && prior.outFrame >= inFrame) prior.outFrame = outFrame;
      else voice.push({ inFrame, outFrame });
    }
    start = -1;
    confident = 0;
  }
  return voice;
}

type Interval = { inFrame: number; outFrame: number };
const duration = (v: Interval) => v.outFrame - v.inFrame;

// A second pass is bounded to short recordings with little speech. Leave
// an established conversation and a long recording's scan untouched.
export function needsAnotherListen(voice: readonly Interval[], frames: number) {
  return (
    frames <= 90 * 30 &&
    !voice.some((v) => duration(v) >= 60) &&
    voice.reduce((sum, v) => sum + duration(v), 0) < frames / 5
  );
}

// Both detector passes are sorted and internally disjoint. Require 1.2 s
// of new evidence in one exchange. Neither dead air nor overlap with the
// ordinary pass can promote an isolated chirp or stretch a strong phrase.
export function extendVoiceTiming(
  primary: readonly Interval[],
  filtered: readonly Interval[],
) {
  const added: Interval[] = [];
  let cursor = 0,
    group = 0,
    fresh = 0;
  for (const [i, span] of filtered.entries()) {
    fresh += duration(span);
    while (cursor < primary.length && primary[cursor].outFrame <= span.inFrame)
      cursor++;
    for (
      let j = cursor;
      j < primary.length && primary[j].inFrame < span.outFrame;
      j++
    ) {
      fresh -=
        Math.min(span.outFrame, primary[j].outFrame) -
        Math.max(span.inFrame, primary[j].inFrame);
    }
    const next = filtered[i + 1];
    if (next && next.inFrame - span.outFrame <= exchangePauseFrames) continue;
    if (fresh >= 36) added.push(...filtered.slice(group, i + 1));
    group = i + 1;
    fresh = 0;
  }
  const result: Interval[] = [];
  for (const span of [...primary, ...added].sort(
    (a, b) => a.inFrame - b.inFrame,
  )) {
    const prev = result.at(-1);
    if (prev && prev.outFrame >= span.inFrame)
      prev.outFrame = Math.max(prev.outFrame, span.outFrame);
    else result.push({ ...span });
  }
  return result;
}

export async function analyzeSpeech(
  path: string,
  frames: number,
  tmp: string,
  signal: AbortSignal,
) {
  const primary = await scan(path, frames, tmp, signal, false);
  if (!needsAnotherListen(primary, frames)) return primary;
  const filtered = await scan(path, frames, tmp, signal, true);
  return extendVoiceTiming(primary, filtered);
}

// A mono downmix can erase an out-of-phase voice. Before offering an
// original-only soundtrack, check each side of just the proposed passage.
// A positive result vetoes the offer and never auto-enables the microphone.
export async function channelHasSpeech(
  path: string,
  window: Interval,
  tmp: string,
  signal: AbortSignal,
) {
  for (const channel of [0, 1]) {
    const spans = await scan(path, duration(window), tmp, signal, false, {
      channel,
      from: window.inFrame,
    });
    if (spans.length) return true;
  }
  return false;
}

async function scan(
  path: string,
  frames: number,
  tmp: string,
  signal: AbortSignal,
  filtered: boolean,
  side?: { channel: number; from: number },
) {
  signal.throwIfAborted();
  const { ort, session } = await (model ??= init());
  const pcm = join(tmp, "speech.pcm");
  await ff(
    [
      ...(side
        ? ["-ss", String(side.from / 30), "-t", String(frames / 30)]
        : []),
      "-i",
      path,
      "-map",
      "0:a:0",
      ...(side ? ["-af", "pan=mono|c0=c" + side.channel] : []),
      // Detector input only. Transcription and the mix always use the original WAV.
      ...(filtered ? ["-af", "highpass=f=180,lowpass=f=3800,volume=18dB"] : []),
      "-ac",
      "1",
      "-ar",
      "16000",
      "-f",
      "s16le",
      pcm,
    ],
    signal,
  );
  const fd = openSync(pcm, "r");
  try {
    const scores: number[] = [];
    const values = new Float32Array(size + 64);
    const input = new ort.Tensor("float32", values, [1, values.length]);
    const sr = new ort.Tensor("int64", BigInt64Array.of(BigInt(rate)), []);
    let state: InstanceType<typeof ort.Tensor> = new ort.Tensor(
      "float32",
      new Float32Array(256),
      [2, 1, 128],
    );
    const chunk = Buffer.alloc(size * 2);
    for (;;) {
      const count = readSync(fd, chunk, 0, chunk.length, null);
      if (!count) break;
      if (scores.length % 64 === 0) {
        await setImmediate();
        signal.throwIfAborted();
      }
      values.copyWithin(0, size);
      for (let i = 0; i < size; i++)
        values[i + 64] =
          i * 2 + 1 < count ? chunk.readInt16LE(i * 2) / 32768 : 0;
      const result = await session.run({ input, sr, state });
      scores.push(Number(result.output.data[0]));
      state = result.stateN;
    }
    signal.throwIfAborted();
    return speechRegions(scores, frames, filtered);
  } finally {
    closeSync(fd);
  }
}

export async function localVoices(
  p: Project,
  clip: Clip,
  tmp: string,
  signal: AbortSignal,
) {
  const cache = artifact(p, clip.clipId + "-silero6-v2.json");
  if (existsSync(cache)) {
    const text = readFileSync(cache, "utf8");
    try {
      const cached = JSON.parse(text);
      if (
        Array.isArray(cached) &&
        cached.every(
          (span, i) =>
            Number.isSafeInteger(span?.inFrame) &&
            Number.isSafeInteger(span?.outFrame) &&
            span.inFrame >= (i ? cached[i - 1].outFrame : 0) &&
            span.outFrame > span.inFrame &&
            span.outFrame <= clip.frames,
        )
      )
        return cached as Clip["voice"];
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  const voice = await analyzeSpeech(
    artifact(p, clip.clipId + ".wav"),
    clip.frames,
    tmp,
    signal,
  );
  atomic(cache, voice);
  return voice;
}
