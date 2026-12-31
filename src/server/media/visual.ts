import { formats } from "../../schemas/formats";
import { existsSync, readFileSync } from "node:fs";
import type { Project } from "../../schemas/commands";
import { artifact, atomic } from "../jobs/db";
import { ff, probe } from "./process";
export async function assess(p: Project, id: string, signal: AbortSignal) {
  const path = artifact(p, id + ".blur.json");
  if (existsSync(path))
    return JSON.parse(readFileSync(path, "utf8")) as {
      status: "pass" | "review";
      reason: string;
    };
  const { video } = await probe(artifact(p, id), signal);
  const { width, height } = formats[p.format ?? "wide"];
  if (video?.width !== width || video.height !== height)
    throw Error("Geometría de fotograma incompatible.");
  const log = await ff(
    ["-i", artifact(p, id), "-vf", "blurdetect", "-f", "null", "-"],
    signal,
  );
  const mean = Number(log.err.match(/blur mean: ([\d.]+)/)?.[1]);
  const status = Number.isFinite(mean) && mean < 12 ? "pass" : "review";
  const result = {
    status,
    reason: Number.isFinite(mean)
      ? "Desenfoque " + mean.toFixed(1)
      : "Sin bordes medibles",
  } as const;
  atomic(path, result);
  return result;
}

// Adapted from artist-reel-engine sampleVisualEvidence. The worker writes
// complete RGB24 frames to its scoped temp directory instead of a pipe.
export const visualMethod = "rgb-sample-delta-v1";
const frameBytes = 32 * 18 * 3;
export function visualChanges(rgb: Buffer) {
  if (rgb.length % frameBytes) throw Error("Muestra RGB incompleta.");
  const changes: { frame: number; score: number }[] = [];
  for (let start = frameBytes; start < rgb.length; start += frameBytes) {
    let delta = 0;
    for (let j = start; j < start + frameBytes; j++)
      delta += Math.abs(rgb[j] - rgb[j - frameBytes]);
    const score = delta / (frameBytes * 255);
    if (score >= 0.22)
      changes.push({
        frame: Math.round(((start / frameBytes) * 30) / 4),
        score,
      });
  }
  return changes;
}

export function representativeFrames(rgb: Buffer, frames: number) {
  const picks = [0.15, 0.5, 0.85].map((x) => Math.floor(frames * x));
  const changes = visualChanges(rgb).sort(
    (a, b) => b.score - a.score || a.frame - b.frame,
  );
  for (const { frame } of changes) {
    // Sample just inside the new shot. Keep a spread across the entire clip.
    const candidate = frame + 3;
    if (candidate < frames && picks.every((n) => Math.abs(n - candidate) >= 5))
      picks.push(candidate);
    if (picks.length === 5) break;
  }
  return picks.sort((a, b) => a - b);
}

// Reels RGB windows, summarized locally. Motion is not a proxy for emotion.
export function shotFeatures(rgb: Buffer, frames: number) {
  const size = Math.floor(rgb.length / frameBytes);
  let peak = 0,
    focusFrame = Math.floor(frames / 2),
    total = 0;
  const signature: number[] = [];
  for (let i = 0; i < size; i++) {
    const start = i * frameBytes;
    if ([0.15, 0.5, 0.85].some((x) => Math.floor(size * x) === i)) {
      for (let j = 0; j < frameBytes; j += 48) {
        let sum = 0;
        for (let k = 0; k < 48; k++) sum += rgb[start + j + k];
        signature.push(Math.round(sum / 48 / 16));
      }
    }
    if (i === 0) continue;
    let delta = 0;
    for (let j = 0; j < frameBytes; j++)
      delta += Math.abs(rgb[start + j] - rgb[start + j - frameBytes]);
    const score = delta / (255 * frameBytes);
    total += score;
    if (score < 0.22 && score > peak) {
      peak = score;
      focusFrame = Math.min(frames - 1, Math.round(i * 7.5));
    }
  }
  return {
    focusFrame,
    motion: Math.min(1, (8 * total) / Math.max(1, size - 1)),
    signature: Buffer.from(signature).toString("hex"),
  };
}
