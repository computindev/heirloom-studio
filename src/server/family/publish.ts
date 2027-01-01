import { lstat, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  familyExtension,
  familyPhoto,
  readFamilyManifest,
} from "../../family-contribution";
import { unchangedFile } from "../archive/files";
import { hash } from "../editorial/bounds";
import { fingerprint } from "../media/ingest";
import { probe } from "../media/process";
import { familyMarker, familyInventory, familyBatchLabel } from "./source";

export class FamilyMediaError extends Error {
  constructor(readonly index: number) {
    super("No se pudo comprobar este original.");
  }
}

// Only generated basenames in a private staging directory ever reach the file system.
export async function publishFamily(
  tmp: string,
  inputs: string,
  files: string[],
  text: string,
  signal: AbortSignal,
  beforePublish?: (label: string) => void,
) {
  const { entries } = readFamilyManifest(text);
  if (entries.length !== files.length) throw Error();
  const matched = new Map(entries.map((row) => [row.sourceHash, row]));
  const stored: string[] = [];
  for (const [index, name] of files.entries()) {
    const path = join(tmp, name);
    const sum = await fingerprint(path, signal);
    const claim = matched.get(sum);
    const ext = familyExtension(name);
    if (
      !claim ||
      claim.size !== (await lstat(path)).size ||
      familyExtension(claim.name) !== ext
    )
      throw new FamilyMediaError(index);
    const photo = familyPhoto.test(name);
    // Restrict autodetection to self-contained formats before the normal indexer sees the file.
    const info = await probe(
      path,
      AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      photo,
      photo ? "image2,jpeg_pipe,png_pipe,webp_pipe" : "mov,matroska,webm",
    ).catch(() => {
      signal.throwIfAborted();
      throw new FamilyMediaError(index);
    });
    const codec = info.video?.codec_name;
    if (
      !info.video ||
      !info.video.width ||
      !info.video.height ||
      (photo
        ? codec !==
          (
            { jpg: "mjpeg", png: "png", webp: "webp" } as Record<string, string>
          )[ext]
        : !Number.isFinite(info.seconds) ||
          info.seconds < 1.5 ||
          (info.hasAudioStream && !info.audio))
    ) {
      throw new FamilyMediaError(index);
    }
    const dest = sum + "." + ext;
    await rename(path, join(tmp, dest));
    stored.push(dest);
    matched.delete(sum);
  }
  const records = entries.map(({ sourceHash, credit, context }) => ({
    sourceHash,
    credit,
    context,
  }));
  const receipt = {
    version: 1 as const,
    entries: records,
    files: entries.map((e) => e.sourceHash + "." + familyExtension(e.name)),
  };
  const label = familyBatchLabel(stored, records);
  await writeFile(join(tmp, familyMarker), JSON.stringify(receipt), {
    flag: "wx",
    mode: 0o600,
  });
  signal.throwIfAborted();
  beforePublish?.(label);
  const dest = join(inputs, label);
  const existing = await lstat(dest).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (!existing) {
    try {
      await rename(tmp, dest);
      return label;
    } catch (error) {
      if (
        !["ENOTEMPTY", "EEXIST"].includes(
          (error as NodeJS.ErrnoException).code ?? "",
        )
      )
        throw error;
    }
  }
  // A racing request or a lost response can repeat the same review. Reuse only the complete, unchanged batch.
  if (
    !(await lstat(dest)).isDirectory() ||
    familyBatchLabel(familyInventory(dest).files, records) !== label ||
    hash((await readdir(dest)).sort()) !==
      hash([...stored, familyMarker].sort())
  )
    throw Error();
  for (const name of stored) {
    const path = join(dest, name);
    const unchanged = unchangedFile(path);
    if ((await fingerprint(path, signal)) !== name.split(".")[0]) throw Error();
    unchanged();
  }
  return label;
}
