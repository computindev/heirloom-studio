import { randomUUID } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, expect, onTestFinished, vi } from "vitest";
import type { Chapter, LivingStory } from "../src/chapters";
import { textHash } from "../src/server/archive/files";
import { verify } from "../src/server/chapters/films";
import { movieId } from "../src/server/render/identity";
import {
  ChapterError,
  decideChapter,
  proposeChapter,
  publishedChoices,
  readStory,
  resolveChapter,
} from "../src/server/chapters";

// Synthetic bytes stand in for the renderer's output. Exercise publication
// identities, receipts and disk integrity without reading a media library.
function library() {
  const work = mkdtempSync(join(tmpdir(), "hs-story-"));
  const sql = new DatabaseSync(join(work, "jobs.sqlite"));
  onTestFinished(() => {
    sql.close();
    rmSync(work, { recursive: true, force: true });
  });
  sql.exec(`CREATE TABLE projects(id TEXT PRIMARY KEY,data TEXT);
    CREATE TABLE published_films(project TEXT, rev INTEGER, movie TEXT, data TEXT,
      PRIMARY KEY(project,rev,movie));`);
  const file = (c: Chapter) => join(work, c.projectId, "artifacts", c.movieId);
  function publish(
    title: string,
    revision = 1,
    projectId: string = randomUUID(),
  ) {
    const sha256 = textHash(title),
      renderKey = textHash("plan");
    const id = movieId(renderKey, "libx264", sha256);
    const chapter = { projectId, revision, movieId: id, sha256, title };
    mkdirSync(join(work, projectId, "artifacts"), { recursive: true });
    writeFileSync(file(chapter), title);
    const output = {
      revision,
      id,
      frames: 60,
      receipt: {
        requested: "ffmpeg",
        effective: "ffmpeg",
        version: "1",
        backend: "libx264",
        renderKey,
        mixId: textHash("mix"),
        elapsed: 1,
        fallback: "PRIVATE-PATH",
        final: {
          sha256,
          frames: 60,
          width: 1920,
          height: 1080,
          fps: 30,
          codec: "h264",
          hasAudio: true,
          decoded: true,
          lufs: null,
          peakDbtp: null,
          passed: true,
        },
      },
    };
    const p = {
      id: projectId,
      revision,
      output,
      name: "PRIVATE-NAME",
      run: { id: randomUUID(), status: "succeeded" },
      edl: { revision },
      catalog: { transcript: "PRIVATE-SPEECH" },
    };
    sql
      .prepare("INSERT OR REPLACE INTO projects VALUES(?,?)")
      .run(projectId, JSON.stringify(p));
    sql
      .prepare("INSERT INTO published_films VALUES(?,?,?,?)")
      .run(projectId, revision, id, JSON.stringify(output));
    return chapter;
  }
  const first = publish("A"),
    next = { ...publish("B"), credit: "Primo" },
    projectId = first.projectId,
    start = { projectId, expectedVersion: 0, first, next };
  const decide = (
    story: LivingStory,
    decision: "approve" | "dismiss" = "approve",
  ) =>
    decideChapter(work, {
      projectId,
      expectedVersion: story.version,
      proposalId: story.proposal!.id,
      decision,
    });
  return { work, sql, first, next, projectId, file, start, publish, decide };
}

