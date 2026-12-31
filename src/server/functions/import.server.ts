import { albumLimit, mixedAlbumLimit } from "../../album";
import Busboy from "@fastify/busboy";
import { createWriteStream } from "node:fs";
import { mkdtemp, rename, rm, link, unlink } from "node:fs/promises";
import { extname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { imports } from "../jobs/db";
import { hash } from "../editorial/bounds";
import { local } from "./local.server";

// Stage a complete drop before making it visible to the library. Filenames from
// the client never determine directories or replace an existing original.
export async function receive(request: Request) {
  try {
    local(request);
  } catch {
    return new Response(null, { status: 403 });
  }
  if (
    !request.body ||
    request.headers.get("x-heirloom-import") !== "1" ||
    !request.headers.get("content-type")?.startsWith("multipart/form-data")
  )
    return new Response(null, { status: 400 });
  const tmp = await mkdtemp(join(imports, ".ingest-"));
  const label = "Heirloom " + crypto.randomUUID().slice(0, 12);
  let media = 0,
    music = "",
    photos = false,
    invalid = false,
    linked = false;
  const writes: Promise<void>[] = [];
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, request.signal]);
  try {
    const parser = new Busboy({
      headers: { "content-type": request.headers.get("content-type")! },
      limits: {
        fields: 0,
        files: mixedAlbumLimit + 1,
        fileSize: 8 * 1024 ** 3,
      },
    });
    const reject = () => {
      invalid = true;
    };
    parser.on("filesLimit", reject).on("fieldsLimit", reject);
    parser.on("file", (name, file, filename) => {
      const ext = extname(filename || "").toLowerCase();
      const track = [".wav", ".mp3"].includes(ext);
      const photo = [".jpg", ".jpeg", ".png", ".webp"].includes(ext);
      if (
        name !== "media" ||
        (track
          ? !!music
          : media >= mixedAlbumLimit ||
            (!photo &&
              ![".mov", ".mp4", ".m4v", ".mkv", ".webm"].includes(ext)))
      ) {
        reject();
        file.resume();
        return;
      }
      photos ||= photo;
      if (track) music = label + ext;
      const out = track
        ? "track"
        : String(++media).padStart(3, "0") +
          "-" +
          filename.replace(/[^\p{L}\p{N} _.-]/gu, "_").slice(-60);
      file.on("limit", reject);
      writes.push(
        pipeline(
          file,
          createWriteStream(join(tmp, out), { flags: "wx", mode: 0o600 }),
          { signal },
        ).catch(() => {
          reject();
          controller.abort();
        }),
      );
    });
    await pipeline(
      Readable.fromWeb(
        request.body as import("node:stream/web").ReadableStream,
      ),
      parser,
      { signal },
    );
    await Promise.all(writes);
    if (invalid || (!music && !media) || media > albumLimit(photos))
      throw Error();
    if (music) {
      await link(join(tmp, "track"), join(imports, music));
      linked = true;
      await unlink(join(tmp, "track"));
    }
    if (media) await rename(tmp, join(imports, label));
    return Response.json({
      folderId: media ? hash(label) : null,
      musicId: music ? hash(music) : null,
      photos,
    });
  } catch {
    if (linked) await unlink(join(imports, music)).catch(() => {});
    return new Response(
      "No se pudo copiar la selección. Comprueba formatos, tamaño y espacio disponible.",
      { status: 400 },
    );
  } finally {
    controller.abort();
    await Promise.allSettled(writes);
    await rm(tmp, { recursive: true, force: true });
  }
}
