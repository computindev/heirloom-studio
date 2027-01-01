import {
  familyInventory,
  recoveredFamilyFiles,
  isFamilyDirectory,
} from "../family/source";
import { readdirSync } from "node:fs";
import type { Project } from "../../schemas/commands";
import { albumLimit } from "../../album";

const photo = /\.(jpe?g|png|webp)$/i;
const video = /\.(mp4|m4v|mov|webm|mkv)$/i;

// Both the command and the worker check the current directory. A disconnected
// import or a compact restore must never wipe the saved cut just by queueing.
export function selectionFiles(
  dir: string,
  photos = false,
  p?: Pick<Project, "archive" | "catalog" | "familyLocal" | "familyFiles">,
) {
  if (p?.familyLocal || isFamilyDirectory(dir))
    return [
      ...(p?.familyFiles ??
        familyInventory(dir, p && recoveredFamilyFiles(dir, p)).files),
    ];
  // A recovered folder also contains originals unique to earlier edits.
  // Neither the intake limit nor the next edit should include those files.
  const past = new Set(p?.catalog ? p?.archive?.originalHashes : undefined);
  for (const clip of p?.catalog?.clips ?? []) past.delete(clip.sourceHash);
  const files = readdirSync(dir, { withFileTypes: true })
    .filter(
      (x) =>
        !past.has(x.name.split(".")[0]) &&
        x.isFile() &&
        (video.test(x.name) || (photos && photo.test(x.name))),
    )
    .map((x) => x.name)
    .sort();
  const mixed = files.some((file) => photo.test(file));
  const maxItems = albumLimit(mixed);
  if (!files.length || files.length > maxItems)
    throw Error(
      mixed
        ? `Elige entre 1 y ${maxItems} archivos.`
        : `Elige una carpeta con 1 a ${maxItems} vídeos.`,
    );
  return files;
}
