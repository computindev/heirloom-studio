import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { Project } from "../src/schemas/commands";
import { hash } from "../src/server/editorial/bounds";
import { stream } from "../src/server/functions/media.server";
import { readScreeningCopy } from "../src/server/functions/screening-copy.server";
import { artifact, root } from "../src/server/jobs/db";
import { mixIdentity } from "../src/server/render/identity";
import { captionProject } from "./caption-project";

const sql = new DatabaseSync(join(root, "jobs.sqlite"));
const digest = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const owner = () =>
  new Request("http://localhost:3000", {
    method: "POST",
    headers: { Origin: "http://localhost:3000" },
  });
let clean: Buffer, legacy: Buffer;
beforeAll(() => {
  const movie = join(root, "synthetic.mp4");
  const quiet = ["-hide_banner", "-loglevel", "error"];
  execFileSync("ffmpeg", [
    ...quiet,
    "-f",
    "lavfi",
    "-i",
    "color=s=160x90:r=30:d=4",
    "-f",
    "lavfi",
    "-i",
    "anullsrc=r=48000:cl=stereo:d=4.01",
    "-c:v",
    "libx264",
    "-threads",
    "1",
    "-c:a",
    "aac",
    movie,
  ]);
  clean = readFileSync(movie);
  const tagged = join(root, "synthetic-tagged.mp4");
  execFileSync("ffmpeg", [
    ...quiet,
    "-i",
    movie,
    "-c",
    "copy",
    "-metadata",
    "comment=synthetic tag",
    tagged,
  ]);
  legacy = readFileSync(tagged);
});
afterAll(() => sql.close());

function saveLive(p: Project) {
  sql
    .prepare(
      "INSERT INTO projects VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
    )
    .run(p.id, JSON.stringify(p));
}

function publish(bytes: Buffer, p = captionProject(null)) {
  if (p.id === "demo") p.id = randomUUID();
  p.run.id = randomUUID();
  p.catalog = { ...p.catalog!, projectId: p.id };
  p.musicFrames = p.targetFrames;
  p.grid = {
    musicHash: "music",
    beats: [],
    onsets: [],
    method: "none",
    confidence: null,
  };
  p.edl = { ...p.edl!, catalogHash: hash(p.catalog) };
  const o = p.output!;
  o.id = hash([p.id, digest(bytes)]) + ".mp4";
  o.receipt!.mixId = mixIdentity(p.musicId, p.grid.musicHash, p.edl.acts);
  o.receipt!.final = {
    ...o.receipt!.final,
    sha256: digest(bytes),
    width: 160,
    height: 90,
  };
  mkdirSync(artifact(p, ""), { recursive: true });
  writeFileSync(artifact(p, o.id), bytes);
  saveLive(p);
  sql
    .prepare("INSERT OR REPLACE INTO revisions VALUES(?,?,?)")
    .run(p.id, p.revision, JSON.stringify(p));
  sql
    .prepare("INSERT OR REPLACE INTO published_films VALUES(?,?,?,?)")
    .run(p.id, p.revision, o.id, JSON.stringify(o));
  return p;
}

test.each([false, true])(
  "identifies actual owner download bytes and player duration (legacy remux %s)",
  async (tagged) => {
    const p = publish(tagged ? legacy : clean);
    const movieId = p.output!.id;
    const url =
      "http://localhost:3000/api/media/" + p.id + "/" + movieId + "?view=1";
    const response = await stream(new Request(url), p.id, movieId);
    expect(response.status).toBe(200);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const masterSha256 = p.output!.receipt!.final.sha256;
    expect(digest(bytes) === masterSha256).toBe(!tagged);
    // The picture ends at 4s. A relative can also mark the short AAC tail.
    const file = join(root, randomUUID() + ".mp4");
    writeFileSync(file, bytes);
    const seconds = Number(
      execFileSync("ffprobe", [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "csv=p=0",
        file,
      ])
        .toString()
        .trim(),
    );
    expect(seconds).toBeGreaterThan(4);
    expect(await readScreeningCopy(owner(), p.id)).toEqual({
      movieId,
      sha256: digest(bytes),
      seconds,
      frames: 120,
      masterSha256,
      revision: p.revision,
      runId: p.run.id,
    });
  },
);

test("rejects stale checkpoints, queued re-renders, proposals and a damaged publication", async () => {
  const p = publish(clean);
  const changed: Project[] = [
    { ...p, revision: p.revision + 1 },
    { ...p, run: { ...p.run, status: "queued" } },
    { ...p, run: { ...p.run, status: "failed" } },
    { ...p, proposal: p.edl },
    { ...p, edl: { ...p.edl!, beatsHash: hash("another edit") } },
  ];
  for (const version of changed) {
    saveLive(version);
    expect(await readScreeningCopy(owner(), p.id)).toBeNull();
  }
  saveLive(p);
  sql.prepare("UPDATE published_films SET data='{}' WHERE project=?").run(p.id);
  expect(await readScreeningCopy(owner(), p.id)).toBeNull();
});

test("rechecks the run and publication after asynchronous media reads on a same-revision replacement", async () => {
  const p = publish(clean);
  const first = await readScreeningCopy(owner(), p.id);
  expect(first).toBeTruthy();
  const pending = readScreeningCopy(owner(), p.id);
  publish(legacy, p);
  expect(await pending).toBeNull();
  const next = await readScreeningCopy(owner(), p.id);
  expect(next?.revision).toBe(first?.revision);
  expect(next?.movieId).toBe(p.output!.id);
  expect(next?.runId).toBe(p.run.id);
  expect(next?.runId).not.toBe(first?.runId);
  expect(next?.sha256).not.toBe(first?.sha256);
  expect(next?.masterSha256).toBe(digest(legacy));
  const reread = readScreeningCopy(owner(), p.id);
  p.run.id = randomUUID();
  saveLive(p);
  expect(await reread).toBeNull();
});

test("fails closed for byte substitution, wrong media frame count and non-owner requests", async () => {
  const p = publish(clean);
  expect(await readScreeningCopy(owner(), p.id)).toBeTruthy();
  writeFileSync(artifact(p, p.output!.id), legacy);
  expect(await readScreeningCopy(owner(), p.id)).toBeNull();

  const wrong = captionProject(null);
  const last = wrong.edl!.acts[2][0];
  Object.assign(last, { outFrame: last.outFrame - 1 });
  wrong.edl = { ...wrong.edl!, durationFrames: 119 };
  wrong.output!.frames = 119;
  wrong.output!.receipt!.final = {
    ...wrong.output!.receipt!.final,
    frames: 119,
  };
  publish(clean, wrong);
  expect(await readScreeningCopy(owner(), wrong.id)).toBeNull();

  for (const req of [
    new Request("http://192.0.2.1"),
    new Request("http://localhost", {
      headers: { Origin: "http://other.test" },
    }),
  ]) {
    await expect(readScreeningCopy(req, p.id)).rejects.toThrow(
      "Solo acceso local",
    );
  }
  expect(await readScreeningCopy(owner(), "../file")).toBeNull();
});
