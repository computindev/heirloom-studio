import { afterAll, expect, test, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { Schema as S } from "effect";
import { captionProject } from "./caption-project";
import { captionFile } from "../src/captions";
import { artifact, root } from "../src/server/jobs/db";
import { textHash } from "../src/server/archive/files";
import { writeOwnerCaptionTrack } from "../src/server/owner-captions";
import { candidates, prepare, reviewCaptions } from "../src/tv/library";
import { ownerAction, remoteAction } from "../src/tv/contract";

const beforePoster = vi.hoisted(() => ({ run: async () => {} }));
vi.mock("../src/server/media/process", async (load) => ({
  ...(await load<typeof import("../src/server/media/process")>()),
  ff: async (args: string[]) => {
    await beforePoster.run();
    writeFileSync(args.at(-1)!, "synthetic poster");
  },
}));

const sql = new DatabaseSync(join(root, "jobs.sqlite"));
afterAll(() => sql.close());
const track = {
  language: "en" as const,
  cues: [{ inFrame: 7, outFrame: 43, text: "The river & <wind>." }],
};
function film() {
  const p = captionProject(null);
  p.id = randomUUID();
  p.catalog = { ...p.catalog!, projectId: p.id };
  const o = p.output!;
  o.id = textHash("compact") + ".mp4";
  const bytes = "synthetic movie bytes";
  o.receipt!.mixId = textHash("mix");
  o.receipt!.final = { ...o.receipt!.final, sha256: textHash(bytes) };
  mkdirSync(artifact(p, ""), { recursive: true });
  writeFileSync(artifact(p, o.id), bytes);
  sql.prepare("INSERT INTO projects VALUES(?,?)").run(p.id, JSON.stringify(p));
  sql
    .prepare("INSERT INTO published_films VALUES(?,?,?,?)")
    .run(p.id, o.revision, o.id, JSON.stringify(o));
  const selection = {
    project: p.id,
    revision: o.revision,
    artifactId: o.id,
    sha256: o.receipt!.final.sha256,
  };
  const edition = {
    projectId: p.id,
    revision: o.revision,
    artifactId: o.id,
    sha256: selection.sha256,
  };
  const work = mkdtempSync(join(root, "screen-"));
  const grant = {
    ...selection,
    title: "Río",
    cover: 0 as const,
    subtitles: false,
    chapters: [] as const,
  };
  return { p, work, edition, selection, grant };
}

test("a local review binds the saved generation and WebVTT to one film and omits cue text from listings", async () => {
  const f = film();
  const other = film();
  expect(await reviewCaptions(f.selection)).toBeNull();
  await writeOwnerCaptionTrack({ edition: f.edition, generation: 0, track });
  const list = candidates();
  expect(list.find((c) => c.project === f.p.id)).toMatchObject({
    ownerCaptionGeneration: 1,
  });
  expect(JSON.stringify(list)).not.toContain("river");
  expect(list.find((c) => c.project === other.p.id)).not.toHaveProperty(
    "ownerCaptionGeneration",
  );
  expect(await reviewCaptions(other.selection)).toBeNull();
  expect(await reviewCaptions(f.selection)).toEqual({
    generation: 1,
    track,
    captionSha256: textHash(captionFile(track.cues, "vtt")),
  });
  writeFileSync(artifact(f.p, f.edition.artifactId), "changed");
  await expect(reviewCaptions(f.selection)).rejects.toThrow();
});

test("only explicit new grants snapshot the reviewed language and sidecar, including after local deletion", async () => {
  const f = film();
  await writeOwnerCaptionTrack({ edition: f.edition, generation: 0, track });
  const review = (await reviewCaptions(f.selection))!;
  const local = {
    ...f.grant,
    subtitles: true,
    ownerCaptionGeneration: review.generation,
    captionSha256: review.captionSha256,
  };
  const signal = new AbortController().signal;
  const grant = await prepare(f.work, f.grant, 1000, signal);
  expect(grant.film.subtitles).toBe(false);
  expect(await readdir(join(f.work, grant.film.id))).not.toContain("es.vtt");
  for (const bad of [
    { ...local, subtitles: false },
    { ...local, ownerCaptionGeneration: undefined },
    { ...local, captionSha256: undefined },
    { ...local, captionSha256: textHash("wrong") },
  ])
    await expect(prepare(f.work, bad, 1000, signal)).rejects.toThrow();
  const shared = await prepare(f.work, local, 1000, signal);
  const dest = join(f.work, shared.film.id);
  expect(shared.film).toMatchObject({ subtitles: true, captionLanguage: "en" });
  expect(shared).not.toHaveProperty("ownerCaptionGeneration");
  expect(await readFile(join(dest, "film.mp4"), "utf8")).toBe(
    "synthetic movie bytes",
  );
  const vtt = captionFile(track.cues, "vtt");
  await writeOwnerCaptionTrack({
    edition: f.edition,
    generation: 1,
    track: null,
  });
  expect(await readFile(join(dest, "es.vtt"), "utf8")).toBe(vtt);
  await expect(prepare(f.work, local, 1000, signal)).rejects.toThrow();
  expect((await readdir(f.work)).sort()).toEqual(
    [grant.film.id, shared.film.id].sort(),
  );
});

test("a language-only correction during preparation invalidates an otherwise identical caption file", async () => {
  const f = film();
  await writeOwnerCaptionTrack({ edition: f.edition, generation: 0, track });
  const review = (await reviewCaptions(f.selection))!;
  const local = {
    ...f.grant,
    subtitles: true,
    ownerCaptionGeneration: review.generation,
    captionSha256: review.captionSha256,
  };
  beforePoster.run = async () => {
    await writeOwnerCaptionTrack({
      edition: f.edition,
      generation: 1,
      track: { ...track, language: "es" },
    });
  };
  try {
    await expect(
      prepare(f.work, local, 1000, new AbortController().signal),
    ).rejects.toThrow();
  } finally {
    beforePoster.run = async () => {};
  }
  expect(await readdir(f.work)).toEqual([]);
  expect(await reviewCaptions(f.selection)).toMatchObject({
    generation: 2,
    captionSha256: review.captionSha256,
  });
});

test("only the owner management contract accepts local reviews and only a screen grant accepts the saved generation", () => {
  const { selection, grant } = film();
  const review = { ...selection, action: "review-captions" };
  const options = { onExcessProperty: "error" } as const;
  const owner = S.decodeUnknownSync(ownerAction, options);
  expect(owner(review)).toEqual(review);
  expect(() => S.decodeUnknownSync(remoteAction, options)(review)).toThrow();
  expect(() =>
    owner({
      ...grant,
      action: "entrust",
      permanent: true,
      ownerCaptionGeneration: 1,
    }),
  ).toThrow();
});
