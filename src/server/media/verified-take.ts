import type { Project } from "../../schemas/commands";
import type { Catalog } from "../../schemas/contracts";
import { sha256, unchangedFile } from "../archive/files";
import { artifact, inside } from "../jobs/db";
import { editingDigest, editingFiles, masterId } from "./editing-files";

// Recheck after rendering as well. A proxy or the accompanying WAV may
// have changed since a perfectly valid timeline was opened.
export async function verifiedTake(
  p: Project,
  clip: Catalog["clips"][number],
  expected: string,
  signal: AbortSignal,
) {
  if (!expected || p.editingDigests?.[clip.clipId] !== expected) throw Error();
  const name = (id: string) => inside(artifact(p, ""), artifact(p, id));
  const checks: (() => string)[] = [];
  const sums = new Map<string, string>();
  for (const id of new Set(editingFiles(clip))) {
    const path = name(id);
    checks.push(unchangedFile(path));
    sums.set(id, await sha256(path, signal));
  }
  if (editingDigest(clip, (id) => sums.get(id)!) !== expected) throw Error();
  const check = () => {
    signal.throwIfAborted();
    checks.forEach((recheck) => recheck());
  };
  check();
  return {
    picture: name(masterId(clip)),
    proxy: name(clip.proxyId),
    audio: clip.hasAudio ? name(clip.clipId + ".wav") : undefined,
    check,
  };
}
