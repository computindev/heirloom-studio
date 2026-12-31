import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { join, dirname } from "node:path";
import { setImmediate } from "node:timers/promises";
import { song, note, compileProgram } from "walzerjs";
import type { Mood } from "../../scores";

// Original harmonic sketches. Each row gives bass, inner voices and colour.
// The final cadence is composed for the film length, never cut from a loop.
const harmony = {
  "walzer-tender": [
    "d2 a3 e4 f#4",
    "b2 f#3 d4 a4",
    "g2 b3 e4 a4",
    "a2 e3 b3 d4",
    "f#2 a3 d4 e4",
    "g2 d3 b3 f#4",
    "e2 g3 b3 d4",
    "a2 e3 c#4 b4",
  ],
  "walzer-play": [
    "c3 e4 g4 d5",
    "g2 d4 b4 e5",
    "a2 c4 g4 b4",
    "f2 c4 a4 d5",
    "d3 f4 a4 e5",
    "e3 g4 b4 d5",
    "f2 a3 c4 g4",
    "g2 d4 b4 c5",
  ],
  "walzer-memory": [
    "a2 e3 c4 b4",
    "f2 c3 a3 e4",
    "c3 g3 e4 b4",
    "e2 b3 g3 d4",
    "d2 a3 f3 e4",
    "a2 c4 e4 g4",
    "f2 a3 c4 g4",
    "g2 d3 b3 e4",
  ],
};
export function compose(mood: Mood, frames: number) {
  if (!Number.isInteger(frames) || frames < 45 || frames > 18000)
    throw Error("Duración fuera de rango.");
  const bars = Math.max(1, Math.round((frames * mood.bpm) / 7200));
  const bpm = (7200 * bars) / frames;
  const happy = mood.id === "walzer-play",
    memory = mood.id === "walzer-memory";
  const bass: string[] = [],
    keys: string[] = [],
    air: string[] = [],
    answer: string[] = [];
  const palette = harmony[mood.id];
  for (let i = 0; i < bars; i++) {
    const end = i === bars - 1,
      phrase = i % 8;
    const active = i >= Math.floor(bars * 0.23) && i < bars * 0.75;
    const chord = end ? 0 : i === bars - 2 && bars > 3 ? 7 : phrase;
    const [root, low, mid, high] = palette[chord].split(" ");
    bass.push(!end && happy && active ? root + " ~ " + root + " ~" : root);
    air.push("[" + low + "," + mid + "]");
    keys.push(
      end
        ? mid + " ~ ~ ~"
        : happy
          ? phrase % 2
            ? low +
              " ~ [" +
              mid +
              " " +
              high +
              "] ~ " +
              mid +
              " " +
              low +
              " ~ " +
              mid
            : mid + " " + low + " ~ " + high + " ~ " + low + " " + mid + " ~"
          : memory
            ? phrase % 2
              ? mid + " ~ " + low + " ~"
              : low + " ~ ~ " + mid
            : phrase % 2
              ? low + " [" + mid + " " + high + "] ~ " + mid
              : mid + " ~ " + low + " " + high,
    );
    answer.push(
      end || !active
        ? "~"
        : phrase % 2
          ? "~ " + high + " ~ ~"
          : "~ ~ [" + high + " " + mid + "] ~",
    );
  }
  const pattern = (s: string[]) =>
    note("<" + s.map((b) => "[" + b + "]").join(" ") + ">");
  const { score } = compileProgram(
    song(
      { bpm, bars, seed: 813, loop: false, tail: 0 },
      {
        foundation: pattern(bass)
          .sound("sine")
          .gain(0.16)
          .attack(0.045)
          .decay(0.7)
          .sustain(0.38)
          .release(0.35),
        felt: pattern(keys)
          .sound("triangle")
          .lpf(happy ? 2450 : 1390)
          .gain(0.205)
          .pan(0.41)
          .attack(0.009)
          .decay(happy ? 0.17 : 0.43)
          .sustain(0.13)
          .release(0.54)
          .room(0.21),
        warmth: pattern(air)
          .sound("triangle")
          .lpf(740)
          .gain(0.055)
          .pan(0.56)
          .attack(memory ? 0.57 : 0.31)
          .release(0.39)
          .room(0.31),
        glints: pattern(answer)
          .sound("sine")
          .attack(0.014)
          .gain(0.108)
          .pan(0.64)
          .decay(0.24)
          .sustain(0.08)
          .release(0.72)
          .room(0.36),
      },
    ),
  );
  if (Object.keys(score.assets ?? {}).length || !score.events.length)
    throw Error("Partitura local incompatible.");
  return { score, bpm };
}

// walzerjs 0.2.0 ships its Rust DSP as a self-contained WebAssembly module.
// Pin its ABI. Each song gets an isolated instance, no browser, remote samples
// or execution of user text. Render stereo PCM in bounded chunks.
interface Engine extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  music_new(): number;
  music_alloc(size: number): number;
  music_load(handle: number, ptr: number, size: number, rate: number): number;
  music_render(handle: number, count: number): number;
  music_destroy(handle: number): void;
  music_free(ptr: number, size: number): void;
}
let moduleCache: WebAssembly.Module | undefined;
export async function writeScore(
  mood: Mood,
  frames: number,
  path: string,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const { score, bpm } = compose(mood, frames);
  const root = dirname(
    createRequire(import.meta.url).resolve("walzerjs/package.json"),
  );
  moduleCache ??= new WebAssembly.Module(
    readFileSync(join(root, "public/engine/music-engine.wasm")),
  );
  const e = new WebAssembly.Instance(moduleCache).exports as Engine;
  const samples = frames * 1600;
  const json = Buffer.from(JSON.stringify(score));
  const h = e.music_new(),
    ptr = e.music_alloc(json.length);
  const file = await open(path, "wx", 0o600);
  try {
    new Uint8Array(e.memory.buffer, ptr, json.length).set(json);
    if (e.music_load(h, ptr, json.length, 48000) !== 0)
      throw Error("Walzer no pudo preparar la música.");
    const header = Buffer.alloc(44);
    header.write("RIFF");
    header.writeUInt32LE(36 + samples * 4, 4);
    header.write("WAVEfmt ", 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(2, 22);
    header.writeUInt32LE(48000, 24);
    header.writeUInt32LE(192000, 28);
    header.writeUInt16LE(4, 32);
    header.writeUInt16LE(16, 34);
    header.write("data", 36);
    header.writeUInt32LE(samples * 4, 40);
    await file.writeFile(header);
    const fade = Math.min(48000 * 1.35, samples * 0.22);
    for (let pos = 0; pos < samples; pos += 4096) {
      signal.throwIfAborted();
      const count = Math.min(4096, samples - pos),
        start = e.music_render(h, count);
      if (!start) throw Error("Error de síntesis.");
      const pcm = new Float32Array(e.memory.buffer, start, count * 2);
      const out = Buffer.allocUnsafe(count * 4);
      for (let i = 0; i < count; i++) {
        const x = Math.min(1, (samples - 1 - pos - i) / fade);
        const gain = 32767 * x * x * (3 - 2 * x);
        for (let c = 0; c < 2; c++) {
          const v = pcm[i * 2 + c];
          if (!Number.isFinite(v)) throw Error("Señal de audio no válida.");
          out.writeInt16LE(
            Math.round(Math.min(1, Math.max(-1, 5 * v)) * gain),
            4 * i + c * 2,
          );
        }
      }
      await file.writeFile(out);
      if (pos % 65536 === 0) await setImmediate();
    }
  } finally {
    await file.close();
    e.music_free(ptr, json.length);
    e.music_destroy(h);
  }
  return bpm;
}
