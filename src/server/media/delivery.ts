import { randomUUID } from "node:crypto";
import { chmod, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { enoughSpace, sha256, unchangedFile } from "../archive/files";
import { audioEditClock } from "../../tv/rendition";
import { ff, probe } from "./process";
import { privateTags, viewingTags } from "./metadata";

export async function viewingMovie(
  file: string,
  dest: string,
  signal: AbortSignal,
  source?: Awaited<ReturnType<typeof probe>>,
) {
  const original = source ?? (await probe(file, signal));
  const { video, audio } = original;
  if (
    video?.codec_name !== "h264" ||
    audio?.codec_name !== "aac" ||
    original.fps !== 30
  )
    throw Error("No se pudo verificar la película.");
  await ff(
    [
      "-xerror",
      "-protocol_whitelist",
      "file,pipe",
      "-i",
      file,
      "-map",
      "0:" + video.index,
      "-map",
      "0:" + audio.index,
      ...privateTags,
      "-c",
      "copy",
      ...audioEditClock(audio),
      "-movflags",
      "+faststart",
      dest,
    ],
    signal,
  );
  const delivered = await probe(dest, signal);
  if (
    !viewingTags(delivered) ||
    delivered.fps !== 30 ||
    delivered.video?.codec_name !== "h264" ||
    delivered.audio?.codec_name !== "aac" ||
    delivered.video.nb_frames !== video.nb_frames ||
    Math.abs(delivered.seconds - original.seconds) > 1 / 30
  )
    throw Error("No se pudo verificar la copia para ver.");
}

type Read = () => string;
const verified = new Map<string, Read>();
const working = new Map<string, Promise<Read>>();

// A comparison may only consume a viewing copy that was already inspected.
// The retained callback rechecks both stamps without creating a derivative.
export function preparedDelivery(file: string, expectedSHA: string) {
  return verified.get(file + "\0" + expectedSHA);
}

async function prepare(file: string, expected: string): Promise<Read> {
  const source = unchangedFile(file);
  const signal = AbortSignal.timeout(15 * 60 * 1000);
  if ((await sha256(file, signal)) !== expected)
    throw Error("Comprueba la exportación.");
  const info = await probe(file, signal);
  source();
  if (viewingTags(info)) return source;
  const dir = dirname(file);
  await enoughSpace(dir, (await stat(file)).size);
  const tmp = join(dir, ".view-" + randomUUID() + ".mp4");
  const dest = join(dir, ".view-v1-" + expected + ".mp4");
  try {
    await viewingMovie(file, tmp, signal, info);
    source();
    await chmod(tmp, 0o400);
    await rename(tmp, dest);
    const copy = unchangedFile(dest);
    return () => {
      source();
      return copy();
    };
  } finally {
    await rm(tmp, { force: true });
  }
}

// A range request can end before the next request starts. Share verification
// across ranges and recheck both inode stamps on every read. On restart,
// regenerate any legacy derivative from the approved bytes. Never trust a
// pre-existing derivative by name, or replace an approved movie in place.
export async function delivery(
  file: string,
  expectedSHA: string,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  if (!/^[a-f0-9]{64}$/.test(expectedSHA)) throw Error();
  const key = file + "\0" + expectedSHA;
  const cached = verified.get(key);
  if (cached) {
    try {
      return cached();
    } catch {
      verified.delete(key);
    }
  }
  let current = working.get(key);
  if (!current) {
    current = prepare(file, expectedSHA)
      .then((read) => {
        if (verified.size >= 128)
          verified.delete(verified.keys().next().value!);
        verified.set(key, read);
        return read;
      })
      .finally(() => working.delete(key));
    working.set(key, current);
  }
  const check = await current;
  signal.throwIfAborted();
  return check();
}
