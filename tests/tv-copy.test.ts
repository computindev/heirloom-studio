import { expect, onTestFinished, test } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  index,
  receive,
  receivingShelf,
  type ViewingCopy,
} from "../src/tv/viewing-copy";

async function fixture() {
  const temp = await realpath(await mkdtemp(join(tmpdir(), "tv-delivery-")));
  onTestFinished(() => rm(temp, { recursive: true, force: true }));
  const shelf = join(temp, "Llegadas"),
    work = join(temp, "Pantallas");
  const dir = join(shelf, "Recuerdos");
  await mkdir(dir, { recursive: true });
  await mkdir(work);
  const files = [];
  // Container prefixes for file handling tests. The browser journey uses
  // Studio-verified, fully playable H.264 and AAC movies.
  for (const [name, bytes] of [
    [
      "film.mp4",
      Buffer.from([0, 0, 0, 20, 102, 116, 121, 112, 105, 115, 111, 109]),
    ],
    ["2.jpg", Buffer.from([255, 216, 255, 225, 255, 217])],
  ] as const) {
    await writeFile(join(dir, name), bytes);
    files.push({
      name,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
  }
  const manifest: ViewingCopy = {
    format: "heirloom-viewing-copy",
    version: 1,
    id: randomUUID(),
    title: "La orilla",
    revision: 5,
    frames: 300,
    cover: 2,
    chapters: [],
    subtitles: false,
    quality: "original",
    files,
  };
  const write = (data: unknown) =>
    writeFile(join(dir, index), JSON.stringify(data));
  await write(manifest);
  const item = (await receivingShelf(shelf)).packages.get(manifest.id)!;
  return { temp, shelf, dir, work, manifest, write, item };
}

test("only complete viewing packages appear and duplicate IDs require a single choice", async () => {
  const f = await fixture();
  const scan = async () => (await receivingShelf(f.shelf)).summary;
  expect((await scan()).editions).toMatchObject([
    { id: f.manifest.id, title: "La orilla" },
  ]);
  for (const change of [
    { version: 2 },
    { project: "private" },
    { captionLanguage: "es" },
    { subtitles: true },
    { title: " " },
    { frames: 0 },
    { cover: 1 },
    { files: [f.manifest.files[0], f.manifest.files[0]] },
    {
      files: f.manifest.files.map((file) => ({
        ...file,
        bytes: file.bytes + 1,
      })),
    },
  ]) {
    await f.write({ ...f.manifest, ...change });
    expect((await scan()).editions).toEqual([]);
  }
  await f.write(f.manifest);
  await writeFile(join(f.dir, "EN-PROCESO.txt"), "in progress");
  expect((await scan()).editions).toEqual([]);
  await rm(join(f.dir, "EN-PROCESO.txt"));
  const sibling = join(f.shelf, "Una segunda carpeta");
  await cp(f.dir, sibling, { recursive: true });
  expect((await scan()).editions).toEqual([]);
  await rm(f.dir, { recursive: true });
  expect((await scan()).editions[0].manifest).toBe(f.item.manifest);
  await rename(sibling, f.dir);
  await rename(join(f.dir, "2.jpg"), join(f.temp, "otro.jpg"));
  await symlink(join(f.temp, "otro.jpg"), join(f.dir, "2.jpg"));
  expect((await scan()).editions).toEqual([]);
});

test("changes after selection, a failed hash and cancellation leave the screen store empty", async () => {
  const f = await fixture();
  const grant = (signal = new AbortController().signal) =>
    receive(f.work, f.item, Date.now() + 86400000, signal);
  await f.write({ ...f.manifest, title: "Otra película" });
  await expect(grant()).rejects.toThrow();
  expect(await readdir(f.work)).toEqual([]);
  await f.write(f.manifest);
  await expect(grant(AbortSignal.abort())).rejects.toThrow();
  expect(await readdir(f.work)).toEqual([]);
  const poster = join(f.dir, "2.jpg");
  const bytes = await readFile(poster);
  bytes[4] = 0;
  await writeFile(poster, bytes);
  await expect(grant()).rejects.toThrow();
  expect(await readdir(f.work)).toEqual([]);
});

test("desktop bookkeeping stays on the drive and any other attachment or link is rejected", async () => {
  const f = await fixture();
  for (const name of [
    ".DS_Store",
    "Thumbs.db",
    "desktop.ini",
    "._film.mp4",
    "._pelicula.json",
  ])
    await writeFile(join(f.dir, name), "filesystem metadata");
  const scan = async () => receivingShelf(f.shelf);
  const entry = (await scan()).packages.get(f.manifest.id)!;
  const grant = await receive(
    f.work,
    entry,
    Date.now() + 1000,
    new AbortController().signal,
  );
  expect((await readdir(join(f.work, grant.film.id))).sort()).toEqual([
    "2.jpg",
    "film.mp4",
  ]);
  await writeFile(join(f.dir, "another.jpg"), "extra material");
  expect((await scan()).packages.size).toBe(0);
  await rm(join(f.dir, "another.jpg"));
  await rm(join(f.dir, ".DS_Store"));
  await symlink(join(f.dir, "film.mp4"), join(f.dir, ".DS_Store"));
  expect((await scan()).packages.size).toBe(0);
});
