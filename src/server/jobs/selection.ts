import {
  familyInventory,
  recoveredFamilyFiles,
  isFamilyDirectory,
} from "../family/source";
import { archivalSilence } from "../../archival-silence";
import { basename, join } from "node:path";
import { existsSync, readdirSync } from "node:fs";
import type { Project } from "../../schemas/commands";
import { albumLimit, localAlbumLimit } from "../../album";

export const pickerMarker = ".heirloom-google-photos";
export function fromGoogle(dir: string) {
  // Older batches have the generated name only. The marker survives renames.
  return (
    /^Google Fotos [\da-f]{8}-[\da-f]{3}$/.test(basename(dir)) ||
    existsSync(join(dir, pickerMarker))
  );
}

export const photo = /\.(jpe?g|png|webp)$/i;
export const video = /\.(mp4|m4v|mov|webm|mkv)$/i;

// Both the command and the worker check the current directory. A disconnected
// import or a compact restore must never wipe the saved cut just by queueing.
export function selectionFiles(
  dir: string,
  photos = false,
  p?: Pick<
    Project,
    "archive" | "catalog" | "familyLocal" | "familyFiles" | "fromGooglePhotos"
  > & { musicId?: string },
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
  const entries = readdirSync(dir, { withFileTypes: true });
  if (
    p?.musicId === archivalSilence &&
    entries.some(
      (entry) =>
        entry.isFile() &&
        /\.(?:wav|wave|mp3|mp2|m4a|m4b|aac|flac|oga|ogg|opus|aiff?|aifc|caf|amr|au|weba|wma)$/i.test(
          entry.name,
        ),
    )
  )
    throw Error(
      "La carpeta contiene una grabación de audio. Elige una carpeta con fotos y vídeos sin pista de audio.",
    );
  const files = entries
    .filter(
      (x) =>
        !past.has(x.name.split(".")[0]) &&
        x.isFile() &&
        (video.test(x.name) || (photos && photo.test(x.name))),
    )
    .map((x) => x.name)
    .sort();
  const mixed = files.some((file) => photo.test(file));
  const maxItems =
    p?.fromGooglePhotos || fromGoogle(dir)
      ? albumLimit(mixed)
      : localAlbumLimit(mixed);
  if (!files.length || files.length > maxItems)
    throw Error(
      mixed
        ? `Elige entre 1 y ${maxItems} archivos.`
        : `Elige una carpeta con 1 a ${maxItems} vídeos.`,
    );
  return files;
}
