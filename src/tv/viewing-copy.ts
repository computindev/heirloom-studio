// This format travels between families. Only the approved playback fields
// belong here. A Studio Publication also contains private provenance.
import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, readdir, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import { Schema as S } from "effect";
import {
  boundedText,
  copy,
  enoughSpace,
  regular,
  textHash,
  unchangedFile,
} from "../server/archive/files";
import {
  chapter,
  digest,
  label,
  quality,
  uuid,
  type Arrival,
  type Publication,
  type ReceivingShelf,
} from "./contract";

const name = S.Literals([
  "film.mp4",
  "0.jpg",
  "1.jpg",
  "2.jpg",
  "captions.vtt",
]);
const positive = S.Int.check(S.isGreaterThan(0));
const schema = S.Struct({
  format: S.Literal("heirloom-viewing-copy"),
  version: S.Literal(1),
  id: uuid,
  title: label,
  revision: positive,
  frames: positive,
  quality,
  cover: S.Literals([0, 1, 2]),
  chapters: S.Union([S.Tuple([]), S.Tuple([chapter, chapter, chapter])]),
  subtitles: S.Boolean,
  captionLanguage: S.optionalKey(S.Literals(["es", "en"])),
  files: S.Array(S.Struct({ name, bytes: positive, sha256: digest })),
});
export type ViewingCopy = typeof schema.Type;
export type ViewingFile = typeof name.Type;
const decode = S.decodeUnknownSync(schema, { onExcessProperty: "error" });
export const index = "pelicula.json";

export function payloadNames(
  copy: Pick<ViewingCopy, "cover" | "chapters" | "subtitles">,
): ViewingFile[] {
  const pictures = ["0.jpg", "1.jpg", "2.jpg"] as const;
  return [
    "film.mp4",
    ...(copy.chapters.length ? pictures : [pictures[copy.cover]]),
    ...(copy.subtitles ? (["captions.vtt"] as const) : []),
  ];
}

function parse(text: string) {
  const data = decode(JSON.parse(text));
  const expected = payloadNames(data);
  if (
    !data.title.trim() ||
    (data.captionLanguage && !data.subtitles) ||
    data.chapters.some(
      (c, i, all) =>
        !c.title.trim() ||
        c.start >= data.frames ||
        (i === 0 ? c.start !== 0 : c.start <= all[i - 1].start),
    ) ||
    data.files.length !== expected.length ||
    !expected.every((n) => data.files.some((f) => f.name === n)) ||
    !Number.isSafeInteger(data.files.reduce((sum, f) => sum + f.bytes, 0))
  )
    throw Error();
  return data;
}

export async function readPackage(dir: string) {
  const checked = unchangedFile(await regular(dir, index));
  const text = await boundedText(dir, index, 16 * 1024);
  const data = parse(text);
  const payload = new Set([index, ...data.files.map((f) => f.name)]);
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (payload.has(entry.name)) continue;
    // Finder, Windows and non-native USB filesystems can add these while
    // moving an otherwise complete package. Never open or copy them.
    const bookkeeping =
      [".DS_Store", "Thumbs.db", "desktop.ini"].includes(entry.name) ||
      (entry.name.startsWith("._") && payload.has(entry.name.slice(2)));
    if (!entry.isFile() || !bookkeeping) throw Error();
  }
  for (const f of data.files) {
    const path = await regular(dir, f.name);
    if ((await lstat(path)).size !== f.bytes) throw Error();
  }
  checked();
  return { dir, data, manifest: textHash(text) };
}

export function arrival({
  data,
  manifest,
}: Awaited<ReturnType<typeof readPackage>>): Arrival {
  return {
    id: data.id,
    manifest,
    title: data.title,
    revision: data.revision,
    frames: data.frames,
    quality: data.quality,
    subtitles: data.subtitles,
    captionLanguage: data.captionLanguage,
    chapters: data.chapters.length,
    bytes: data.files.reduce((sum, f) => sum + f.bytes, 0),
  };
}

