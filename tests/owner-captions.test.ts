import { afterAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { captionProject } from "./caption-project";
import { artifact, command, root } from "../src/server/jobs/db";
import { textHash } from "../src/server/archive/files";
import {
  readOwnerCaptionTrack,
  writeOwnerCaptionTrack,
} from "../src/server/owner-captions";
import type { OwnerCaptionChange } from "../src/owner-caption-track";

const sql = new DatabaseSync(join(root, "jobs.sqlite"));
afterAll(() => sql.close());
function publish() {
  const p = captionProject(null);
  p.id = randomUUID();
  p.catalog = { ...p.catalog!, projectId: p.id };
  const o = p.output!;
  o.id = textHash("fixture artifact") + ".mp4";
  o.receipt!.mixId = textHash("mix");
  o.receipt!.final = {
    ...o.receipt!.final,
    sha256: textHash("synthetic film bytes"),
  };
  mkdirSync(artifact(p, ""), { recursive: true });
  writeFileSync(artifact(p, o.id), "synthetic film bytes");
  const edition = {
    projectId: p.id,
    revision: p.revision,
    artifactId: o.id,
    sha256: o.receipt!.final.sha256,
  };
  sql.prepare("INSERT INTO projects VALUES(?,?)").run(p.id, JSON.stringify(p));
  sql
    .prepare("INSERT INTO published_films VALUES(?,?,?,?)")
    .run(p.id, p.revision, o.id, JSON.stringify(o));
  return { p, edition };
}
const cue = { inFrame: 8, outFrame: 42, text: "[Wind]" };
const track = { cues: [cue], language: "en" as const };

test("compare generations atomically, preserve rows on ordinary job saves and erase them with the project", async () => {
  const { p, edition } = publish();
  expect(await readOwnerCaptionTrack(edition)).toEqual({
    generation: 0,
    track: null,
  });
  const changes = await Promise.allSettled(
    [1, 2].map(() => writeOwnerCaptionTrack({ edition, generation: 0, track })),
  );
  expect(changes.filter((c) => c.status === "fulfilled")).toHaveLength(1);
  expect(await readOwnerCaptionTrack(edition)).toEqual({
    generation: 1,
    track,
  });
  await expect(
    writeOwnerCaptionTrack({ edition, generation: 0, track: null }),
  ).rejects.toThrow(/otra pestaña/);
  expect(
    await writeOwnerCaptionTrack({ edition, generation: 1, track: null }),
  ).toEqual({ generation: 2, track: null });
  expect(
    sql.prepare("SELECT track FROM owner_captions WHERE project=?").get(p.id)
      ?.track,
  ).toBeNull();
  await expect(
    writeOwnerCaptionTrack({ edition, generation: 0, track }),
  ).rejects.toThrow();
  await writeOwnerCaptionTrack({ edition, generation: 2, track });
  command({
    action: "render",
    projectId: p.id,
    expectedRevision: p.revision,
    commandId: randomUUID(),
    engine: "ffmpeg",
  });
  expect(await readOwnerCaptionTrack(edition)).toEqual({
    generation: 3,
    track,
  });
  await expect(
    writeOwnerCaptionTrack({ edition, generation: 3, track: null }),
  ).rejects.toThrow();
  sql.prepare("DELETE FROM projects WHERE id=?").run(p.id);
  expect(
    sql.prepare("SELECT 1 FROM owner_captions WHERE project=?").get(p.id),
  ).toBeUndefined();
  await expect(readOwnerCaptionTrack(edition)).rejects.toThrow();
});

test("bound plain text, language, frames, line count, order and overlap before persisting", async () => {
  const { edition } = publish();
  const invalid = [
    { cues: [] },
    { cues: [{ ...cue, inFrame: -1 }] },
    { cues: [{ ...cue, inFrame: 8.5 }] },
    { cues: [{ ...cue, outFrame: 8 }] },
    { cues: [{ ...cue, outFrame: 121 }] },
    { cues: [cue, { ...cue, inFrame: 41 }] },
    { cues: [cue, { ...cue, inFrame: 0, outFrame: 8 }] },
    ...["", "  ", "a\nb", "a\u0000b", "a".repeat(301)].map((text) => ({
      cues: [{ ...cue, text }],
    })),
    { cues: Array(513).fill(cue) },
    { cues: [{ ...cue, cutId: "private source" }] },
    { cues: [cue], language: "fr" },
  ];
  for (const value of invalid)
    await expect(
      writeOwnerCaptionTrack({
        edition,
        generation: 0,
        track: value,
      } as OwnerCaptionChange),
    ).rejects.toThrow();
  expect(await readOwnerCaptionTrack(edition)).toEqual({
    generation: 0,
    track: null,
  });
  const safe = {
    cues: [
      { ...cue, inFrame: 0, text: "<i>Wind & rain</i>" },
      { ...cue, inFrame: 42, outFrame: 120 },
    ],
  };
  expect(
    await writeOwnerCaptionTrack({ edition, generation: 0, track: safe }),
  ).toEqual({ generation: 1, track: safe });
});

test("isolate exact editions and reject unverified bytes, receipts, identities and stale writes", async () => {
  const { p, edition } = publish();
  const other = publish();
  await writeOwnerCaptionTrack({ edition, generation: 0, track });
  expect((await readOwnerCaptionTrack(other.edition)).track).toBeNull();
  for (const forged of [
    { ...edition, revision: edition.revision + 1 },
    { ...edition, artifactId: textHash("another") + ".mp4" },
    { ...edition, sha256: textHash("other bytes") },
    { ...edition, projectId: "../invalid" },
  ]) {
    await expect(readOwnerCaptionTrack(forged)).rejects.toThrow();
    await expect(
      writeOwnerCaptionTrack({ edition: forged, generation: 0, track }),
    ).rejects.toThrow();
  }
  p.revision++;
  sql
    .prepare("UPDATE projects SET data=? WHERE id=?")
    .run(JSON.stringify(p), p.id);
  expect((await readOwnerCaptionTrack(edition)).track).toEqual(track);
  await expect(
    writeOwnerCaptionTrack({ edition, generation: 1, track: null }),
  ).rejects.toThrow();
  writeFileSync(artifact(p, edition.artifactId), "changed film bytes");
  await expect(readOwnerCaptionTrack(edition)).rejects.toThrow();
  const broken = other.p.output!;
  broken.receipt!.final = { ...broken.receipt!.final, decoded: false };
  sql
    .prepare("UPDATE published_films SET data=? WHERE project=?")
    .run(JSON.stringify(broken), other.p.id);
  await expect(readOwnerCaptionTrack(other.edition)).rejects.toThrow();
  await expect(
    writeOwnerCaptionTrack({ edition: other.edition, generation: 0, track }),
  ).rejects.toThrow();
});