test("a returned film only offers eligible stories and its reviewed receipt must still match", async () => {
  const { work, sql, first, next, publish, file, start } = library();
  vi.stubEnv("WORKSPACE_ROOT", work);
  vi.resetModules();
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const { destinations, preview } =
    await import("../src/server/functions/chapters.server");
  const source = {
    projectId: next.projectId,
    movieId: next.movieId,
    revision: next.revision,
    sha256: next.sha256,
  };
  expect(() => destinations(source)).toThrow();
  sql
    .prepare(
      "UPDATE projects SET data=json_set(data,'$.familyLocal',json('true')) WHERE id=?",
    )
    .run(next.projectId);
  const competing = publish("Competing");
  const review = await proposeChapter(work, {
    ...start,
    first: competing,
    projectId: competing.projectId,
  });
  const damaged = publish("Damaged");
  sql
    .prepare("UPDATE published_films SET data='{}' WHERE project=?")
    .run(damaged.projectId);
  const editing = publish("Still editing");
  sql
    .prepare(
      "UPDATE projects SET data=json_set(data,'$.revision',2) WHERE id=?",
    )
    .run(editing.projectId);
  const ready = destinations(source);
  expect(ready.map((r) => r.projectId)).toEqual([first.projectId]);
  expect(ready[0].opening).toEqual({
    projectId: first.projectId,
    revision: first.revision,
    movieId: first.movieId,
    sha256: first.sha256,
  });
  expect(JSON.stringify(ready)).not.toMatch(
    /PRIVATE-SPEECH|PRIVATE-PATH|Primo/,
  );
  expect(() => destinations({ ...source, sha256: first.sha256 })).toThrow();
  const selection = (c: Chapter) => ({
    title: c.title,
    projectId: c.projectId,
    revision: c.revision,
    movieId: c.movieId,
    expectedSha256: c.sha256,
  });
  const request = {
    projectId: first.projectId,
    expectedVersion: 0,
    first: selection(first),
    next: selection(next),
  };
  // An MP4 ID alone is insufficient for older publications. The client can
  // narrow the server's lookup, but cannot override its verified receipt.
  await expect(
    preview({
      ...request,
      next: { ...request.next, expectedSha256: first.sha256 },
    }),
  ).rejects.toThrow("exportación cambió");
  writeFileSync(file(next), "replaced");
  await expect(preview(request)).rejects.toThrow("cambió su contenido");
  expect(readStory(work, first.projectId)).toMatchObject({
    version: 0,
    chapters: [],
  });
  expect(readStory(work, competing.projectId).proposal).toEqual(
    review.proposal,
  );
});

test("preview an explicit historical opening and append approved films without changing any project", async () => {
  const { work, sql, first, next, projectId, file, start, publish, decide } =
    library();
  publish("Different render", 1, projectId);
  publish("Later edit", 2, projectId);
  const choices = publishedChoices(work, projectId);
  expect(choices).toHaveLength(3);
  expect(choices[0].revision).toBe(2);
  expect(JSON.stringify(choices)).not.toContain("PRIVATE");
  const snapshot = () => sql.prepare("SELECT * FROM projects").all();
  const before = snapshot();
  expect(readStory(work, projectId)).toEqual({
    projectId,
    version: 0,
    chapters: [],
  });
  const pending = await proposeChapter(work, start);
  expect(pending.chapters).toEqual([]);
  expect(readStory(work, projectId)).toEqual(pending);
  expect(JSON.stringify(pending)).not.toContain("PRIVATE");
  await expect(resolveChapter(work, projectId, 1)).rejects.toThrow(
    ChapterError,
  );
  expect(await resolveChapter(work, projectId, 1, pending.proposal!.id)).toBe(
    file(next),
  );
  expect(await proposeChapter(work, start)).toEqual(pending);
  const approved = await decide(pending);
  expect(approved).toEqual({ projectId, version: 2, chapters: [first, next] });
  expect(await decide(pending)).toEqual(approved);
  await expect(decide(pending, "dismiss")).rejects.toThrow(ChapterError);
  expect(snapshot()).toEqual(before);
  publish("New", 2, next.projectId);
  expect(await resolveChapter(work, projectId, 1)).toBe(file(next));
  const third = publish("C");
  const proposal = await proposeChapter(work, {
    projectId,
    expectedVersion: 2,
    next: third,
  });
  expect(proposal.chapters).toEqual(approved.chapters);
  expect((await decide(proposal)).chapters).toEqual([first, next, third]);
  expect(await resolveChapter(work, projectId, 0)).toBe(file(first));
  await expect(
    resolveChapter(work, projectId, 1, pending.proposal!.id),
  ).rejects.toThrow(ChapterError);
});

test("review pins an older continuation across newer editions of both projects", async () => {
  const { work, first, next, projectId, file, start, publish, decide } =
    library();
  publish("Another export of the same edit", 1, next.projectId);
  publish("Later continuation", 2, next.projectId);
  const draft = await proposeChapter(work, start);
  publish("New opening", 2, projectId);
  publish("Newest continuation", 3, next.projectId);
  expect(await resolveChapter(work, projectId, 1, draft.proposal!.id)).toBe(
    file(next),
  );
  expect((await decide(draft)).chapters).toEqual([first, next]);
  expect(await resolveChapter(work, projectId, 1)).toBe(file(next));
});

