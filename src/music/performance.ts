import { song, note, compileProgram } from "walzerjs";
import type { Mood } from "../scores";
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

// Preview and export share sample boundaries, room response and final fade.
// Stream small blocks to disk on the server. The browser worker keeps one
// transferable WAV buffer for the life of the current preview.
export function performanceOf(
  mood: Mood,
  frames: number,
  from = 0,
  to = frames,
) {
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    from >= to ||
    to > frames
  )
    throw Error("Fragmento de música fuera de rango.");
  const { score, bpm } = compose(mood, frames);
  const render = piano(score, mood.id === "walzer-play");
  const samples = frames * 1600;
  const bytes = (to - from) * 6400;
  const header = new Uint8Array(44);
  const view = new DataView(header.buffer);
  const text = new TextEncoder();
  header.set(text.encode("RIFF"));
  view.setUint32(4, 36 + bytes, true);
  header.set(text.encode("WAVEfmt "), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, 48000, true);
  view.setUint32(28, 192000, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  header.set(text.encode("data"), 36);
  view.setUint32(40, bytes, true);
  const fade = Math.min(48000 * 1.35, samples * 0.22);
  function* blocks() {
    // The room response carries across blocks. Advance it from the start of
    // the film, then emit only the samples in the listening interval.
    for (let pos = 0; pos < to * 1600; pos += 4096) {
      const count = Math.min(4096, to * 1600 - pos);
      const pcm = render(pos, count);
      const first = Math.max(0, from * 1600 - pos);
      if (first >= count) continue;
      const out = new Uint8Array((count - first) * 4);
      const values = new DataView(out.buffer);
      for (let i = first; i < count; i++) {
        const x = Math.min(1, (samples - 1 - pos - i) / fade);
        const gain = 32767 * x * x * (3 - 2 * x);
        for (let c = 0; c < 2; c++) {
          const v = pcm[i * 2 + c];
          if (!Number.isFinite(v)) throw Error("Señal de audio no válida.");
          values.setInt16(
            4 * (i - first) + c * 2,
            Math.round(Math.tanh(v) * gain),
            true,
          );
        }
      }
      yield out;
    }
  }
  return { bpm, header, blocks, bytes: header.byteLength + bytes };
}
