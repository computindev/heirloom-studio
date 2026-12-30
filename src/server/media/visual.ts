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
  if (video?.width !== 1920 || video.height !== 1080)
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
