import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { AlbumInventory } from "../../album";
import { hash } from "../editorial/bounds";
import { photo, video } from "./selection";

// This owner-only preview reads metadata for one selected folder. Do not put
// it in sources(), which also runs during worker and headless operations.
export function albumInventory(
  dir: string,
  folderId: string,
  fromGoogle: boolean,
): AlbumInventory {
  let photos = 0,
    videos = 0,
    emptyPhotos = 0,
    emptyVideos = 0;
  const names = readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() && (photo.test(entry.name) || video.test(entry.name)),
    )
    .map((entry) => entry.name)
    .sort();
  const files = names.map((name) => {
    const info = lstatSync(join(dir, name), { bigint: true });
    if (!info.isFile()) throw Error("La carpeta cambió.");
    if (photo.test(name)) {
      photos++;
      if (info.size === 0n) emptyPhotos++;
    } else {
      videos++;
      if (info.size === 0n) emptyVideos++;
    }
    return [
      name,
      info.dev,
      info.ino,
      info.size,
      info.mtimeNs,
      info.ctimeNs,
    ].map(String);
  });
  return {
    photos,
    videos,
    emptyPhotos,
    emptyVideos,
    fromGoogle,
    version: hash([folderId, fromGoogle, files]),
  };
}
