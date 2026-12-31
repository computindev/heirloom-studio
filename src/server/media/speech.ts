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

export function speechRegions(scores: number[], frames: number) {
  const voice: { inFrame: number; outFrame: number }[] = [];
  let start = -1,
    last = -1,
    confident = 0;
  for (let i = 0; i <= scores.length; i++) {
    const value = scores[i] ?? 0;
    if (value >= 0.68) {
      if (start < 0) start = i;
      confident++;
    }
    if (start < 0) continue;
    if (value >= 0.38) last = i;
    if (i < scores.length && i - last < 7) continue;
    const inFrame = Math.max(0, Math.floor((start * size * 30) / rate) - 3);
    const outFrame = Math.min(
      frames,
      Math.ceil(((last + 1) * size * 30) / rate) + 4,
    );
    if (confident >= 5 && outFrame > inFrame) {
      const prior = voice.at(-1);
      if (prior && prior.outFrame >= inFrame) prior.outFrame = outFrame;
      else voice.push({ inFrame, outFrame });
    }
    start = -1;
    confident = 0;
  }
  return voice;
}

export async function analyzeSpeech(
  path: string,
  frames: number,
  tmp: string,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const { ort, session } = await (model ??= init());
  const pcm = join(tmp, "speech.pcm");
  await ff(
    [
      "-i",
      path,
      "-map",
      "0:a:0",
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
    return speechRegions(scores, frames);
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
  const cache = artifact(p, clip.clipId + "-silero6-v1.json");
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
