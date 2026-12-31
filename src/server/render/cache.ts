import { existsSync, readFileSync } from "node:fs";
import type { Project } from "../../schemas/commands";
import type { RenderPlan } from "../../schemas/contracts";
import { artifact, atomic } from "../jobs/db";
import { fingerprint } from "../media/ingest";
import { ff } from "../media/process";
import { hash } from "../editorial/bounds";

export function sampleHit(p: Project, cached: boolean) {
  p.run.stillCount = (p.run.stillCount ?? 0) + 1;
  if (cached) p.run.stillHits = (p.run.stillHits ?? 0) + 1;
  return cached;
}

// Check the published artifact before starting an expensive picture render.
// The stored backend describes the bytes on disk, not a newly probed GPU.
export async function findRender(
  p: Project,
  plan: RenderPlan,
  signal: AbortSignal,
) {
  const version = (await ff(["-version"], signal)).out.match(
    /^ffmpeg version (\S+)/,
  )?.[1];
  if (!version) throw Error("Versión de FFmpeg desconocida.");
  if (p.run.effective === "ffmpeg") p.run.engineVersion = version;
  const key = hash([
    "export-9",
    ...(p.finish ? ["finish-4", p.finish] : []),
    ...(p.finish?.softenAmbience ? ["ambience-1", plan.edl.catalogHash] : []),
    plan.edl.acts,
    plan.musicId,
    plan.mixId,
    plan.width,
    plan.height,
    p.run.effective,
    p.run.engineVersion,
    version,
    plan.sources.map((x) => [x, p.evidence?.[x.clipId]?.encoder]),
  ]);
  p.run.renderKey = key;
  p.run.reuse = false;
  const path = artifact(p, key + ".export.json");
  if (!existsSync(path)) return;
  const cached = JSON.parse(readFileSync(path, "utf8"));
  if (
    !/^[a-f0-9]{64}\.mp4$/.test(cached.id) ||
    cached.id !== hash([key, cached.backend]) + ".mp4"
  )
    return;
  const file = artifact(p, cached.id);
  if (!existsSync(file) || (await fingerprint(file, signal)) !== cached.sha256)
    return;
  p.run.reuse = true;
  p.run.backend = cached.backend;
  return cached.id as string;
}
export function publishRender(p: Project, id: string, sha256: string) {
  if (p.run.renderKey)
    atomic(artifact(p, p.run.renderKey + ".export.json"), {
      id,
      sha256,
      backend: p.run.backend,
    });
}
