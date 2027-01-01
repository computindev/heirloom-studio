import { test, expect, onTestFinished, vi } from "vitest";
import { createServer, get, type ServerResponse } from "node:http";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { House, secret, day } from "../src/tv/house";
import { range, Streams } from "../src/tv/stream";
import { Progress } from "../src/tv/progress";
import { activeManager, ownerAddress, port } from "../src/tv/ports";
import type { Publication } from "../src/tv/contract";
import { lightCopy } from "../src/tv/rendition";
import { viewingTags } from "../src/server/media/metadata";
import { ff, probe } from "../src/server/media/process";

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
  function prepare() {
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
    return grant;
  }
  function share(screen: string) {
    const grant = prepare();
    house.publish(screen, grant);
    return grant.film.id;
  }
  return {
    prepare,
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
  s.house.progress(a.id, f, 68, 1);
  expect(() => s.house.progress(b.id, f, 20, 2)).toThrow();
  expect(() => s.house.progress(a.id, f, 91, 2)).toThrow();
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

test("a voice replay survives restart only on its exact grant and can be removed without moving resume", () => {
  const s = studio();
  const first = s.pair(),
    second = s.pair();
  const grant = { ...s.prepare(), artifactId: secret() + ".mp4" };
  const oldId = s.share(second.id);
  s.house.publish(first.id, grant);
  const id = grant.film.id;
  const replay = { start: 0, end: 45 };
  s.house.progress(first.id, id, 64, 2);
  expect(() => s.house.voiceReplay(second.id, id, replay, 0)).toThrow();
  expect(() => s.house.voiceReplay(second.id, oldId, replay, 0)).toThrow();
  expect(() =>
    s.house.voiceReplay(first.id, id, { start: 6, end: 6 }, 0),
  ).toThrow();
  expect(() =>
    s.house.voiceReplay(first.id, id, { start: 6, end: 91 }, 0),
  ).toThrow();
  s.house.voiceReplay(first.id, id, replay, 0);
  s.restart();
  expect(s.house.session(first.token)).toMatchObject({
    films: [{ voiceReplay: replay, position: 64, order: 2 }],
  });
  expect(s.house.screen(second.id).grants[0].film).not.toHaveProperty(
    "voiceReplay",
  );
  s.house.voiceReplay(first.id, id, null, 1);
  const film = s.house.screen(first.id).grants[0].film;
  expect(film).not.toHaveProperty("voiceReplay");
  expect(film).toMatchObject({ position: 64, order: 2 });
  s.advance(day);
  expect(() => s.house.voiceReplay(first.id, id, replay, 0)).toThrow();
});

test("shortcut revisions survive restart and bind both a stale offer and a stale withdrawal to one grant", () => {
  const s = studio(),
    screen = s.pair();
  const grant = { ...s.prepare(), artifactId: secret() + ".mp4" };
  const other = { ...s.prepare(), artifactId: secret() + ".mp4" };
  const id = grant.film.id,
    replay = { start: 0, end: 45 };
  s.house.publish(screen.id, grant);
  // Permission stores from before revision checks can already contain an offer.
  s.house.publish(screen.id, {
    ...other,
    film: { ...other.film, voiceReplay: replay },
  });
  s.house.voiceReplay(screen.id, id, replay, 0);
  s.house.voiceReplay(screen.id, id, null, 1);
  s.restart();
  expect(() => s.house.voiceReplay(screen.id, id, replay, 0)).toThrow();
  s.house.voiceReplay(screen.id, other.film.id, null, 0);
  expect(
    s.house.screen(screen.id).grants.find((g) => g.film.id === other.film.id)
      ?.film,
  ).not.toHaveProperty("voiceReplay");
  s.house.progress(screen.id, id, 32, 1);
  s.house.voiceReplay(screen.id, id, replay, 2);
  expect(() => s.house.voiceReplay(screen.id, id, null, 1)).toThrow();
  expect(
    s.house.screen(screen.id).grants.find((g) => g.film.id === id),
  ).toMatchObject({
    replayRevision: 3,
    film: { voiceReplay: replay, position: 32 },
  });
  expect(JSON.stringify(s.house.session(screen.token))).not.toContain(
    "replayRevision",
  );
});

test("a hidden HDMI guest can be prepared but cannot read media until returning to the TV", () => {
  const s = studio();
  const a = s.pair(true);
  s.advance(21_000);
  const f = s.share(a.id);
  s.advance(278_999);
  expect(s.house.dashboard().screens[0]).toMatchObject({
    id: a.id,
    awaitingGuest: true,
  });
  expect(s.house.known(a.token)).toBe(true);
  expect(s.house.authenticate(a.token)).toBeUndefined();
  expect(s.house.session(a.token)).toMatchObject({
    state: "ready",
    guest: true,
    films: [{ id: f }],
  });
  expect(s.house.dashboard().screens[0].awaitingGuest).toBeUndefined();
  s.advance(19_999);
  expect(s.house.authenticate(a.token)?.id).toBe(a.id);
  s.advance(1);
  expect(s.house.known(a.token)).toBe(false);
  s.house.cleanup();
  expect(existsSync(join(s.root, f))).toBe(false);
});

test("unused guest setup expires at five minutes or on revocation", () => {
  const s = studio();
  const a = s.pair(true),
    b = s.pair(true);
  const film = s.share(a.id);
  s.house.revoke(b.id);
  expect(s.house.known(b.token)).toBe(false);
  s.advance(300_000);
  expect(s.house.known(a.token)).toBe(false);
  expect(s.house.session(a.token).state).toBe("pair");
  expect(s.house.dashboard().screens).toHaveLength(0);
  expect(existsSync(join(s.root, film))).toBe(false);
});

test("guests vanish on host restart or when their connection lease expires", () => {
  const s = studio(),
    a = s.pair(true),
    b = s.pair();
  expect(s.house.session(a.token).state).toBe("ready");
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

test.each([
  [1920, 1080, 1280, 720],
  [1080, 1920, 720, 1280],
])(
  "fits a %ix%i export into %ix%i",
  async (width, height, expectedWidth, expectedHeight) => {
    const dir = mkdtempSync(join(tmpdir(), "tv-rendition-"));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const source = join(dir, "source.mp4"),
      dest = join(dir, "light.mp4");
    const signal = AbortSignal.timeout(20_000);
    await ff(
      [
        "-f",
        "lavfi",
        "-i",
        `testsrc2=s=${width}x${height}:r=30:d=1`,
        "-f",
        "lavfi",
        "-i",
        "sine=r=48000:d=1",
        "-c:v",
        "libx264",
        "-threads",
        "2",
        "-preset",
        "ultrafast",
        "-c:a",
        "aac",
        "-metadata",
        "title=Private TV fixture",
        "-metadata:s:a:0",
        "handler_name=Private TV fixture",
        source,
      ],
      signal,
    );
    const updates: number[] = [];
    await lightCopy(source, dest, 30, signal, (frame) => updates.push(frame));
    expect(updates.at(-1)).toBe(30);
    expect(updates.every((frame, i) => frame > (updates[i - 1] ?? 0))).toBe(
      true,
    );
    const delivered = await probe(dest, signal);
    expect(viewingTags(await probe(source, signal))).toBe(false);
    expect(viewingTags(delivered)).toBe(true);
    expect(delivered.video).toMatchObject({
      width: expectedWidth,
      height: expectedHeight,
      nb_frames: "30",
    });
  },
  25_000,
);

test.each(["withdraw", "expire"])(
  "%s stops an existing open range as well as later requests",
  async (end) => {
    const s = studio(),
      screen = s.pair(),
      film = s.share(screen.id);
    const path = join(s.root, film, "film.mp4");
    writeFileSync(path, "synthetic");
    truncateSync(path, 16 * 1024 * 1024);
    const streams = new Streams(s.house, undefined);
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
    if (end === "withdraw") s.house.withdraw(screen.id, film);
    else s.advance(day);
    streams.interrupt();
    expect(outgoing?.destroyed).toBe(true);
    expect(s.house.authenticate(screen.token)?.grants).toHaveLength(0);
    s.house.cleanup();
    expect(existsSync(path)).toBe(false);
    request.destroy();
  },
);

test.each(["original", "light"] as const)(
  "a persisted %s grant checks its pinned copy and live permission before sending a range",
  async (quality) => {
    const s = studio();
    const screen = s.pair();
    const selection = s.prepare();
    const grant =
      quality === "light"
        ? {
            ...selection,
            rendition: { kind: "light" as const, sha256: secret() },
          }
        : selection;
    const { id } = grant.film;
    const source = join(s.root, id, "film.mp4");
    const delivered = join(s.root, id, "clean.mp4");
    writeFileSync(source, "private source bytes");
    writeFileSync(delivered, "viewing copy");
    s.house.publish(screen.id, grant);
    s.house.progress(screen.id, id, 45, 1);
    s.restart();
    let expire = false;
    const check = vi.fn(async () => {
      if (expire) s.advance(day);
      return delivered;
    });
    const streams = new Streams(s.house, check);
    const server = createServer((req, res) => {
      streams
        .send(req, res, screen.token)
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
    const url = `http://127.0.0.1:${address.port}/watch/${id}/film.mp4`;
    const bytes = await fetch(url, { headers: { Range: "bytes=0-6" } });
    expect(bytes.status).toBe(206);
    expect(await bytes.text()).toBe("viewing");
    expect(check).toHaveBeenCalledWith(
      source,
      grant.rendition?.sha256 ?? grant.sha256,
      expect.any(AbortSignal),
    );
    expect(s.house.screen(screen.id).grants[0]).toEqual({
      ...grant,
      film: { ...grant.film, position: 45, order: 1 },
    });
    expire = true;
    const expired = await fetch(url);
    expect(expired.status).toBe(404);
    expect(await expired.text()).toBe("");
  },
);

test("loopback links accept the configured manager port only", () => {
  expect(ownerAddress("42000")).toBe("http://127.0.0.1:42000");
  for (const value of ["", "1", "42000/", "69000", "4400.2"])
    expect(() => ownerAddress(value)).toThrow();
});

test("the packaged manager serves the selected library only while Studio runs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "heirloom-tv-launch-"));
  onTestFinished(() => rmSync(dir, { force: true, recursive: true }));
  execFileSync(process.execPath, ["--import", "tsx", "--input-type=module"], {
    env: { ...process.env, TV_TEST_HOME: dir },
    input: readFileSync("scripts/mac-verify-tv.mjs"),
    timeout: 60_000,
  });
  for (const value of [
    port(process.env.TV_TEST_OWNER_PORT, 3240),
    port(process.env.TV_TEST_PORT, 3241),
  ])
    await vi.waitFor(
      async () => {
        expect(await activeManager(dir, String(value))).toEqual({
          state: "off",
        });
      },
      { timeout: 5000 },
    );
});

test("a marker without a matching workspace never yields a Studio link", async () => {
  const calls: string[] = [];
  const server = createServer((req, res) => {
    calls.push(req.method + " " + req.url);
    res.writeHead(204, { "X-Heirloom-TV": "owner" }).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  if (!address || typeof address === "string") throw Error();
  expect(await activeManager(tmpdir(), String(address.port))).toEqual({
    state: "blocked",
  });
  expect(calls).toEqual(["HEAD /"]);
});

test("a prepared copy respects withdrawals and device revocation at commit time", () => {
  const s = studio();
  const { id } = s.pair();
  const old = s.share(id);
  const pending = s.prepare();
  expect(() => s.house.canPublish(id, s.house.screen(id).grants[0])).toThrow();
  s.house.canPublish(id, pending);
  s.house.withdraw(id, old);
  s.house.publish(id, pending);
  expect(s.house.screen(id).grants.map((g) => g.film.id)).toEqual([
    pending.film.id,
  ]);
  const late = s.prepare();
  s.house.canPublish(id, late);
  s.house.revoke(id);
  expect(() => s.house.publish(id, late)).toThrow();
  for (const film of [old, pending.film.id, late.film.id])
    expect(existsSync(join(s.root, film))).toBe(false);
});

test("an older update or duplicate retry cannot undo a backwards seek after restart", () => {
  const s = studio();
  const { id } = s.pair();
  const film = s.share(id);
  s.house.progress(id, film, 64, 1);
  s.house.progress(id, film, 12, 3);
  s.restart();
  s.house.progress(id, film, 80, 2);
  s.house.progress(id, film, 40, 3);
  expect(s.house.screen(id).grants[0].film.position).toBe(12);
});

test("coalesce rapid seeks, retry the latest position and stop retries on withdrawal", async () => {
  vi.useFakeTimers();
  try {
    const s = studio();
    const { id, token } = s.pair();
    const film = s.share(id);
    const attempts: number[] = [];
    let fail = true;
    const progress = new Progress(async (f, frame, order) => {
      attempts.push(frame);
      if (fail) throw Error();
      s.house.progress(id, f, frame, order);
    });
    progress.sync(s.house.session(token));
    for (let i = 1; i <= 60; i++) progress.record(film, i, false);
    await vi.advanceTimersByTimeAsync(100);
    expect(attempts).toEqual([60]);
    progress.record(film, 15, true);
    await vi.advanceTimersByTimeAsync(100);
    expect(attempts).toEqual([60, 15]);
    fail = false;
    await vi.advanceTimersByTimeAsync(2500);
    expect(attempts).toEqual([60, 15, 15]);
    expect(s.house.screen(id).grants[0].film.position).toBe(15);
    progress.sync(s.house.session(token));
    progress.record(film, 0, true);
    await vi.advanceTimersByTimeAsync(100);
    expect(s.house.screen(id).grants[0].film.position).toBe(0);
    fail = true;
    progress.record(film, 10, true);
    await vi.advanceTimersByTimeAsync(100);
    s.house.withdraw(id, film);
    progress.sync(s.house.session(token));
    progress.record(film, 12, true);
    await vi.advanceTimersByTimeAsync(30000);
    expect(attempts).toEqual([60, 15, 15, 0, 10]);
  } finally {
    vi.useRealTimers();
  }
});

test("a stalled final write is retried even if the frame never changes again", async () => {
  vi.useFakeTimers();
  try {
    const s = studio();
    const { id, token } = s.pair();
    const film = s.share(id);
    let attempts = 0;
    const progress = new Progress(async (f, frame, order, signal) => {
      if (++attempts === 1) {
        await new Promise<void>((_, reject) =>
          signal.addEventListener("abort", () => reject(Error())),
        );
      }
      s.house.progress(id, f, frame, order);
    });
    progress.sync(s.house.session(token));
    progress.record(film, 45, true);
    await vi.advanceTimersByTimeAsync(3500);
    expect(s.house.screen(id).grants[0].film.position).toBe(45);
    await vi.advanceTimersByTimeAsync(30000);
    expect(attempts).toBe(2);
  } finally {
    vi.useRealTimers();
  }
});

test("only exact, verified ledger associations survive comparison menu eviction", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "heirloom-tv-ledger-"));
  vi.stubEnv("WORKSPACE_ROOT", join(tmp, "workspace"));
  vi.stubEnv("IMPORT_ROOT", join(tmp, "imports"));
  vi.resetModules();
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const { root, artifact } = await import("../src/server/jobs/db");
    const { captionProject } = await import("./caption-project");
    const { hash } = await import("../src/server/editorial/bounds");
    const project = captionProject();
    project.id = randomUUID();
    const sql = new DatabaseSync(join(root, "jobs.sqlite"));
    try {
      sql.exec(
        "CREATE TABLE IF NOT EXISTS published_films(project TEXT,rev INTEGER,movie TEXT,data TEXT,PRIMARY KEY(project,rev,movie))",
      );
      const output = project.output!;
      output.revision = 1;
      output.id = hash("unlisted") + ".mp4";
      output.receipt!.mixId = hash("older edit");
      output.receipt!.final = {
        ...output.receipt!.final,
        sha256: hash("approved"),
      };
      project.output = undefined;
      sql
        .prepare("INSERT INTO projects VALUES (?,?)")
        .run(project.id, JSON.stringify(project));
      mkdirSync(artifact(project, ""), { recursive: true });
      // A missing checkpoint permits only viewing the verified film. A local
      // proxy, an unrelated project, and mismatched associations stay hidden.
      const insert = sql.prepare(
        "INSERT INTO published_films VALUES (?,?,?,?)",
      );
      for (const rev of [1, 2])
        insert.run(
          project.id,
          rev,
          output.id,
          JSON.stringify({ ...output, revision: rev }),
        );
      insert.run(project.id, 3, output.id, JSON.stringify(output));
      const unrelated = hash("other") + ".mp4";
      insert.run(
        randomUUID(),
        1,
        unrelated,
        JSON.stringify({ ...output, id: unrelated }),
      );
      insert.run(project.id, 1, unrelated, JSON.stringify(output));
      const failed = hash("failed") + ".mp4";
      insert.run(
        project.id,
        1,
        failed,
        JSON.stringify({
          ...output,
          id: failed,
          receipt: {
            ...output.receipt,
            final: { ...output.receipt!.final, passed: false },
          },
        }),
      );
      for (const id of [unrelated, output.id, failed])
        writeFileSync(artifact(project, id), "changed");
      const { candidates, prepare } = await import("../src/tv/library");
      const list = candidates();
      expect(
        list.map((c) => [
          c.artifactId,
          c.revision,
          c.playbackOnly,
          c.captionSha256,
        ]),
      ).toEqual([
        [output.id, 2, true, undefined],
        [output.id, 1, true, undefined],
      ]);
      const grantRoot = join(tmp, "screen");
      mkdirSync(grantRoot);
      await expect(
        prepare(
          grantRoot,
          {
            ...list[0],
            action: "publish",
            screen: randomUUID(),
            chapters: [],
            cover: 0,
            subtitles: false,
            days: 1,
          },
          Date.now() + day,
          new AbortController().signal,
        ),
      ).rejects.toThrow();
      expect(readdirSync(grantRoot)).toEqual([]);
    } finally {
      sql.close();
    }
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
    rmSync(tmp, { recursive: true, force: true });
  }
});
