import type { Project } from "../../schemas/commands";
import type { Catalog } from "../../schemas/contracts";
import { sha256, unchangedFile } from "../archive/files";
import { artifact, inside } from "../jobs/db";
import {
  changedRecording,
  editingDigest,
  editingFiles,
  masterId,
} from "./editing-files";

// Verify the files a cut depends on before sampling, preparing photo movies
// or serving a cached export. Keep the identity checks until publication so
// a replacement during an encode cannot mint a new verified movie.
export async function deliveryInputs(
  p: Project,
  selected: readonly Catalog["clips"][number][],
  musicId: string,
  signal: AbortSignal,
) {
  const checks = new Map<string, () => string>();
  const confirm = () => {
    try {
      for (const check of checks.values()) check();
    } catch {
      throw Error(changedRecording);
    }
  };
  async function read(name: string) {
    const file = inside(artifact(p, ""), artifact(p, name));
    checks.set(name, unchangedFile(file));
    return sha256(file, signal);
  }
  try {
    if ((await read(musicId)) !== musicId.split(".")[0])
      throw Error(changedRecording);
    for (const clip of selected) {
      const pin = p.editingDigests?.[clip.clipId];
      // Editions made before editing receipts retain their original behaviour.
      if (!pin) continue;
      const sums = new Map<string, string>();
      for (const name of editingFiles(clip)) sums.set(name, await read(name));
      if (editingDigest(clip, (name) => sums.get(name)!) !== pin)
        throw Error(changedRecording);
    }
    confirm();
    return {
      confirm,
      original: (clip: Catalog["clips"][number]) => {
        const check = checks.get(masterId(clip));
        return () => {
          try {
            check?.();
          } catch {
            throw Error(changedRecording);
          }
        };
      },
    };
  } catch {
    signal.throwIfAborted();
    throw Error(changedRecording);
  }
}