test("reject missing media and stale decisions but allow dismissal even after media loss", async () => {
  const { work, first, next, projectId, file, start, publish, decide } =
    library();
  const pending = await proposeChapter(work, start);
  const newer = publish("B2", 2, next.projectId);
  rmSync(file(next));
  await expect(decide(pending)).rejects.toThrow(ChapterError);
  const dismissed = await decide(pending, "dismiss");
  expect(dismissed).toEqual({ projectId, version: 2, chapters: [] });
  expect(await decide(pending, "dismiss")).toEqual(dismissed);
  await expect(proposeChapter(work, start)).rejects.toThrow(ChapterError);
  const retry = await proposeChapter(work, {
    ...start,
    expectedVersion: 2,
    next: newer,
  });
  await expect(decide(pending)).rejects.toThrow(ChapterError);
  expect((await decide(retry)).chapters).toEqual([first, newer]);
});

test("an expired stored review can be dismissed and reviewed again", async () => {
  const { work, sql, projectId, start, decide } = library();
  const original = await proposeChapter(work, start);
  const expiredId = textHash("review created by an older Studio");
  sql
    .prepare(
      "UPDATE chapter_stories SET data=json_set(data,'$.story.proposal.id',?) WHERE project=?",
    )
    .run(expiredId, projectId);
  const expired = readStory(work, projectId);
  await expect(decide(expired)).rejects.toThrow(/vista previa caducó/);
  await expect(decide(original)).rejects.toThrow(ChapterError);
  const dismissed = await decide(expired, "dismiss");
  const fresh = await proposeChapter(work, {
    ...start,
    expectedVersion: dismissed.version,
  });
  expect((await decide(fresh)).chapters).toEqual([start.first, start.next]);
});

test("both pending films must remain verified and local until approval", async () => {
  const { work, sql, next, projectId, file, start, decide } = library();
  const pending = await proposeChapter(work, start);
  const original = sql
    .prepare("SELECT data FROM projects WHERE id=?")
    .get(projectId)!;
  sql.prepare("DELETE FROM projects WHERE id=?").run(projectId);
  await expect(decide(pending)).rejects.toThrow(ChapterError);
  sql.prepare("INSERT INTO projects VALUES(?,?)").run(projectId, original.data);
  writeFileSync(file(next), "X");
  await expect(decide(pending)).rejects.toThrow(ChapterError);
  const outside = join(work, "other");
  writeFileSync(outside, next.title);
  rmSync(file(next));
  symlinkSync(outside, file(next));
  await expect(decide(pending)).rejects.toThrow(ChapterError);
  rmSync(file(next));
  writeFileSync(file(next), next.title);
  sql
    .prepare(
      "UPDATE published_films SET data=json_set(data,'$.receipt.final.decoded',json('false')) WHERE project=?",
    )
    .run(projectId);
  await expect(decide(pending)).rejects.toThrow(ChapterError);
  expect(readStory(work, projectId)).toEqual(pending);
});

test("reject ambiguous, malformed and foreign references without leaking internal details", async () => {
  const { work, first, next, projectId, start } = library();
  for (const invalid of [
    first,
    { ...next, sha256: first.sha256 },
    { ...next, title: " " },
    { ...next, movieId: "../PRIVATE" },
    { ...next, label: "PRIVATE" },
  ]) {
    await expect(
      proposeChapter(work, { ...start, next: invalid }),
    ).rejects.toThrow(ChapterError);
  }
  await expect(
    proposeChapter(work, { ...start, first: undefined }),
  ).rejects.toThrow(ChapterError);
  expect(readStory(work, projectId).version).toBe(0);
  expect(() => readStory(work, projectId)).not.toThrow(/PRIVATE/);
});

