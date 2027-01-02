import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, expect, test } from "vitest";
import { answerChoices } from "../src/kept-moment";
import type { Project } from "../src/schemas/commands";
import { hash } from "../src/server/editorial/bounds";
import { pictureAudition } from "../src/server/functions/picture-audition.server";
import { readScreeningCopy } from "../src/server/functions/screening-copy.server";
import { artifact, root } from "../src/server/jobs/db";
import { editingDigest, editingFiles } from "../src/server/media/editing-files";
import { viewingTags } from "../src/server/media/metadata";
import { probe } from "../src/server/media/process";
import { mixIdentity } from "../src/server/render/identity";
import { captionProject } from "./caption-project";

const sql = new DatabaseSync(join(root, "jobs.sqlite"));
afterAll(() => sql.close());
const digest = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const owner = (signal?: AbortSignal) =>
  new Request("http://localhost:3000", {
    method: "POST",
    headers: { Origin: "http://localhost:3000" },
    signal,
  });
function ff(args: string[]) {
  return execFileSync(
    "ffmpeg",
    ["-y", "-v", "error", "-filter_threads", "1", ...args],
    { maxBuffer: 4 * 1024 * 1024 },
  );
}
function save(p: Project) {
  sql
    .prepare("INSERT OR REPLACE INTO projects VALUES(?,?)")
    .run(p.id, JSON.stringify(p));
}

async function published(portrait = false) {
  const p = captionProject(),
    frames = 300;
  p.id = randomUUID();
  p.run.id = randomUUID();
  p.protectVoices = true;
  p.targetFrames = p.musicFrames = frames;
  const [camera, intro] = p.catalog!.clips;
  p.catalog = {
    ...p.catalog!,
    projectId: p.id,
    targetFrames: frames,
    clips: [
      camera,
      intro,
      { ...intro, clipId: "photo", hasAudio: false, photo: true, frames: 120 },
    ],
  };
  const [lead, recording, last] = p.edl!.acts.flat();
  const acts = [
    [{ ...lead, inFrame: 0, outFrame: 151 }],
    [{ ...recording, inFrame: 10, outFrame: 131, cutawayPhotoId: "photo" }],
    [{ ...last, inFrame: 140, outFrame: 168 }],
  ] as const;
  p.edl = {
    ...p.edl!,
    acts,
    durationFrames: frames,
    catalogHash: hash(p.catalog),
    keptMoment: answerChoices(acts.flat(), 1, camera)[0],
  };
  p.grid = {
    musicHash: "music",
    beats: [],
    onsets: [],
    method: "none",
    confidence: null,
  };
  if (portrait)
    p.finish = { color: "silver", title: "", credit: "", dissolve: false };
  const size = portrait ? "576x1024" : "160x90";
  const movieId = hash(p.id) + ".mp4";
  const path = (name: string) => artifact(p, name);
  mkdirSync(path(""), { recursive: true });
  const base = "color=c=navy:s=" + size + ":r=30:d=10";
  const block = (color: string, first: number, last: number) =>
    ",drawbox=c=" +
    color +
    ":t=fill:enable='between(n," +
    first +
    "," +
    last +
    ")'";
  const color = ["-c:v", "libx264", "-threads", "1"];
  ff([
    "-f",
    "lavfi",
    "-i",
    base + block("yellow", 181, 240),
    "-f",
    "lavfi",
    "-i",
    "aevalsrc=0.15*sin(2*PI*(177*t+43*t*t))|0.11*sin(2*PI*(447*t+13*t*t)):s=48000:d=10",
    ...color,
    "-ac",
    "2",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-metadata",
    "comment=private fixture",
    path(movieId),
  ]);
  ff([
    "-f",
    "lavfi",
    "-i",
    base + block("lime", 40, 68) + block("red", 69, 99),
    ...color,
    path("voice.mov"),
  ]);
  for (const id of editingFiles(camera)) {
    if (id !== "voice.mov") writeFileSync(path(id), "fixture " + id);
  }
  p.editingDigests = {
    voice: editingDigest(camera, (name) => digest(readFileSync(path(name)))),
  };
  const output = p.output!;
  output.id = movieId;
  output.frames = frames;
  output.receipt!.mixId = mixIdentity(p.musicId, p.grid.musicHash, acts);
  output.receipt!.final = {
    ...output.receipt!.final,
    frames,
    width: portrait ? 576 : 160,
    height: portrait ? 1024 : 90,
    sha256: digest(readFileSync(path(movieId))),
  };
  save(p);
  sql
    .prepare("INSERT INTO revisions VALUES(?,?,?)")
    .run(p.id, p.revision, JSON.stringify(p));
  sql
    .prepare("INSERT INTO published_films VALUES(?,?,?,?)")
    .run(p.id, p.revision, movieId, JSON.stringify(output));
  const copy = await readScreeningCopy(owner(), p.id);
  expect(copy).toBeTruthy();
  expect(copy!.sha256).not.toBe(output.receipt!.final.sha256);
  return {
    p,
    path,
    input: {
      projectId: p.id,
      movieId,
      runId: p.run.id,
      revision: p.revision,
      sha256: copy!.sha256,
      index: 1,
    },
  };
}