export async function receivingShelf(folder: string) {
  const packages = new Map<string, Awaited<ReturnType<typeof readPackage>>>();
  const duplicate = new Set<string>();
  const unavailable: string[] = [];
  let entries;
  try {
    entries = await readdir(folder, { withFileTypes: true });
  } catch {
    const summary: ReceivingShelf = {
      folder,
      editions: [],
      unavailable,
      offline: true,
    };
    return { packages, summary };
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    if (!entry.isDirectory()) {
      if (entry.isSymbolicLink()) unavailable.push(entry.name);
      continue;
    }
    try {
      const item = await readPackage(join(folder, entry.name));
      if (packages.has(item.data.id)) duplicate.add(item.data.id);
      packages.set(item.data.id, item);
    } catch {
      unavailable.push(entry.name);
    }
  }
  for (const id of duplicate) {
    packages.delete(id);
    unavailable.push("Dos carpetas con la misma copia");
  }
  const editions: Arrival[] = [...packages.values()]
    .map(arrival)
    .sort((a, b) => a.title.localeCompare(b.title, "es"));
  const summary: ReceivingShelf = {
    folder,
    editions,
    unavailable: unavailable.sort(),
  };
  return { packages, summary };
}

// The destination runs without a decoder. Check recognizable container headers
// in addition to the sender's inventory. Actual decoding happens on the TV.
export async function checkHeader(path: string, name: ViewingFile) {
  const handle = await open(path, "r");
  try {
    const head = Buffer.alloc(16);
    const { bytesRead } = await handle.read(head);
    const valid =
      name === "film.mp4"
        ? bytesRead >= 8 && head.toString("ascii", 4, 8) === "ftyp"
        : name.endsWith(".jpg")
          ? head[0] === 255 && head[1] === 216 && head[2] === 255
          : /^\uFEFF?WEBVTT(?:[ \t\r\n]|$)/u.test(
              head.subarray(0, bytesRead).toString("utf8"),
            );
    if (!valid) throw Error();
  } finally {
    await handle.close();
  }
}

export async function receive(
  root: string,
  item: Awaited<ReturnType<typeof readPackage>>,
  expires: number,
  signal: AbortSignal,
): Promise<Publication> {
  const { data, dir, manifest } = item;
  const filmId = randomUUID();
  const target = join(root, filmId);
  const bytes = data.files.reduce((sum, f) => sum + f.bytes, 0);
  await enoughSpace(root, bytes);
  await mkdir(target, { mode: 0o700 });
  try {
    for (const f of data.files) {
      signal.throwIfAborted();
      const source = await regular(dir, f.name);
      const checked = unchangedFile(source);
      const dest = join(target, f.name === "captions.vtt" ? "es.vtt" : f.name);
      await copy(source, dest, f.sha256, signal);
      checked();
      if ((await lstat(dest)).size !== f.bytes) throw Error();
      await checkHeader(dest, f.name);
    }
    if ((await readPackage(dir)).manifest !== manifest) throw Error();
    signal.throwIfAborted();
    return viewingGrant(data, filmId, expires);
  } catch (error) {
    await rm(target, { recursive: true, force: true });
    throw error;
  }
}

export function viewingGrant(
  data: ViewingCopy,
  filmId: string,
  expires: number,
): Publication {
  const lookup = (name: ViewingFile) =>
    data.files.find((f) => f.name === name)!.sha256;
  const sha256 = lookup("film.mp4");
  return {
    // House uses a collection UUID to identify grants. This is the randomly
    // assigned copy ID. No Studio identifiers are required by this host.
    project: data.id,
    revision: data.revision,
    sha256,
    ...(data.quality === "light"
      ? { rendition: { kind: "light", sha256 } }
      : {}),
    ...(data.subtitles ? { captionSha256: lookup("captions.vtt") } : {}),
    film: {
      id: filmId,
      title: data.title,
      revision: data.revision,
      frames: data.frames,
      cover: data.cover,
      chapters: data.chapters,
      subtitles: data.subtitles,
      ...(data.captionLanguage
        ? { captionLanguage: data.captionLanguage }
        : {}),
      position: 0,
      expires,
    },
  };
}

export async function localDirectory(path: string, create = true) {
  if (create) await mkdir(path, { recursive: true, mode: 0o700 });
  if (!(await lstat(path)).isDirectory()) throw Error();
  return realpath(path);
}
