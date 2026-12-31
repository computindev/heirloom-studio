import { movieId, matchesMovie } from "./identity";
import { existsSync, readFileSync, linkSync } from "node:fs";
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
  let cached;
  try {
    cached = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (error instanceof SyntaxError) return;
    throw error;
  }
  if (
    !cached ||
    typeof cached.id !== "string" ||
    !matchesMovie(cached.id, key, cached.backend, cached.sha256)
  )
    return;
  const file = artifact(p, cached.id);
  if (!existsSync(file) || (await fingerprint(file, signal)) !== cached.sha256)
    return;
  p.run.reuse = true;
  p.run.backend = cached.backend;
  return cached.id as string;
}
export async function keepMovie(p: Project, path: string, signal: AbortSignal) {
  if (!p.run.renderKey) throw Error("Falta la referencia de la exportación.");
  const digest = await fingerprint(path, signal);
  const id = movieId(p.run.renderKey, p.run.backend, digest);
  const dest = artifact(p, id);
  try {
    // The worker's staging directory and the film archive share a volume.
    // An existing cut remains intact even if a later verification fails.
    linkSync(path, dest);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    if ((await fingerprint(dest, signal)) !== digest)
      throw Error(
        "El archivo guardado no coincide con la película. Revisa la copia de seguridad.",
      );
  }
  return id;
}

export function publishRender(p: Project, id: string, sha256: string) {
  if (p.run.renderKey)
    atomic(artifact(p, p.run.renderKey + ".export.json"), {
      id,
      sha256,
      backend: p.run.backend,
    });
}
