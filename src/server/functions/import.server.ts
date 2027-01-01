import { localAlbumLimit, localMixedAlbumLimit } from "../../album";
import {
  familyFileBytes,
  familyLimit,
  familyManifestBytes,
} from "../../family-contribution";
import { FamilyMediaError, publishFamily } from "../family/publish";
import Busboy from "@fastify/busboy";
import { createWriteStream } from "node:fs";
import { mkdtemp, rename, rm, link, unlink } from "node:fs/promises";
import { extname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { albumInventory } from "../jobs/album-preview";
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
  if (request.headers.get("x-heirloom-voice-note") === "1") {
    const { receiveVoiceNote } = await import("../family/voice-note");
    return receiveVoiceNote(request);
  }
  const tmp = await mkdtemp(join(imports, ".ingest-"));
  const family = request.headers.get("x-heirloom-family") === "1";
  const familyFiles: string[] = [];
  let manifest = "";
  let label = "Heirloom " + crypto.randomUUID().slice(0, 12);
  let media = 0,
    music = "",
    photos = false,
    linked = false;
  // Multipart can emit hundreds of tiny files in a single chunk. Open the
  // next destination only after the preceding stream has closed.
  let writing = Promise.resolve();
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, request.signal]);
  try {
    const parser = new Busboy({
      headers: { "content-type": request.headers.get("content-type")! },
      limits: {
        fields: family ? 1 : 0,
        fieldSize: familyManifestBytes,
        files: family ? familyLimit : localMixedAlbumLimit + 1,
        fileSize: family ? familyFileBytes + 1 : 8 * 1024 ** 3 - 1,
      },
    });
    const reject = () => controller.abort();
    parser.on("filesLimit", reject).on("fieldsLimit", reject);
    parser.on("field", (name, value, keyTruncated, truncated) => {
      if (
        !family ||
        name !== "manifest" ||
        keyTruncated ||
        truncated ||
        manifest
      )
        reject();
      else manifest = value;
    });
    parser.on("file", (name, file, filename) => {
      file.on("error", reject);
      const ext = extname(filename || "").toLowerCase();
      const track = [".wav", ".mp3"].includes(ext);
      const photo = [".jpg", ".jpeg", ".png", ".webp"].includes(ext);
      if (
        signal.aborted ||
        !filename ||
        name !== "media" ||
        (family && track) ||
        (track
          ? !!music
          : media >= localMixedAlbumLimit ||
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
        : String(++media).padStart(family ? 3 : 4, "0") +
          "-" +
          (family
            ? "original" + ext
            : filename.replace(/[^\p{L}\p{N} _.-]/gu, "_").slice(-60));
      if (family) familyFiles.push(out);
      file.on("limit", reject);
      writing = writing
        .then(async () => {
          if (signal.aborted) return;
          await pipeline(
            file,
            createWriteStream(join(tmp, out), { flags: "wx", mode: 0o600 }),
            { signal },
          );
          if (!family && !file.bytesRead) reject();
        })
        .catch(reject);
    });
    await pipeline(
      Readable.fromWeb(
        request.body as import("node:stream/web").ReadableStream,
      ),
      parser,
      { signal },
    );
    await writing;
    signal.throwIfAborted();
    if ((!music && !media) || media > localAlbumLimit(photos)) throw Error();
    if (music) {
      await link(join(tmp, "track"), join(imports, music));
      linked = true;
      await unlink(join(tmp, "track"));
    }
    signal.throwIfAborted();
    let albumVersion: string | undefined;
    if (family)
      label = await publishFamily(tmp, imports, familyFiles, manifest, signal);
    else if (media) {
      albumVersion = albumInventory(tmp, hash(label), false).version;
      await rename(tmp, join(imports, label));
    }
    return Response.json({
      albumVersion,
      folderId: media ? hash(label) : null,
      musicId: music ? hash(music) : null,
      photos,
    });
  } catch (error) {
    if (error instanceof FamilyMediaError)
      return Response.json({ invalidIndex: error.index }, { status: 400 });
    if (linked) await unlink(join(imports, music)).catch(() => {});
    return new Response(
      "No se pudo copiar la selección. Comprueba formatos, tamaño y espacio disponible.",
      { status: 400 },
    );
  } finally {
    controller.abort();
    await writing;
    await rm(tmp, { recursive: true, force: true });
  }
}
