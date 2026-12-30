import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BeatGrid } from "../../schemas/contracts";
import { ff } from "./process";
type Grid = typeof BeatGrid.Type;
// Reels PCM energy-rise: 10 ms bins across both channels, preserving opposite-phase signals.
export function detect(
  pcm: Buffer,
  musicHash: string,
  tempo?: { bpm: number; first: number },
): Grid {
  const starts: number[] = [];
  let last = -100;
  const bins = Math.floor(pcm.length / 320);
  for (let i = 0; i < bins; i++) {
    let power = 0;
    for (let j = 0; j < 160; j++)
      power += (pcm.readInt16LE(i * 320 + j * 2) / 32768) ** 2;
    const db = 10 * Math.log10(Math.max(1e-10, power / 160));
    if (db > -48 && db - last >= 6 && i - (starts.at(-1) ?? -100) >= 12)
      starts.push(i);
    last = db;
  }
  const onsets = starts.map((i) => Math.round(i * 0.3));
  const grid = (period: number, phase: number) => {
    const beats: number[] = [];
    for (let i = 0; phase + period * i < bins; i++)
      beats.push(Math.round((phase + period * i) * 0.3));
    return beats;
  };
  if (tempo)
    return {
      musicHash,
      method: "manual",
      onsets,
      confidence: null,
      beats: grid(6000 / tempo.bpm, tempo.first * 100),
    };
  // Score pulse periods from 60 to 180 BPM by phase consistency. Penalize missing pulses.
  let best = 0,
    lag = 0,
    offset = 0;
  if (starts.length >= 4)
    for (let d = 33.5; d <= 100; d += 0.25) {
      const histogram = new Uint32Array(Math.ceil(d));
      for (const i of starts) histogram[Math.floor(i % d)]++;
      for (let k = 0; k < histogram.length; k++) {
        let n = 0;
        for (let j = -2; j <= 2; j++)
          n += histogram[(k + j + histogram.length) % histogram.length];
        const score = Math.min(
          1,
          (2 * n) / (starts.length + Math.ceil(bins / d)),
        );
        if (score > best) {
          best = score;
          lag = d;
          offset = k;
        }
      }
    }
  if (best < 0.6)
    return { musicHash, method: "none", confidence: best, onsets, beats: [] };
  const candidates = starts.filter(
    (i) => Math.abs(i - offset - Math.round((i - offset) / lag) * lag) <= 3,
  );
  const first = candidates[0] ?? offset;
  const lastPulse = candidates.at(-1) ?? first;
  const count = Math.round((lastPulse - first) / lag);
  if (count > 0) lag = (lastPulse - first) / count;
  return {
    musicHash,
    method: "estimated",
    confidence: best,
    onsets,
    beats: grid(lag, first % lag),
  };
}
export async function analyze(
  path: string,
  id: string,
  tmp: string,
  frames: number,
  signal: AbortSignal,
  tempo?: { bpm: number; first: number },
) {
  const pcm = join(tmp, "music.raw");
  await ff(
    [
      "-i",
      path,
      "-t",
      String(frames / 30),
      "-ar",
      "8000",
      "-ac",
      "2",
      "-f",
      "s16le",
      pcm,
    ],
    signal,
  );
  return detect(readFileSync(pcm), id, tempo);
}
