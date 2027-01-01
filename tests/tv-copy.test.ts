import { expect, onTestFinished, test } from "vitest";
import { spawnSync } from "node:child_process";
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
import { day, House, secret } from "../src/tv/house";
import { MissingRelayState, openRelay } from "../src/tv/relay";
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

test("media recovery requires the pinned edition and verified files", async () => {
  const { dir, work, manifest, write } = await fixture();
  const relay = await openRelay(work, dir);
  const media = join(work, "media");
  const title = manifest.title;
  expect(relay.shelf.editions[0].title).toBe(title);
  await rm(media, { recursive: true });
  await expect(openRelay(work)).rejects.toThrow();
  await write({ ...manifest, title: "Another edition" });
  await expect(openRelay(work, dir)).rejects.toThrow();
  await write(manifest);
  const poster = join(dir, "2.jpg");
  const bytes = await readFile(poster);
  await writeFile(poster, Buffer.alloc(bytes.length));
  await expect(openRelay(work, dir)).rejects.toThrow();
  expect(await readdir(work)).not.toContain("media");
  await writeFile(poster, bytes);
  await openRelay(work, dir);
  expect((await openRelay(work)).shelf.editions[0].title).toBe(title);
  await writeFile(join(media, "2.jpg"), Buffer.alloc(bytes.length));
  await expect(openRelay(work)).rejects.toThrow();
});

test("an expired relay permission stays expired after a media restore", async () => {
  const { dir, work, item } = await fixture();
  const before = await openRelay(work, dir);
  const state = join(work, ".relay");
  const now = Date.now();
  const house = new House(state, () => now);
  const a = secret(),
    b = secret();
  try {
    for (const [token, days] of [
      [a, 1],
      [b, 7],
    ] as const) {
      const challenge = house.session(token);
      if (challenge.state !== "pair") throw Error();
      const screen = house.approve(challenge.code, "Sala " + days, false);
      house.publish(
        screen,
        before.grant(item.data.id, item.manifest, now + days * day),
      );
    }
  } finally {
    house.close();
  }
  await rm(join(work, "media"), { recursive: true });
  const after = await openRelay(work, dir);
  const restored = new House(state, () => now + day);
  try {
    expect(restored.session(a)).toMatchObject({ films: [] });
    const grant = restored.authenticate(b)!.grants[0];
    expect(grant.film.expires).toBe(now + 7 * day);
    expect(after.file(grant, "film.mp4")).toBe(join(work, "media", "film.mp4"));
  } finally {
    restored.close();
  }
});

test.each([".relay", ".relay/access.sqlite"])(
  "missing %s blocks relay restarts and media recovery",
  async (path) => {
    const { dir, work } = await fixture();
    await openRelay(work, dir);
    await rm(join(work, path), { recursive: true });
    await expect(openRelay(work)).rejects.toThrow(MissingRelayState);
    await rm(join(work, "media"), { recursive: true });
    await expect(openRelay(work, dir)).rejects.toThrow(MissingRelayState);
    expect(await readdir(work)).not.toContain("media");
  },
);

test("relay pairing rejects guests and equivalent names without consuming the code", async () => {
  const { dir, work } = await fixture();
  const relay = await openRelay(work, dir);
  const house = relay.openHouse();
  try {
    const first = house.session(secret()),
      second = house.session(secret());
    if (first.state !== "pair" || second.state !== "pair") throw Error();
    house.approve(first.code, "  Salón A ", false);
    expect(() => house.approve(second.code, "Sala B", true)).toThrow();
    expect(() =>
      house.approve(second.code, " salo\u0301n  a ", false),
    ).toThrow();
    house.approve(second.code, "Sala B", false);
    expect(
      house
        .dashboard()
        .screens.map((s) => s.name)
        .sort(),
    ).toEqual(["Sala B", "Salón A"]);
  } finally {
    house.close();
  }
});

test("legacy duplicate screens have stable distinguishable names on manager and receiver", async () => {
  const { dir, work } = await fixture();
  const relay = await openRelay(work, dir);
  const tokens = [secret(), secret()];
  const legacy = new House(join(work, ".relay"));
  try {
    for (const token of tokens) {
      const challenge = legacy.session(token);
      if (challenge.state !== "pair") throw Error();
      legacy.approve(challenge.code, "Salón", false);
    }
  } finally {
    legacy.close();
  }
  function labels() {
    const house = relay.openHouse();
    try {
      const names = house.dashboard().screens.map((s) => s.name);
      expect(new Set(names).size).toBe(2);
      for (const token of tokens) {
        const id = house.authenticate(token)!.id;
        const screen = house.dashboard().screens.find((s) => s.id === id)!;
        expect(house.session(token)).toMatchObject({ name: screen.name });
      }
      return names;
    } finally {
      house.close();
    }
  }
  expect(labels()).toEqual(labels());
});

test("a failed launch leaves an explicit empty relay state, but a missing record requires a fresh home", async () => {
  const { dir, work } = await fixture();
  const run = (...args: string[]) =>
    spawnSync(
      process.execPath,
      ["--import", "tsx", "scripts/relay.ts", "--home", work, ...args],
      {
        encoding: "utf8",
        timeout: 15000,
        env: { ...process.env, TV_LAN_IPV4: "", TV_OWNER_PORT: "0" },
      },
    );
  // A port configuration error happens after the verified import.
  expect(run("--edition", dir).status).toBe(1);
  const state = join(work, ".relay");
  const retry = (await openRelay(work)).openHouse();
  try {
    expect(retry.dashboard().screens).toEqual([]);
  } finally {
    retry.close();
  }
  // An earlier installation could leave an empty table and no permission row.
  await rm(state, { recursive: true });
  new House(state).close();
  const missing = run();
  expect(missing.status).toBe(1);
  expect(missing.stderr).toContain("otra carpeta vacía");
  await expect(openRelay(work)).rejects.toThrow(MissingRelayState);
});
