import { volumeSpace } from "../archive/files";
import type { Project } from "../../schemas/commands";
import {
  mixBytes,
  spaceNotice,
  type WorkspaceShortfall,
} from "../../workspace-space";
import { StorageError } from "../effect/services";

export class WorkspaceSpaceError extends StorageError {
  readonly code = "ENOSPC";
  constructor(readonly shortfall: WorkspaceShortfall) {
    super({ reason: spaceNotice(shortfall)! });
  }
}

export async function checkSpace(
  dir: string,
  neededBytes: number,
  purpose: WorkspaceShortfall["purpose"],
) {
  const volume = await volumeSpace(dir).catch(() => undefined);
  if (volume?.known && volume.available < BigInt(neededBytes))
    throw new WorkspaceSpaceError({
      purpose,
      neededBytes,
      availableBytes: Number(volume.available),
    });
}

export function firstFilmMix(p: Project) {
  // A current edit can produce just a proposal or reuse its verified export.
  // A replacement ingest keeps the previous export even after clearing the edit.
  // A targeted retry can complete one clip while the others remain pending.
  if (
    p.mode !== "automatic" ||
    p.edl ||
    p.run.operation === "qa" ||
    (p.run.retryClipId && Object.keys(p.indexErrors ?? {}).length > 1)
  )
    return 0;
  // An older partial index can be shorter than the target. Its pending
  // analysis must finish before the owner can choose a shorter film.
  if (
    p.catalog &&
    p.catalog.clips.reduce((n, clip) => n + clip.frames, 0) < p.targetFrames
  )
    return 0;
  return mixBytes(p.targetFrames);
}
