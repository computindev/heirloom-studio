import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, opendir, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { mixedAlbumLimit } from "../../album";
import { inside } from "../jobs/db";
import { unchangedFile } from "../media/verified";
import type { CameraPhoto } from "../../one-day";

const MiB = 1024 * 1024;
const maxHeader = 256 * 1024;
export type CaptureDate = { year: number; month: number; day: number };

// EXIF 2.3: IFD0 -> ExifIFDPointer (LONG) -> DateTimeOriginal (ASCII).
// Ignore thumbnail IFDs, other subdirectories and every other tag's value.
function originalDate(tiff: Buffer) {
  const order = tiff.toString("latin1", 0, 2);
  if (tiff.length < 8 || (order !== "II" && order !== "MM")) return null;
  const u16 = (i: number) =>
    order === "II" ? tiff.readUInt16LE(i) : tiff.readUInt16BE(i);
  const u32 = (i: number) =>
    order === "II" ? tiff.readUInt32LE(i) : tiff.readUInt32BE(i);
  if (u16(2) !== 42) return null;
  function value(ifd: number, tag: number, type: number, count: number) {
    if (ifd < 8 || ifd + 2 > tiff.length) return null;
    const entries = u16(ifd);
    if (ifd + 2 + entries * 12 + 4 > tiff.length) return null;
    let pointer: number | null = null;
    for (let n = 0; n < entries; n++) {
      const i = ifd + 2 + n * 12;
      if (u16(i) !== tag) continue;
      if (pointer !== null || u16(i + 2) !== type || u32(i + 4) !== count)
        return null;
      pointer = u32(i + 8);
    }
    return pointer;
  }
  const exif = value(u32(4), 0x8769, 4, 1);
  if (exif === null) return null;
  const i = value(exif, 0x9003, 2, 20);
  if (i === null || i < 8 || i + 20 > tiff.length || tiff[i + 19] !== 0)
    return null;
  const match =
    /^(\d{4}):(\d{2}):(\d{2}) (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.exec(
      tiff.toString("latin1", i, i + 19),
    );
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  if (
    year < 1000 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    new Date(Date.UTC(year, month - 1, day)).getUTCDate() !== day
  )
    return null;
  return { year, month, day, clock: match[0].slice(11) };
}

function jpegCapture(header: Buffer) {
  if (header[0] !== 0xff || header[1] !== 0xd8) return null;
  let i = 2;
  while (i < header.length && header[i++] === 0xff) {
    while (i < header.length && header[i] === 0xff) i++;
    const marker = header[i++];
    if (marker === 0xda || marker === 0xd9 || i + 2 > header.length) break;
    const size = header.readUInt16BE(i);
    if (size < 2 || i + size > header.length) break;
    if (
      marker === 0xe1 &&
      size >= 8 &&
      header.toString("latin1", i + 2, i + 8) === "Exif\0\0"
    )
      return originalDate(header.subarray(i + 8, i + size));
    i += size;
  }
  return null;
}

export function jpegOriginalDate(header: Buffer): CaptureDate | null {
  const capture = jpegCapture(header);
  return (
    capture && { year: capture.year, month: capture.month, day: capture.day }
  );
}

export class DateReviewChanged extends Error {}

async function jpegNames(dir: string, signal?: AbortSignal) {
  // Directory iteration order is filesystem-specific. Keep a stable order and
  // reject stale positions if names change, without sending paths to the tab.
  const names: string[] = [];
  let visited = 0;
  let limited = false;
  for await (const entry of await opendir(dir)) {
    signal?.throwIfAborted();
    if (++visited > 4096) {
      limited = true;
      break;
    }
    if (entry.isFile() && /\.jpe?g$/i.test(entry.name)) names.push(entry.name);
  }
  names.sort();
  return { names, limited };
}

const openPhoto = (dir: string, name: string) =>
  open(
    inside(dir, join(dir, name)),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );

async function readCapture(
  file: FileHandle,
  size: number,
  remaining: Set<string>,
  chunk: Buffer,
  header: Buffer,
  signal?: AbortSignal,
) {
  const digest = createHash("sha256");
  let read = 0;
  while (read < size) {
    signal?.throwIfAborted();
    const { bytesRead } = await file.read(
      chunk,
      0,
      Math.min(chunk.length, size - read),
      read,
    );
    if (!bytesRead) break;
    digest.update(chunk.subarray(0, bytesRead));
    if (read < maxHeader)
      chunk.copy(header, read, 0, Math.min(bytesRead, maxHeader - read));
    read += bytesRead;
  }
  if (read !== size || (await file.stat()).size !== read) return;
  const sourceHash = digest.digest("hex");
  if (!remaining.delete(sourceHash)) return;
  const date = jpegCapture(header.subarray(0, Math.min(read, maxHeader)));
  return date ? { sourceHash, ...date } : undefined;
}

export async function reviewJpegDates(
  dir: string,
  wanted: Set<string>,
  scope: string,
  after?: string,
  signal?: AbortSignal,
) {
  let { names, limited } = await jpegNames(dir, signal);
  const inventory = createHash("sha256")
    .update(JSON.stringify([scope, dir, names]))
    .digest("hex");
  const start = after ? Number(after.split(".")[0]) : 0;
  if (
    after &&
    (start < 1 || start >= names.length || after !== start + "." + inventory)
  )
    throw new DateReviewChanged();

  const candidates: CameraPhoto[] = [];
  const remaining = new Set(wanted);
  const chunk = Buffer.allocUnsafe(64 * 1024);
  const header = Buffer.allocUnsafe(maxHeader);
  let budget = 512 * MiB;
  let index = start;
  for (
    ;
    index < names.length && index - start < mixedAlbumLimit && remaining.size;
    index++
  ) {
    signal?.throwIfAborted();
    try {
      const file = await openPhoto(dir, names[index]);
      try {
        const stat = await file.stat();
        if (!stat.isFile() || !stat.size) continue;
        if (stat.size > 64 * MiB) {
          limited = true;
          continue;
        }
        // Leave the *next* file for a fresh byte budget, even if it has
        // no usable date or does not turn out to belong to this project.
        if (stat.size > budget) break;
        budget -= stat.size;
        const capture = await readCapture(
          file,
          stat.size,
          remaining,
          chunk,
          header,
          signal,
        );
        if (capture) candidates.push({ ...capture, position: index });
      } finally {
        await file.close();
      }
    } catch {
      signal?.throwIfAborted();
      // An unreadable or replaced original cannot supply a date.
    }
  }
  const next =
    remaining.size && index < names.length
      ? index + "." + inventory
      : undefined;
  return { candidates, limited, next, checked: index };
}

// Positions only locate candidates within the bounded, sorted JPEG inventory.
// Re-read the bytes and capture tags of each approved original. Hold identity
// checks until the project save so a replacement during verification fails.
export async function verifyDayPhotos(
  dir: string,
  requested: readonly { position: number; sourceHash: string }[],
  signal?: AbortSignal,
) {
  const { names } = await jpegNames(dir, signal);
  const chunk = Buffer.allocUnsafe(64 * 1024);
  const header = Buffer.allocUnsafe(maxHeader);
  const photos: CameraPhoto[] = [];
  const checks: (() => string)[] = [];
  for (const { position, sourceHash } of requested) {
    signal?.throwIfAborted();
    const name = names[position];
    if (!name) throw new DateReviewChanged();
    const check = unchangedFile(inside(dir, join(dir, name)));
    const file = await openPhoto(dir, name);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || !stat.size || stat.size > 64 * MiB)
        throw new DateReviewChanged();
      const capture = await readCapture(
        file,
        stat.size,
        new Set([sourceHash]),
        chunk,
        header,
        signal,
      );
      if (!capture) throw new DateReviewChanged();
      check();
      photos.push({ ...capture, position });
      checks.push(check);
    } finally {
      await file.close();
    }
  }
  return { photos, recheck: () => checks.forEach((check) => check()) };
}