test("only one competing preview can win at a version", async () => {
  const { work, start, publish, projectId } = library();
  const results = await Promise.allSettled([
    proposeChapter(work, start),
    proposeChapter(work, { ...start, next: publish("C") }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([
    "fulfilled",
    "rejected",
  ]);
  expect(readStory(work, projectId).version).toBe(1);
});

test("a changed preview cannot approve different credits, even with the original proposal ID", async () => {
  const { work, sql, projectId, start, decide } = library();
  const pending = await proposeChapter(work, start);
  sql
    .prepare(
      "UPDATE chapter_stories SET data=json_set(data,'$.story.proposal.next.credit','OTHER')",
    )
    .run();
  await expect(decide(pending)).rejects.toThrow(ChapterError);
  expect(readStory(work, projectId).chapters).toEqual([]);
  sql
    .prepare(
      "UPDATE chapter_stories SET data=json_set(data,'$.story.private','PRIVATE')",
    )
    .run();
  expect(() => readStory(work, projectId)).toThrow(ChapterError);
  expect(() => readStory(work, projectId)).not.toThrow(/PRIVATE/);
});

test("an interrupted approval can retry, and a replaced approved film cannot play", async () => {
  const { work, sql, projectId, file, first, next, start, decide } = library();
  const pending = await proposeChapter(work, start);
  sql.exec(`CREATE TRIGGER stop BEFORE INSERT ON chapter_stories
    BEGIN SELECT RAISE(ABORT,'PRIVATE'); END`);
  await expect(decide(pending)).rejects.toThrow(ChapterError);
  expect(readStory(work, projectId)).toEqual(pending);
  sql.exec("DROP TRIGGER stop");
  const approved = await decide(pending);
  writeFileSync(file(next), "Different bytes");
  await expect(resolveChapter(work, projectId, 1)).rejects.toThrow(
    ChapterError,
  );
  expect(await resolveChapter(work, projectId, 0)).toBe(file(first));
  expect(await decide(pending)).toEqual(approved);
});

test("withdrawing a selected receipt during media verification invalidates the pending write", async () => {
  const { work, sql, projectId, first, start, publish } = library();
  publish("New opening", 2, projectId);
  const preview = proposeChapter(work, start);
  sql
    .prepare("DELETE FROM published_films WHERE project=? AND movie=?")
    .run(projectId, first.movieId);
  await expect(preview).rejects.toThrow(ChapterError);
  expect(readStory(work, projectId).version).toBe(0);
});

test("a replacement after hashing any chapter invalidates the entire approval", async () => {
  const { work, first, next, file } = library();
  const recheck = await verify(work, [first, next]);
  expect(recheck()).toBe(file(first));
  writeFileSync(file(next), "Different movie");
  expect(recheck).toThrow(ChapterError);
});

test("verified films in an older library remain available without a new render or a publication table", async () => {
  const { work, sql, projectId, first, file, start, publish, decide } =
    library();
  sql.exec(`CREATE TABLE revisions(project TEXT,rev INTEGER,data TEXT,PRIMARY KEY(project,rev));
    INSERT INTO revisions SELECT id, 1, data FROM projects;
    DELETE FROM published_films;`);
  const current = publish("Later edit", 2, projectId);
  sql.exec("DELETE FROM published_films");
  const list = () => publishedChoices(work, projectId).map((f) => f.movieId);
  expect(list()).toEqual([current.movieId, first.movieId]);
  sql.exec("DROP TABLE published_films");
  expect(list()).toEqual([current.movieId, first.movieId]);
  const pending = await proposeChapter(work, start);
  expect((await decide(pending)).chapters).toEqual([first, start.next]);
  expect(await resolveChapter(work, projectId, 0)).toBe(file(first));
  expect(
    sql
      .prepare("SELECT 1 FROM sqlite_schema WHERE name='published_films'")
      .get(),
  ).toBeUndefined();

  rmSync(file(first));
  await expect(resolveChapter(work, projectId, 0)).rejects.toThrow(
    ChapterError,
  );
  sql
    .prepare(
      "UPDATE revisions SET data=json_remove(data,'$.output.receipt') WHERE project=?",
    )
    .run(projectId);
  expect(list()).toEqual([current.movieId]);
});

test("an invalid ledger receipt cannot be overridden by an older snapshot", () => {
  const { work, sql, projectId } = library();
  sql
    .prepare(
      "UPDATE published_films SET data=json_remove(data,'$.receipt') WHERE project=?",
    )
    .run(projectId);
  expect(publishedChoices(work, projectId)).toEqual([]);
});
