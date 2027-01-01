import { afterAll, expect, test } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import { captionProject } from "./caption-project";
import { answerChoices } from "../src/kept-moment";
import { artifact, root } from "../src/server/jobs/db";
import { textHash } from "../src/server/archive/files";
import { hash } from "../src/server/editorial/bounds";
import { candidates, verifyVoiceReplay } from "../src/tv/library";
import { ownerAction, remoteAction } from "../src/tv/contract";

const db = new DatabaseSync(join(root, "jobs.sqlite"));
afterAll(() => db.close());

function edition() {
  const p = captionProject();
  p.id = randomUUID();
  p.catalog = { ...p.catalog!, projectId: p.id };
  p.musicFrames = 120;
  p.grid = {
    method: "none",
    musicHash: "test",
    beats: [],
    onsets: [],
    confidence: null,
  };
  const edl = p.edl!;
  const mark = answerChoices(edl.acts.flat(), 1, p.catalog.clips[0])[0];
  p.edl = {
    ...edl,
    catalogHash: hash(p.catalog),
    beatsHash: hash(p.grid),
    keptMoment: mark,
  };
  const bytes = "synthetic approved movie";
  const output = p.output!;
  output.id = hash(p.id) + ".mp4";
  output.receipt!.mixId = hash([p.grid.musicHash, edl.acts]);
  output.receipt!.final = { ...output.receipt!.final, sha256: textHash(bytes) };
  const selection = {
    project: p.id,
    revision: p.revision,
    artifactId: output.id,
    sha256: textHash(bytes),
  };
  const write = () =>
    db
      .prepare("INSERT OR REPLACE INTO projects VALUES(?,?)")
      .run(p.id, JSON.stringify(p));
  write();
  db.prepare("INSERT INTO revisions VALUES(?,?,?)").run(
    p.id,
    p.revision,
    JSON.stringify(p),
  );
  db.prepare("INSERT INTO published_films VALUES(?,?,?,?)").run(
    p.id,
    p.revision,
    output.id,
    JSON.stringify(output),
  );
  mkdirSync(artifact(p, ""), { recursive: true });
  const file = artifact(p, output.id);
  writeFileSync(file, bytes);
  const candidate = () => candidates().find((c) => c.project === p.id);
  return { p, write, selection, candidate, file };
}

// Source [40,105) spans two acts; the film has a 45-frame introduction and the
// first voice cut begins at source frame 35. Replay starts one second early.
const bounds = { start: 20, end: 115 };

test("only the verified publication offers the protected answer in movie coordinates", async () => {
  const { p, write, candidate, selection, file } = edition();
  expect(candidate()?.voiceReplay).toEqual(bounds);
  expect(JSON.stringify(candidate())).not.toMatch(
    /mamá|voice"|sourceHash|keptMoment/,
  );
  expect((await verifyVoiceReplay(selection, bounds))()).toEqual(bounds);
  await expect(
    verifyVoiceReplay(selection, { ...bounds, end: 114 }),
  ).rejects.toThrow();
  await expect(
    verifyVoiceReplay(
      { ...selection, artifactId: hash("other") + ".mp4" },
      bounds,
    ),
  ).rejects.toThrow();
  const recheck = await verifyVoiceReplay(selection, bounds);
  writeFileSync(file, "synthetic replaced movie");
  expect(() => recheck()).toThrow();
  await expect(verifyVoiceReplay(selection, bounds)).rejects.toThrow();

  const saved = p.edl!;
  p.edl = { ...saved, keptMoment: undefined };
  write();
  expect(candidate()).not.toHaveProperty("voiceReplay");
  p.edl = { ...saved, keptMoment: { ...saved.keptMoment!, answer: undefined } };
  write();
  expect(candidate()).not.toHaveProperty("voiceReplay");
  p.edl = saved;
  p.run.status = "failed";
  write();
  expect(candidate()).not.toHaveProperty("voiceReplay");
  p.run.status = "succeeded";
  p.revision++;
  write();
  expect(candidate()).not.toHaveProperty("voiceReplay");
});

test("a live-only or wrong-ledger edit cannot advertise the answer", async () => {
  const { p, write, candidate, selection } = edition();
  const check = await verifyVoiceReplay(selection, bounds);
  const saved = p.edl!;
  p.edl = { ...saved, keptMoment: undefined };
  write();
  expect(() => check()).toThrow();
  p.edl = saved;
  write();
  db.prepare("DELETE FROM revisions WHERE project=?").run(p.id);
  expect(candidate()).not.toHaveProperty("voiceReplay");
  await expect(verifyVoiceReplay(selection, bounds)).rejects.toThrow();
  db.prepare("INSERT INTO revisions VALUES(?,?,?)").run(
    p.id,
    p.revision,
    JSON.stringify(p),
  );
  const wrong = {
    ...p.output!,
    receipt: {
      ...p.output!.receipt!,
      final: { ...p.output!.receipt!.final, sha256: hash("other") },
    },
  };
  db.prepare("UPDATE published_films SET data=? WHERE project=?").run(
    JSON.stringify(wrong),
    p.id,
  );
  await expect(verifyVoiceReplay(selection, bounds)).rejects.toThrow();
});

test("a failed saved checkpoint cannot supply the protected mark even if the live edit looks complete", async () => {
  const { p, selection, candidate } = edition();
  db.prepare(
    "UPDATE revisions SET data=json_set(data, '$.run.status', 'failed') WHERE project=?",
  ).run(p.id);
  expect(candidate()).not.toHaveProperty("voiceReplay");
  await expect(verifyVoiceReplay(selection, bounds)).rejects.toThrow();
});

test("only the owner can change an existing screen grant's voice replay", () => {
  const options = { onExcessProperty: "error" } as const;
  const owner = Schema.decodeUnknownSync(ownerAction, options);
  const remote = Schema.decodeUnknownSync(remoteAction, options);
  for (const replay of [null, bounds]) {
    const update = {
      action: "voice-replay",
      replayRevision: 0,
      screen: randomUUID(),
      film: randomUUID(),
      replay,
    };
    expect(owner(update)).toEqual(update);
    const { replayRevision, ...unversioned } = update;
    expect(() => owner(unversioned)).toThrow();
    expect(() => remote(update)).toThrow();
    expect(() => owner({ ...update, words: "private" })).toThrow();
  }
});
