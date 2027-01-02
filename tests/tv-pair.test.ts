import { expect, onTestFinished, test } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, get, type ServerResponse } from "node:http";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Schema } from "effect";
import {
  pairDigest,
  removePair,
  storePair,
} from "../src/server/media/private-pairs";
import { day, House, secret } from "../src/tv/house";
import { ownerAction, remoteAction } from "../src/tv/contract";
import { Streams } from "../src/tv/stream";
import { StudioPairs } from "../src/tv/studio-pairs";

function fixture(size = 200) {
  const root = mkdtempSync(join(tmpdir(), "tv-pair-"));
  const tv = join(root, ".television");
  for (const file of ["jobs.sqlite", "private-years.sqlite"])
    new DatabaseSync(join(root, file)).close();
  const bytes = Buffer.alloc(size, 43);
  const save = () => storePair(root, bytes, pairDigest(bytes), 120, () => {});
  const id = save();
  const db = new DatabaseSync(join(root, "private-pairs.sqlite"));
  let time = Date.now();
  const open = (studio = true) =>
    new House(
      tv,
      () => time,
      undefined,
      studio ? new StudioPairs(root) : undefined,
    );
  let house = open();
  onTestFinished(() => {
    house.close();
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  function pair(name: string, guest = false) {
    const token = secret(),
      c = house.session(token);
    if (c.state !== "pair") throw Error();
    return { token, id: house.approve(c.code, name, guest) };
  }
  const screen = pair("Sala"),
    other = pair("Cuarto");
  const choice = () => house.dashboard().pairs![0]?.choice;
  function show() {
    house.showPair(screen.id, choice());
    return house.screen(screen.id).grants[0].film.id;
  }
  async function listen() {
    const streams = new Streams(house, async () => {
      throw Error("export fallback");
    });
    let response: ServerResponse | undefined;
    const server = createServer((req, res) => {
      response = res;
      void streams
        .send(req, res, req.headers.authorization ?? screen.token)
        .catch(() => res.writeHead(404).end());
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    onTestFinished(() => {
      server.close();
      server.closeAllConnections();
    });
    const address = server.address();
    if (!address || typeof address === "string") throw Error();
    return {
      streams,
      response: () => response,
      url: "http://127.0.0.1:" + address.port + "/watch/",
    };
  }
  return {
    id,
    db,
    bytes,
    save,
    tv,
    pair,
    screen,
    other,
    choice,
    show,
    listen,
    get house() {
      return house;
    },
    remove: () => removePair(root, id),
    restart(studio = true) {
      house.close();
      house = open(studio);
    },
    advance(ms: number) {
      time += ms;
    },
  };
}

test("only one unambiguous regular screen can receive the chosen pair, once per approval", () => {
  const s = fixture(),
    { screen, other } = s;
  const choice = s.choice();
  const input = { action: "show-pair", screen: screen.id, choice };
  const decode = Schema.decodeUnknownSync(ownerAction, {
    onExcessProperty: "error",
  });
  expect(decode(input)).toEqual(input);
  expect(() => decode({ ...input, days: 30 })).toThrow();
  expect(() => Schema.decodeUnknownSync(remoteAction)(input)).toThrow();
  expect(() => s.house.showPair(s.pair("Visita", true).id, choice)).toThrow();
  const duplicate = s.pair("ＳＡＬＡ ");
  expect(() => s.house.showPair(screen.id, choice)).toThrow();
  s.house.revoke(duplicate.id);
  expect(s.house.session(screen.token)).toMatchObject({ films: [] });
  const film = s.show();
  expect(film).not.toBe(s.id);
  expect(existsSync(join(s.tv, film))).toBe(false);
  expect(s.house.session(other.token)).toMatchObject({ films: [] });
  expect(s.house.session(screen.token)).toStrictEqual({
    state: "ready",
    name: "Sala",
    guest: false,
    films: [
      {
        id: film,
        title: "Dos grabaciones",
        cover: 0,
        revision: 1,
        subtitles: false,
        chapters: [],
        frames: 120,
        position: 0,
        expires: expect.any(Number),
      },
    ],
  });
  expect(() =>
    s.house.voiceReplay(screen.id, film, { start: 0, end: 15 }, 0),
  ).toThrow();
  expect(() => s.house.showPair(other.id, choice)).toThrow();
  expect(s.choice()).toBeUndefined();
  s.house.progress(screen.id, film, 48, 1);
  s.restart();
  expect(s.house.session(screen.token)).toMatchObject({
    films: [{ id: film, position: 48 }],
  });
  s.house.withdraw(screen.id, film);
  expect(() => s.house.showPair(other.id, choice)).toThrow();
  const next = s.show();
  expect(next).not.toBe(film);
  s.house.withdraw(screen.id, next);
  const stale = s.choice();
  const fresh = s.show();
  s.house.withdraw(screen.id, fresh);
  expect(() => s.house.showPair(screen.id, stale)).toThrow();
  s.show();
  s.advance(day - 1);
  expect(s.house.session(screen.token)).toMatchObject({
    films: [{ position: 0 }],
  });
  s.advance(1);
  expect(s.house.session(screen.token)).toMatchObject({ films: [] });
  s.show();
  s.restart(false);
  expect(s.house.session(screen.token)).toMatchObject({ films: [] });
  expect(s.house.dashboard().pairs).toBeUndefined();
  expect(() => s.house.showPair(other.id, choice)).toThrow();
});

test("the approved bytes alone answer full, HEAD and range requests, with no file fallback", async () => {
  const s = fixture();
  const film = s.show();
  const { url } = await s.listen();
  const base = url + film + "/",
    mp4 = base + "film.mp4";
  mkdirSync(join(s.tv, film));
  writeFileSync(join(s.tv, film, "film.mp4"), "wrong");
  writeFileSync(join(s.tv, film, "0.jpg"), "private");
  expect(
    (await fetch(mp4, { headers: { Authorization: s.other.token } })).status,
  ).toBe(404);
  expect((await fetch(base + "captions.vtt")).status).toBe(404);
  expect((await fetch(base + "1.jpg")).status).toBe(404);
  expect((await fetch(base + "0.jpg")).status).toBe(200);
  expect(Buffer.from(await (await fetch(mp4)).arrayBuffer())).toEqual(s.bytes);
  const head = await fetch(mp4, { method: "HEAD" });
  expect(head.status).toBe(200);
  expect(head.headers.get("Content-Length")).toBe("200");
  const part = await fetch(mp4, { headers: { Range: "bytes=7-22" } });
  expect(part.status).toBe(206);
  expect(part.headers.get("Content-Range")).toBe("bytes 7-22/200");
  expect(Buffer.from(await part.arrayBuffer())).toEqual(
    s.bytes.subarray(7, 23),
  );
  expect((await fetch(mp4, { headers: { Range: "bytes=222-" } })).status).toBe(
    416,
  );
  s.db.exec("UPDATE pairs SET film=zeroblob(200)");
  for (const init of [
    {},
    { method: "HEAD" },
    { headers: { Range: "bytes=7-22" } },
  ])
    expect((await fetch(mp4, init)).status).toBe(404);
  expect(s.house.session(s.screen.token)).toMatchObject({ films: [] });
  expect(() => s.show()).toThrow();
});

test.each([
  "changed bytes and digest",
  "changed frames",
  "removal",
  "locked shelf",
])("%s leaves an unrelated grant playable", (reason) => {
  const s = fixture();
  const choice = s.choice();
  const film = s.show();
  s.house.progress(s.screen.id, film, 42, 1);
  const original = s.house.screen(s.screen.id).grants[0];
  const other = randomUUID();
  s.house.publish(s.screen.id, {
    project: randomUUID(),
    revision: 1,
    sha256: secret(),
    film: { ...original.film, id: other },
  });
  if (reason === "removal") {
    s.remove();
    expect(s.save()).not.toBe(s.id);
  } else if (reason === "changed frames")
    s.db.exec("UPDATE pairs SET frames=121");
  else if (reason === "locked shelf") s.db.exec("BEGIN EXCLUSIVE");
  else
    s.db
      .prepare("UPDATE pairs SET film=zeroblob(200),sha256=?")
      .run(pairDigest(Buffer.alloc(200)));
  expect(s.house.session(s.screen.token)).toMatchObject({
    films: [{ id: other }],
  });
  expect(() => s.house.progress(s.screen.id, film, 15, 1)).toThrow();
  s.house.cleanup();
  if (reason === "locked shelf") {
    s.house.progress(s.screen.id, other, 12, 2);
    s.restart();
    expect(s.house.session(s.screen.token)).toMatchObject({
      films: [{ id: other, position: 12 }],
    });
    s.db.exec("ROLLBACK");
    expect(s.house.session(s.screen.token)).toMatchObject({
      films: [
        { id: other, position: 12 },
        { id: film, position: 42 },
      ],
    });
    return;
  }
  expect(() => s.house.showPair(s.screen.id, choice)).toThrow();
  expect(s.house.session(s.screen.token)).toMatchObject({
    films: [{ id: other }],
  });
});

test("a different digest under the same copy number invalidates a pending choice", () => {
  const s = fixture();
  const choice = s.choice();
  s.db
    .prepare("UPDATE pairs SET film=zeroblob(200),sha256=?")
    .run(pairDigest(Buffer.alloc(200)));
  expect(() => s.house.showPair(s.screen.id, choice)).toThrow();
});

test.each(["remove", "withdraw", "revoke"])(
  "%s interrupts a stalled private range",
  async (reason) => {
    const s = fixture(12 * 1024 * 1024);
    const film = s.show();
    const { url, streams, response } = await s.listen();
    const request = get(url + film + "/film.mp4", {
      headers: { Range: "bytes=0-" },
    });
    const [incoming] = await once(request, "response");
    incoming.pause();
    expect(incoming.statusCode).toBe(206);
    expect(response()?.destroyed).toBe(false);
    if (reason === "remove") s.remove();
    else if (reason === "withdraw") s.house.withdraw(s.screen.id, film);
    else s.house.revoke(s.screen.id);
    streams.interrupt();
    expect(response()?.destroyed).toBe(true);
    request.destroy();
  },
);

test("a brief shelf lock cannot undo an explicit withdrawal", () => {
  const s = fixture();
  const id = s.show();
  s.db.exec("BEGIN EXCLUSIVE");
  try {
    s.house.cleanup();
    expect(
      s.house.dashboard().screens.find((item) => item.id === s.screen.id)
        ?.grants,
    ).toHaveLength(1);
    expect(s.house.authenticate(s.screen.token)?.grants).toEqual([]);
    s.house.withdraw(s.screen.id, id);
  } finally {
    s.db.exec("ROLLBACK");
  }
  expect(s.house.session(s.screen.token)).toMatchObject({ films: [] });
});

test("two films of equal length on the same TV need distinct owner-approved titles", () => {
  const s = fixture();
  const id = s.show();
  const bytes = Buffer.alloc(222, 66);
  s.db
    .prepare("INSERT INTO pairs(id,sha256,frames,film) VALUES(?,?,?,?)")
    .run(randomUUID(), pairDigest(bytes), 120, bytes);
  const second = s.choice();
  for (const name of [
    undefined,
    "dos   grabaciones",
    " DOS grabaciones ",
    "",
    "\n",
    "\tNombre",
    "a".repeat(65),
  ]) {
    expect(() => s.house.showPair(s.screen.id, second, name)).toThrow();
  }
  s.house.showPair(s.screen.id, second, "En la playa");
  s.restart();
  expect(s.house.session(s.screen.token)).toMatchObject({
    films: [
      { title: "En la playa", frames: 120 },
      { id, title: "Dos grabaciones", frames: 120 },
    ],
  });
  expect(s.house.session(s.other.token)).toMatchObject({ films: [] });
});

test("the permission ends with the screen even if fewer than 24 hours remain", () => {
  const s = fixture();
  s.advance(365 * day - 5000);
  s.show();
  const screen = s.house.screen(s.screen.id);
  expect(screen.grants[0].film.expires).toBe(screen.expires);
  s.advance(5000);
  expect(s.house.authenticate(s.screen.token)).toBeUndefined();
});

test("removing a pair preserves a second private film on its own screen", () => {
  const s = fixture();
  s.show();
  const bytes = Buffer.alloc(222, 88);
  s.db
    .prepare("INSERT INTO pairs(id,sha256,frames,film) VALUES(?,?,?,?)")
    .run(randomUUID(), pairDigest(bytes), 145, bytes);
  s.house.showPair(s.other.id, s.choice());
  const film = s.house.screen(s.other.id).grants[0].film.id;
  s.house.progress(s.other.id, film, 78, 1);
  s.remove();
  s.restart();
  expect(s.house.session(s.screen.token)).toMatchObject({ films: [] });
  expect(s.house.session(s.other.token)).toMatchObject({
    films: [{ id: film, position: 78 }],
  });
});
