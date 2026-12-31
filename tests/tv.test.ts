import { test, expect, onTestFinished } from "vitest";
import { createServer, get, type ServerResponse } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { House, secret, day } from "../src/tv/house";
import { range, Streams } from "../src/tv/stream";
import type { Publication } from "../src/tv/contract";

function studio() {
  const root = mkdtempSync(join(tmpdir(), "tv-owner-"));
  let time = Date.now();
  const create = () => new House(root, () => time);
  let house = create();
  onTestFinished(() => {
    house.close();
    rmSync(root, { recursive: true, force: true });
  });
  function pair(guest = false) {
    const token = secret(),
      c = house.session(token);
    if (c.state !== "pair") throw Error();
    const id = house.approve(c.code, "Sala", guest);
    return { token, id };
  }
  function share(screen: string) {
    const id = randomUUID();
    const grant: Publication = {
      project: randomUUID(),
      revision: 1,
      sha256: secret(),
      film: {
        id,
        title: "Film",
        revision: 1,
        expires: time + day,
        chapters: [
          { start: 0, title: "A" },
          { start: 30, title: "B" },
          { start: 60, title: "C" },
        ],
        frames: 90,
        position: 0,
        cover: 0,
        subtitles: false,
      },
    };
    mkdirSync(join(root, id));
    house.publish(screen, grant);
    return id;
  }
  return {
    get house() {
      return house;
    },
    pair,
    share,
    root,
    advance: (ms: number) => {
      time += ms;
    },
    restart() {
      house.close();
      house = create();
    },
  };
}

test("a QR request grants nothing, expires after five minutes and cannot be approved twice", () => {
  const s = studio(),
    token = secret(),
    c = s.house.session(token);
  if (c.state !== "pair") throw Error();
  expect(s.house.request(c.nonce)).toBe(c.code);
  expect(s.house.authenticate(token)).toBeUndefined();
  s.advance(300000);
  expect(() => s.house.approve(c.code, "Sala", false)).toThrow();
  expect(() => s.house.request(c.nonce)).toThrow();
  const next = s.house.session(token);
  if (next.state !== "pair") throw Error();
  s.house.approve(next.code, "Sala", false);
  expect(() => s.house.approve(next.code, "Otra sala", false)).toThrow();
  expect(s.house.session(token)).toMatchObject({ state: "ready", films: [] });
});

test("progress survives restart and expiry removes only the permitted copy", () => {
  const s = studio(),
    a = s.pair(),
    b = s.pair();
  const f = s.share(a.id);
  s.house.progress(a.id, f, 68);
  expect(() => s.house.progress(b.id, f, 20)).toThrow();
  expect(() => s.house.progress(a.id, f, 91)).toThrow();
  s.restart();
  expect(s.house.session(a.token)).toMatchObject({ films: [{ position: 68 }] });
  expect(s.house.session(b.token)).toMatchObject({ films: [] });
  s.advance(day);
  expect(s.house.authenticate(a.token)?.grants).toHaveLength(0);
  s.house.cleanup();
  expect(existsSync(join(s.root, f))).toBe(false);
  s.advance(364 * day);
  expect(s.house.authenticate(a.token)).toBeUndefined();
});

test("guests vanish on host restart or when their connection lease expires", () => {
  const s = studio(),
    a = s.pair(true),
    b = s.pair();
  const f = s.share(a.id);
  s.advance(20000);
  expect(s.house.authenticate(a.token)).toBeUndefined();
  const c = s.pair(true);
  s.restart();
  expect(s.house.authenticate(c.token)).toBeUndefined();
  expect(s.house.authenticate(b.token)?.id).toBe(b.id);
  expect(existsSync(join(s.root, f))).toBe(false);
});

test("single bounded, open and suffix ranges with invalid or empty requests rejected", () => {
  expect(range("bytes=3-5", 10)).toEqual({ start: 3, end: 5 });
  expect(range("bytes=6-", 10)).toEqual({ start: 6, end: 9 });
  expect(range("bytes=-4", 10)).toEqual({ start: 6, end: 9 });
  expect(range("bytes=1-30", 10)).toEqual({ start: 1, end: 9 });
  for (const bad of [
    "bytes=10-",
    "bytes=4-3",
    "bytes=-0",
    "bytes=-",
    "bytes=4-5,6-7",
  ])
    expect(range(bad, 10)).toBeUndefined();
});

test("withdrawing stops an existing open range, not just the next request", async () => {
  const s = studio(),
    screen = s.pair(),
    film = s.share(screen.id);
  const path = join(s.root, film, "film.mp4");
  writeFileSync(path, "synthetic");
  truncateSync(path, 16 * 1024 * 1024);
  const streams = new Streams(s.house);
  let outgoing: ServerResponse | undefined;
  const server = createServer((req, res) => {
    outgoing = res;
    streams.send(req, res, screen.token);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  if (!address || typeof address === "string") throw Error();
  const request = get(
    "http://127.0.0.1:" + address.port + "/watch/" + film + "/film.mp4",
    { headers: { Range: "bytes=0-" } },
  );
  const [response] = await once(request, "response");
  response.pause();
  expect(outgoing?.destroyed).toBe(false);
  s.house.withdraw(screen.id, film);
  streams.interrupt();
  expect(outgoing?.destroyed).toBe(true);
  expect(existsSync(path)).toBe(false);
  request.destroy();
});
