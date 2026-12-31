import { open } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import { song, note, compileProgram } from "walzerjs";
import type { Mood } from "../../scores";
import { piano } from "./piano";

// Original harmonic sketches. Each row gives bass, inner voices and colour.
// The final cadence is composed for the film length, never cut from a loop.
const harmony = {
  "walzer-tender": [
    "d2 a3 d4",
    "b2 f#3 d4",
    "g2 b3 e4",
    "a2 e3 b3",
    "f#2 a3 d4",
    "g2 d3 b3",
    "e2 g3 b3",
    "a2 e3 c#4",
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
// A statement, a higher answer, then a more spacious return.
const tender = [
  [
    "~ f#4 ~ [e4 d4]",
    "e4 ~ d4 ~",
    "~ ~ [b3 d4] a4",
    "e4 ~ ~ ~",
    "a4 ~ f#4 e4",
    "~ d4 ~ b3",
    "g4 ~ [f#4 e4] ~",
    "e4 ~ ~ ~",
  ],
  [
    "~ ~ [a4 f#4] ~",
    "d4 ~ ~ [e4 f#4]",
    "b4 ~ a4 ~",
    "f#4 e4 ~ ~",
    "~ a4 ~ [d5 a4]",
    "b4 ~ ~ f#4",
    "g4 ~ e4 ~",
    "~ [d4 c#4] ~ ~",
  ],
  [
    "f#4 ~ ~ ~",
    "~ d4 a3 ~",
    "e4 ~ ~ ~",
    "~ ~ b3 ~",
    "d4 ~ ~ [e4 f#4]",
    "~ a4 ~ ~",
    "~ ~ g4 e4",
    "c#4 ~ ~ ~",
  ],
];
export function compose(mood: Mood, frames: number) {
  if (!Number.isInteger(frames) || frames < 45 || frames > 18000)
    throw Error("Duración fuera de rango.");
  const bars = Math.max(1, Math.round((frames * mood.bpm) / 7200));
  const bpm = (7200 * bars) / frames;
  const happy = mood.id === "walzer-play",
    memory = mood.id === "walzer-memory";
  const bass: string[] = [],
    keys: string[] = [],
    inner: string[] = [];
  const palette = harmony[mood.id];
  for (let i = 0; i < bars; i++) {
    const end = i === bars - 1,
      phrase = i % 8;
    const active = i >= Math.floor(bars * 0.23) && i < bars * 0.75;
    const cadence = i === bars - 2 && bars > 3;
    const chord = end ? 0 : cadence ? 7 : phrase;
    const [root, low, mid, high] = palette[chord].split(" ");
    bass.push(!end && happy && active ? root + " ~ " + root + " ~" : root);
    if (bars === 1) {
      // Spread the closing chord across the only measure. A single strike
      // would decay for up to five seconds after a large initial transient.
      inner.push(`~ ${low} ~ ~`);
      keys.push(`~ ~ ${mid} ~`);
    } else if (end) {
      inner.push(low);
      keys.push(mid);
    } else if (happy) {
      inner.push(phrase % 2 ? `~ ${low} ~ ${mid}` : `~ ${low} ~ ~`);
      keys.push(
        phrase % 2
          ? `${high} ~ [${mid} ${high}] ~`
          : `${mid} ~ ~ ${high} ~ ~ ${mid} ~`,
      );
    } else if (memory) {
      inner.push(phrase % 2 ? "~ ~ " + low + " ~" : low);
      keys.push(phrase % 2 ? mid + " ~ ~ ~" : "~ " + mid + " ~ " + high);
    } else {
      const verse = Math.floor(i / 8) % tender.length;
      inner.push(
        !cadence && phrase % 3 === verse ? `${low} ~ ${mid} ~` : `~ ${low} ~ ~`,
      );
      keys.push(cadence ? "e4 ~ c#4 ~" : tender[verse][phrase]);
    }
  }
  // Walzer resolves all pitches, gates, gains and onsets. Our local instrument
  // plays its compiled events without loading any sound maps.
  const pattern = (s: string[]) =>
    note("<" + s.map((b) => "[" + b + "]").join(" ") + ">");
  const { score } = compileProgram(
    song(
      { bpm, bars, seed: 813, loop: false, tail: 0 },
      {
        foundation: pattern(bass).gain(0.24),
        felt: pattern(keys).gain(0.34),
        warmth: pattern(inner).gain(0.18),
      },
    ),
  );
  if (Object.keys(score.assets ?? {}).length || !score.events.length)
    throw Error("Partitura local incompatible.");
  return { score, bpm };
}

export async function writeScore(
  mood: Mood,
  frames: number,
  path: string,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const { score, bpm } = compose(mood, frames);
  const render = piano(score, mood.id === "walzer-play");
  const samples = frames * 1600;
  const file = await open(path, "wx", 0o600);
  try {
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
      const count = Math.min(4096, samples - pos);
      const pcm = render(pos, count);
      const out = Buffer.allocUnsafe(count * 4);
      for (let i = 0; i < count; i++) {
        const x = Math.min(1, (samples - 1 - pos - i) / fade);
        const gain = 32767 * x * x * (3 - 2 * x);
        for (let c = 0; c < 2; c++) {
          const v = pcm[i * 2 + c];
          if (!Number.isFinite(v)) throw Error("Señal de audio no válida.");
          out.writeInt16LE(Math.round(Math.tanh(v) * gain), 4 * i + c * 2);
        }
      }
      await file.writeFile(out);
      if (pos % 65536 === 0) await setImmediate();
    }
  } finally {
    await file.close();
  }
  return bpm;
}
