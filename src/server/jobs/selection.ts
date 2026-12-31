import { readdirSync } from "node:fs";
import { albumLimit } from "../../album";

const photo = /\.(jpe?g|png|webp)$/i;
const video = /\.(mp4|m4v|mov|webm|mkv)$/i;

// Both the command and the worker check the current directory. A disconnected
// import or a compact restore must never wipe the saved cut just by queueing.
export function selectionFiles(dir: string, photos = false) {
  const files = readdirSync(dir, { withFileTypes: true })
    .filter(
      (x) =>
        x.isFile() && (video.test(x.name) || (photos && photo.test(x.name))),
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