test.each([false, true])(
  "plays the same published mix across both panes and switches only the selected camera frames (portrait %s)",
  async (portrait) => {
    const { p, path, input } = await published(portrait);
    const files = readdirSync(path(""));
    const response = await pictureAudition(owner(), input);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(response.headers.get("Content-Type")).toBe("video/mp4");
    const from = Number(response.headers.get("X-Heirloom-From")),
      to = Number(response.headers.get("X-Heirloom-To"));
    expect(from).toBeGreaterThan(0);
    expect(from).toBeLessThan(181);
    expect(to).toBeGreaterThan(241);
    const trial = join(root, randomUUID() + ".mp4");
    writeFileSync(trial, Buffer.from(await response.arrayBuffer()));
    const info = await probe(trial);
    expect(viewingTags(info)).toBe(true);
    expect(info.video).toMatchObject({
      nb_frames: String(to - from),
      start_pts: 0,
    });
    expect(info.audio).toMatchObject({
      codec_name: "aac",
      start_pts: 0,
      sample_rate: "48000",
      duration_ts: (to - from) * 1600,
    });
    expect(info.video!.width / 2 / info.video!.height).toBeCloseTo(
      portrait ? 9 / 16 : 16 / 9,
      2,
    );
    expect(info.video!.width / 2).toBeLessThanOrEqual(portrait ? 540 : 960);
    expect(info.video!.height).toBeLessThanOrEqual(portrait ? 960 : 540);
    const rgb = ff([
      "-i",
      trial,
      "-map",
      "0:v",
      "-vf",
      "format=rgb24,scale=2:1:flags=neighbor",
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      "-",
    ]);
    const colors = {
      navy: [0, 0, 128],
      yellow: [255, 255, 0],
      lime: portrait ? [155, 155, 155] : [0, 255, 0],
      red: portrait ? [75, 75, 75] : [255, 0, 0],
    };
    for (let frame = from; frame < to; frame++) {
      const overlay = frame >= 181 && frame < 241;
      const panes = [
        overlay ? colors.yellow : colors.navy,
        overlay ? (frame < 210 ? colors.lime : colors.red) : colors.navy,
      ];
      const at = (frame - from) * 6;
      expect(
        panes.flat().every((value, i) => Math.abs(value - rgb[at + i]) < 12),
        "frame " + frame + " " + [...rgb.subarray(at, at + 6)],
      ).toBe(true);
    }
    const sound = (file: string) =>
      ff(["-i", file, "-map", "0:a:0", "-ac", "2", "-f", "f32le", "-"]);
    const original = sound(path(input.movieId)),
      actual = sound(trial);
    for (let frame = from; frame < to; frame++) {
      let energy = 0,
        difference = 0,
        earlier = 0,
        later = 0;
      for (let i = 1; i < 1599; i++) {
        for (let channel = 0; channel < 2; channel++) {
          const at = 8 * (frame * 1600 + i) + 4 * channel;
          const reference = original.readFloatLE(at);
          const played = actual.readFloatLE(at - 8 * from * 1600);
          energy += reference ** 2;
          difference += (played - reference) ** 2;
          earlier += (played - original.readFloatLE(at - 8)) ** 2;
          later += (played - original.readFloatLE(at + 8)) ** 2;
        }
      }
      expect(
        difference / energy,
        "published audio at frame " + frame,
      ).toBeLessThan(0.015);
      expect(difference, "sample alignment at frame " + frame).toBeLessThan(
        Math.min(earlier, later),
      );
    }
    expect(readdirSync(path(""))).toEqual(files);
    expect(
      sql.prepare("SELECT data FROM projects WHERE id=?").get(p.id)?.data,
    ).toBe(JSON.stringify(p));
  },
);

test("refuses remote, stale, extra, unverified and concurrent requests without private detail", async () => {
  const { p, input, path } = await published();
  const reject = async (req: Request, data: typeof input) => {
    const res = await pictureAudition(req, data);
    expect(res.ok).toBe(false);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    expect(await res.text()).toBe("");
  };
  await reject(new Request("http://localhost:3000"), input);
  await reject(
    new Request("http://localhost:3000", {
      method: "POST",
      headers: { Origin: "https://example.invalid" },
    }),
    input,
  );
  for (const patch of [
    { revision: 2 },
    { runId: randomUUID() },
    { sha256: p.output!.receipt!.final.sha256 },
    { movieId: hash("other") + ".mp4" },
    { index: 0 },
    { seconds: 6.5 },
    { preference: "this" },
    { index: -1 },
  ])
    await reject(owner(), { ...input, ...patch });
  await reject(owner(AbortSignal.abort()), input);
  const controller = new AbortController();
  const cancelled = pictureAudition(owner(controller.signal), input);
  controller.abort();
  expect((await cancelled).ok).toBe(false);
  const pending = pictureAudition(owner(), input);
  expect((await pictureAudition(owner(), input)).status).toBe(429);
  save({ ...p, proposal: p.edl });
  expect((await pending).ok).toBe(false);
  expect((await pictureAudition(owner(), input)).status).toBe(409);
  save({ ...p, editingDigests: {} });
  expect((await pictureAudition(owner(), input)).status).toBe(422);
  save(p);
  writeFileSync(path("proxy"), "replaced");
  expect((await pictureAudition(owner(), input)).status).toBe(422);
  expect(await readScreeningCopy(owner(), p.id)).toMatchObject({
    sha256: input.sha256,
  });
  const replacement = editingDigest(p.catalog!.clips[0], (name) =>
    digest(readFileSync(path(name))),
  );
  save({ ...p, editingDigests: { voice: replacement } });
  await reject(owner(), input);
});
