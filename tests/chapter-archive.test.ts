import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  linkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { ArchiveStep } from "../src/backup-progress";
import {
  masterId,
  parseManifest,
  payload,
  portableOutput,
} from "../src/server/archive/format";
import type { Chapter } from "../src/chapters";
import type { Project } from "../src/schemas/commands";
import { verifyProject } from "../src/server/archive/restore";
import { sha256, textHash } from "../src/server/archive/files";
import {
  decideChapter,
  proposeChapter,
  publishedChoices,
  readStory,
  resolveChapter,
} from "../src/server/chapters";
import { hash } from "../src/server/editorial/bounds";
import { movieId } from "../src/server/render/identity";

const temp = mkdtempSync(join(tmpdir(), "hs-chapter-archive-"));
const source = join(temp, "library");
const work = join(source, "workspace");
const inputs = join(source, "imports");
const backup = join(temp, "backup");
const text = (dir: string, file: string) =>
  readFileSync(join(dir, file), "utf8");
const project = (c: Chapter) => "projects/" + c.projectId;
const movie = (c: Chapter) =>
  project(c) + "/films/r" + c.revision + "-" + c.movieId;
let chapters: readonly Chapter[];
let current: Project;
let omitted: string;

function cli(...args: string[]) {
  return spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/chapters.ts", ...args],
    {
      encoding: "utf8",
      timeout: 60000,
    },
  );
}
function ff(...args: string[]) {
  execFileSync("ffmpeg", [
    "-nostdin",
    "-v",
    "error",
    "-xerror",
    "-filter_threads",
    "1",
    "-threads",
    "1",
    ...args,
  ]);
}

beforeAll(async () => {
  vi.stubEnv("WORKSPACE_ROOT", work);
  vi.stubEnv("IMPORT_ROOT", inputs);
  vi.stubEnv("MEDIA_CONCURRENCY", "1");
  vi.stubEnv("RENDER_ENGINE", "ffmpeg");
  vi.stubEnv("HS_TEST_ENV", "1");
  vi.stubGlobal("fetch", () => {
    throw Error("Unexpected network request");
  });
  mkdirSync(inputs, { recursive: true });
  ff(
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=320:duration=4",
    "-ac",
    "2",
    join(inputs, "PRIVATE-tone.wav"),
  );
  const db = await import("../src/server/jobs/db");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const render = async (id: string) => {
    await processJob(db.claim(id)!);
    const p = db.get(id);
    expect(p.run.status, p.run.error).toBe("succeeded");
    return p;
  };
  const create = async (name: string, color: string) => {
    mkdirSync(join(inputs, color));
    ff(
      "-f",
      "lavfi",
      "-i",
      "color=c=" + color + ":s=320x180",
      "-frames:v",
      "1",
      "-threads",
      "1",
      join(inputs, color, "PRIVATE-photo.png"),
    );
    const { projectId } = db.command({
      action: "create",
      commandId: color,
      name,
      folderId: hash(color),
      musicId: hash("PRIVATE-tone.wav"),
      photos: true,
      targetFrames: 60,
    });
    return render(projectId);
  };
  const opening = await create("Verano", "teal");
  const second = await create("Otoño", "maroon");
  const pending = await create("PRIVATE-draft", "navy");
  omitted = pending.id;
  const projectId = opening.id;

  // A second publication of v1 with distinct bytes, absent from both the
  // edit snapshot and comparison menu. Rewrap without re-encoding.
  const original = opening.output!;
  const remux = join(temp, "alternative.mp4");
  ff(
    "-i",
    db.artifact(opening, original.id),
    "-c",
    "copy",
    "-metadata",
    "comment=otra edición",
    remux,
  );
  const digest = await sha256(remux);
  const receipt = original.receipt!;
  const id = movieId(receipt.renderKey!, receipt.backend, digest);
  const output = {
    ...original,
    id,
    receipt: { ...receipt, final: { ...receipt.final, sha256: digest } },
  };
  renameSync(remux, db.artifact(opening, id));
  const sql = new DatabaseSync(join(work, "jobs.sqlite"));
  try {
    sql
      .prepare("INSERT INTO published_films VALUES(?,?,?,?)")
      .run(projectId, 1, id, JSON.stringify(output));
    sql.exec(
      "CREATE TABLE grants(name TEXT); INSERT INTO grants VALUES('PRIVATE-grant')",
    );
  } finally {
    sql.close();
  }
  db.command({
    action: "edit",
    projectId,
    commandId: "later",
    expectedRevision: 1,
    cutId: opening.edl!.acts[0][0].cutId,
    change: { op: "shorten", frames: 1 },
  });
  current = await render(projectId);
  expect(current.revision).toBe(2);
  const first = {
    ...publishedChoices(work, projectId).find((f) => f.movieId === id)!,
    title: "El primer viaje",
    credit: "Mar",
  };
  const next = {
    ...publishedChoices(work, second.id)[0],
    title: "La vuelta",
    credit: "Álex",
  };
  const proposal = await proposeChapter(work, {
    projectId,
    first,
    next,
    expectedVersion: 0,
  });
  const empty = join(temp, "unapproved");
  const premature = cli("export", projectId, empty);
  expect(premature.stderr).toContain("aprobada");
  expect(existsSync(empty)).toBe(false);
  const approved = await decideChapter(work, {
    projectId,
    expectedVersion: proposal.version,
    proposalId: proposal.proposal!.id,
    decision: "approve",
  });
  chapters = approved.chapters;
  await proposeChapter(work, {
    projectId,
    expectedVersion: approved.version,
    next: {
      ...publishedChoices(work, pending.id)[0],
      title: "PRIVATE-title",
      credit: "PRIVATE-credit",
    },
  });
  db.command({
    action: "restoreVersion",
    projectId,
    expectedRevision: 2,
    revision: 1,
    commandId: "PRIVATE-edit",
  });
  writeFileSync(join(work, "private-years.sqlite"), "PRIVATE-notes");
  // A compact story can be saved with the original imports disconnected.
  renameSync(inputs, inputs + "-offline");
  const result = cli("export", projectId, backup);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("sin cifrar");
  expect(result.stdout).toContain("la música y las voces");
  expect(result.stdout.match(/^(Copiando|Verificando) capítulo .+$/gm)).toEqual(
    [
      "Copiando capítulo 1 de 2…",
      "Copiando capítulo 2 de 2…",
      "Verificando capítulo 1 de 2…",
      "Verificando capítulo 2 de 2…",
    ],
  );
  expect(result.stdout).not.toContain("PRIVATE");
  expect(result.stdout).not.toContain(first.title);
  expect(readStory(work, projectId).proposal?.next.title).toBe("PRIVATE-title");
  renameSync(source, source + "-offline");
}, 120000);

afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(temp, { recursive: true, force: true });
});

test("only credited approved chapters play, each with an independent compact v1 backup", async () => {
  const check = cli("verify", backup);
  expect(check.status, check.stderr).toBe(0);
  expect(existsSync(source)).toBe(false);
  expect(JSON.parse(text(backup, "story.json")).chapters).toEqual(chapters);
  expect(text(backup, "HISTORIA.m3u").trim().split("\n")).toEqual(
    chapters.map(movie),
  );
  const command =
    process.platform === "darwin" ? ["shasum", "-a", "256"] : ["sha256sum"];
  for (const cwd of [backup, ...chapters.map((c) => join(backup, project(c)))])
    execFileSync(command[0], [...command.slice(1), "-c", "SHA256SUMS"], {
      cwd,
    });
  const guide = text(backup, "RECUPERAR.txt");
  for (const c of chapters) {
    expect(guide).toContain(c.title);
    expect(guide).toContain(c.credit);
    expect(guide).toContain(movie(c));
    expect(await sha256(join(backup, movie(c)))).toBe(c.sha256);
    const dir = join(backup, project(c));
    expect((await verifyProject(dir)).notes).toBe(0);
    expect(JSON.parse(text(dir, "project.json"))).toMatchObject({
      originals: null,
      includeTranscripts: false,
    });
  }
  expect(readdirSync(join(backup, "projects")).sort()).toEqual(
    chapters.map((c) => c.projectId).sort(),
  );
  for (const file of readdirSync(backup, {
    recursive: true,
    encoding: "utf8",
  })) {
    if (file.endsWith(".json") || file.endsWith(".txt")) {
      const content = text(backup, file);
      for (const hidden of ["PRIVATE", omitted, "proposal", "consent", temp])
        expect(content).not.toContain(hidden);
    }
  }
});

test("recover the chosen editions offline, append a film and make another independent copy", async () => {
  const recovered = join(temp, "recovered");
  const result = cli("restore", backup, recovered);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("Sin permisos");
  expect(existsSync(source)).toBe(false);

  vi.stubEnv("WORKSPACE_ROOT", join(recovered, "workspace"));
  vi.stubEnv("IMPORT_ROOT", join(recovered, "imports"));
  vi.resetModules();
  const db = await import("../src/server/jobs/db");
  const projectId = db.projects().find((p) => p.revision === 2)!.id;
  expect(result.stdout).toContain(projectId);
  const restored = readStory(db.root, projectId);
  const ids = restored.chapters.map((c) => c.projectId);
  expect(
    db
      .projects()
      .map((p) => p.id)
      .sort(),
  ).toEqual([...ids].sort());
  expect(restored).toEqual({
    projectId,
    version: 2,
    chapters: chapters.map((c, i) => ({ ...c, projectId: ids[i] })),
  });
  expect(db.get(projectId).output).toMatchObject({ id: current.output!.id });
  expect(db.get(projectId).output!.id).not.toBe(chapters[0].movieId);
  expect(db.editVersions(projectId, 2).map((e) => e.revision)).toEqual([1]);
  expect(publishedChoices(db.root, projectId)).toHaveLength(3);
  expect(existsSync(join(db.root, "private-years.sqlite"))).toBe(false);
  const sql = new DatabaseSync(join(db.root, "jobs.sqlite"), {
    readOnly: true,
  });
  try {
    expect(
      sql.prepare("SELECT 1 FROM sqlite_schema WHERE name='grants'").get(),
    ).toBeUndefined();
    expect(sql.prepare("SELECT 1 FROM commands").get()).toBeUndefined();
    const row = sql.prepare("SELECT data FROM chapter_stories").get()!;
    expect(JSON.parse(String(row.data))).toEqual({
      format: 1,
      story: restored,
    });
  } finally {
    sql.close();
  }
  const tracks = new Set<string>();
  for (const [i, id] of ids.entries()) {
    expect(chapters.map((c) => c.projectId)).not.toContain(id);
    const local = db.get(id);
    expect(local).toMatchObject({
      mode: "manual",
      consent: false,
      limitedUse: false,
    });
    expect(local.proposal).toBeUndefined();
    const track = db.sourceTrack(local.musicId)!;
    tracks.add(track);
    expect(await sha256(track)).toBe(local.grid!.musicHash.split(".")[0]);
    const path = await resolveChapter(db.root, projectId, i);
    expect(path).toBe(db.artifact(local, chapters[i].movieId));
    expect(await sha256(path)).toBe(chapters[i].sha256);
    ff("-i", path, "-map", "0:v", "-map", "0:a", "-f", "null", "-");
  }
  expect(tracks.size).toBe(2);

  // Use another independent project, recovered with the existing single-film
  // workflow. Its current export is distinct from the approved opening.
  const { duplicateProject } = await import("../src/server/archive/restore");
  const first = join(backup, project(chapters[0]));
  const extra = await duplicateProject(
    first,
    textHash(text(first, "project.json")),
  );
  const next = { ...publishedChoices(db.root, extra)[0], title: "El regreso" };
  const draft = await proposeChapter(db.root, {
    projectId,
    expectedVersion: restored.version,
    next,
  });
  const approved = await decideChapter(db.root, {
    projectId,
    expectedVersion: draft.version,
    decision: "approve",
    proposalId: draft.proposal!.id,
  });
  expect(approved.chapters).toEqual([...restored.chapters, next]);
  // A concurrent approval must not publish an out-of-date sequence.
  const { exportStory } = await import("../src/server/chapters/backup");
  const stale = join(temp, "stale");
  const roots = { work: db.root, inputs: db.imports };
  const changed = /La historia cambió.*antes de guardar/;
  await expect(
    exportStory(projectId, stale, roots, undefined, {
      expectedVersion: restored.version,
    }),
  ).rejects.toThrow(changed);
  expect(existsSync(stale)).toBe(false);
  const alias = join(temp, "imports-alias");
  symlinkSync(db.imports, alias, "dir");
  await expect(
    exportStory(projectId, join(alias, "misplaced"), roots),
  ).rejects.toThrow(/fuera/);
  const writer = new DatabaseSync(join(db.root, "jobs.sqlite"));
  const update = writer.prepare(
    "UPDATE chapter_stories SET data=? WHERE project=?",
  );
  const saved = writer
    .prepare("SELECT data FROM chapter_stories WHERE project=?")
    .get(projectId)!;
  try {
    update.run(JSON.stringify({ format: 1, story: restored }), projectId);
    await expect(
      exportStory(projectId, stale, roots, (stage, position) => {
        if (stage === "Verificando" && position === 2)
          update.run(saved.data, projectId);
      }),
    ).rejects.toThrow(/historia cambió/);
    expect(existsSync(stale)).toBe(false);
    // A new preview and dismissal can advance the version with identical chapters.
    await expect(
      exportStory(
        projectId,
        stale,
        roots,
        (stage, position) => {
          if (stage === "Verificando" && position === 2)
            update.run(
              JSON.stringify({
                format: 1,
                story: { ...approved, version: approved.version + 2 },
              }),
              projectId,
            );
        },
        { expectedVersion: approved.version },
      ),
    ).rejects.toThrow(changed);
    expect(existsSync(stale)).toBe(false);
  } finally {
    update.run(saved.data, projectId);
    writer.close();
  }
  const another = join(temp, "new-backup");
  const exported = cli("export", projectId, another);
  expect(exported.status, exported.stderr).toBe(0);
  expect(JSON.parse(text(another, "story.json")).chapters).toEqual(
    approved.chapters,
  );
  expect(JSON.parse(text(backup, "story.json")).chapters).toEqual(chapters);
  const { duplicateStory, inspectStory } =
    await import("../src/server/chapters/backup");
  const recoveredAgain = await duplicateStory(
    another,
    (await inspectStory(another)).digest,
  );
  const copied = readStory(db.root, recoveredAgain.projectId);
  expect(copied.chapters).toHaveLength(3);
  const credits = ({ projectId: _, ...chapter }: Chapter) => chapter;
  expect(copied.chapters.slice(0, 2).map(credits)).toEqual(
    chapters.map(credits),
  );
  expect(copied.chapters.map(credits)).toEqual(approved.chapters.map(credits));
  if (process.env.HEIRLOOM_CHAPTER_PROOF) {
    const proof = process.env.HEIRLOOM_CHAPTER_PROOF;
    mkdirSync(proof, { mode: 0o700 });
    for (const [name, dir] of [
      ["approved", backup],
      ["extended", another],
    ])
      cpSync(dir, join(proof, name), {
        recursive: true,
        errorOnExist: true,
        force: false,
      });
  }
});

test("reject altered metadata and mismatched editions even with regenerated checksums", async () => {
  const { verifyStory } = await import("../src/server/chapters/backup");
  const bad = join(temp, "PRIVATE-metadata");
  cpSync(backup, bad, { recursive: true });
  function rewrite(file: string, data: string, dir = bad) {
    writeFileSync(join(dir, file), data);
    const lines = text(dir, "SHA256SUMS").split("\n");
    const updated = lines.map((line) =>
      line.slice(66) === file ? textHash(data) + "  " + file : line,
    );
    writeFileSync(join(dir, "SHA256SUMS"), updated.join("\n"));
  }
  const original = JSON.parse(text(backup, "story.json"));
  for (const invalid of [
    { ...original, proposal: "PRIVATE" },
    { ...original, chapters: [chapters[0]] },
    { ...original, chapters: [chapters[0], chapters[0]] },
    {
      ...original,
      chapters: [
        { ...chapters[0], credit: " ", permissions: true },
        chapters[1],
      ],
    },
    {
      ...original,
      chapters: [{ ...chapters[0], projectId: "../PRIVATE" }, chapters[1]],
    },
    {
      ...original,
      chapters: [
        { ...chapters[0], sha256: current.output!.receipt!.final.sha256 },
        chapters[1],
      ],
    },
  ]) {
    rewrite("story.json", JSON.stringify(invalid));
    await expect(verifyStory(bad)).rejects.toThrow();
  }
  const failed = cli("restore", bad, join(temp, "wrong-cut"));
  expect(failed.status).toBe(1);
  expect(failed.stderr).toContain("capítulo aprobado");
  expect(failed.stderr).not.toContain("PRIVATE");
  expect(existsSync(join(temp, "wrong-cut"))).toBe(false);
  rewrite("story.json", text(backup, "story.json"));
  rewrite("HISTORIA.m3u", chapters.map(movie).reverse().join("\n") + "\n");
  await expect(verifyStory(bad)).rejects.toThrow(/lista de reproducción/);
  rewrite("HISTORIA.m3u", text(backup, "HISTORIA.m3u"));
  const nested = join(bad, project(chapters[0]));
  rewrite("RECUPERAR.txt", "PRIVATE", nested);
  await expect(verifyProject(nested)).resolves.toMatchObject({ revisions: 2 });
  await expect(verifyStory(bad)).rejects.toThrow(/índice de huellas/);
  const nestedIndex = project(chapters[0]) + "/SHA256SUMS";
  const manifest = JSON.parse(text(nested, "project.json"));
  rewrite(
    "project.json",
    JSON.stringify({ ...manifest, includeTranscripts: true }),
    nested,
  );
  rewrite(nestedIndex, text(bad, nestedIndex));
  await expect(verifyStory(bad)).rejects.toThrow(/datos privados/);
  const photo = manifest.revisions[0].catalog.clips.find(
    (c: { photo?: boolean }) => c.photo,
  );
  rewrite(
    "project.json",
    JSON.stringify({
      ...manifest,
      familyLocal: true,
      photoAccounts: [
        {
          id: "7".repeat(64),
          sourceHash: photo.sourceHash,
          withdrawn: true,
        },
      ],
    }),
    nested,
  );
  rewrite(nestedIndex, text(bad, nestedIndex));
  await expect(verifyProject(nested)).resolves.toMatchObject({
    photoAccounts: { active: 0, withdrawn: 1 },
  });
  await expect(verifyStory(bad)).rejects.toThrow(/datos privados/);
});

test.each([
  "first chapter film",
  "first chapter guide",
  "first chapter index",
  "story playlist",
])("story verification rejects a late change to the %s", async (changed) => {
  const { verifyStory } = await import("../src/server/chapters/backup");
  const dir = mkdtempSync(join(temp, "verify-changing-"));
  try {
    cpSync(backup, dir, { recursive: true });
    const first = chapters[0];
    const files: Record<string, string> = {
      "first chapter film": movie(first),
      "first chapter guide": project(first) + "/RECUPERAR.txt",
      "first chapter index": project(first) + "/SHA256SUMS",
      "story playlist": "HISTORIA.m3u",
    };
    let edited = false;
    await expect(
      verifyStory(dir, (_, position) => {
        if (position !== 2) return;
        writeFileSync(join(dir, files[changed]), "cambió");
        edited = true;
      }),
    ).rejects.toThrow();
    expect(edited).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a damaged last chapter leaves no partial library and never overwrites a destination", async () => {
  const { verifyStory } = await import("../src/server/chapters/backup");
  const dest = join(temp, "partial");
  const copy = join(temp, "damaged");
  cpSync(backup, copy, { recursive: true });
  const last = chapters[1];
  const path = join(copy, movie(last));
  writeFileSync(path, "PRIVATE");
  await expect(verifyStory(copy)).rejects.toThrow(/huella/);
  const failed = cli("restore", copy, dest);
  expect(failed.status).toBe(1);
  expect(failed.stdout).toContain("Recuperando capítulo 2 de 2");
  expect(failed.stderr).toContain("huella");
  expect(existsSync(dest)).toBe(false);
  expect(readdirSync(temp).filter((n) => n.startsWith(".heirloom-"))).toEqual(
    [],
  );
  const folder = join(copy, project(last));
  rmSync(folder, { recursive: true });
  symlinkSync(join(backup, project(last)), folder, "dir");
  await expect(verifyStory(copy)).rejects.toThrow(/enlaces/);
  writeFileSync(join(copy, "EN-PROCESO.txt"), "");
  await expect(verifyStory(copy)).rejects.toThrow(/terminado/);
  mkdirSync(dest);
  writeFileSync(join(dest, "keep"), "safe");
  expect(cli("restore", backup, dest).status).toBe(1);
  expect(text(dest, "keep")).toBe("safe");
  expect(cli("restore", backup, join(backup, "inside")).status).toBe(1);
  expect(existsSync(join(backup, "inside"))).toBe(false);
});

test("a same-version re-export can fail or be cancelled without losing the last editable chapter", async () => {
  const { db, api } = await activeLibrary("re-export");
  const { projectId } = await api.duplicateStory(
    backup,
    (await api.inspectStory(backup)).digest,
  );
  const story = readStory(db.root, projectId);
  const roots = { work: db.root, inputs: db.imports };
  const dest = join(temp, "after-re-export");
  const versions = story.chapters.map((c) => db.get(c.projectId));
  for (const [i, p] of versions.entries()) {
    const target = { projectId: p.id, expectedRevision: p.revision };
    const queued = db.command({
      ...target,
      action: "render",
      commandId: "again-" + i,
    });
    await expect(api.exportStory(projectId, dest, roots)).rejects.toThrow(
      /terminada/,
    );
    if (i === 0) {
      const job = db.claim(p.id)!;
      expect(db.update(job, undefined, true)).toBe(true);
      job.run.error = "PRIVATE-failed";
      expect(db.update(job, "failed")).toBe(true);
    } else {
      db.command({
        ...target,
        action: "cancel",
        runId: queued.runId,
        commandId: "cancel-again",
      });
    }
  }
  const before = db.projects();
  expect(await api.exportStory(projectId, dest, roots)).toBe(2);
  expect(db.projects()).toEqual(before);
  for (const [i, pin] of story.chapters.entries()) {
    expect(await sha256(join(dest, movie(pin)))).toBe(pin.sha256);
    const data = text(dest, project(pin) + "/project.json");
    expect(data).not.toContain("PRIVATE-failed");
    const last = JSON.parse(data).revisions.at(-1);
    expect(last.edl).toEqual(versions[i].edl);
    expect(last.output.id).toEqual(versions[i].output!.id);
  }
});

test("failed and cancelled newer edits leave the last complete projects available for the approved story", async () => {
  const restored = join(temp, "prior-success");
  const result = cli("restore", backup, restored);
  expect(result.status, result.stderr).toBe(0);
  vi.stubEnv("WORKSPACE_ROOT", join(restored, "workspace"));
  vi.stubEnv("IMPORT_ROOT", join(restored, "imports"));
  vi.resetModules();
  const db = await import("../src/server/jobs/db");
  const { exportStory } = await import("../src/server/chapters/backup");
  const { exportProject } = await import("../src/server/archive/export");
  const roots = { work: db.root, inputs: db.imports };
  const projectId = db.projects().find((p) => p.revision === 2)!.id;
  const pins = readStory(db.root, projectId).chapters;
  const dest = join(temp, "approved-before-failure");
  for (const [i, pin] of pins.entries()) {
    const p = db.get(pin.projectId);
    const queued = db.command({
      action: "edit",
      projectId: p.id,
      expectedRevision: p.revision,
      commandId: "edit-" + i,
      cutId: p.edl!.acts[0][0].cutId,
      change: { op: "shorten", frames: 1 },
    });
    await expect(exportStory(projectId, dest, roots)).rejects.toThrow(
      /terminada/,
    );
    if (i === 0) {
      const job = db.claim(p.id)!;
      job.run.error = "PRIVATE-failed";
      expect(db.update(job, "failed")).toBe(true);
    } else {
      db.command({
        action: "cancel",
        projectId: p.id,
        expectedRevision: queued.revision,
        runId: queued.runId,
        commandId: "cancel",
      });
    }
    await expect(
      exportProject(p.id, dest, {
        ...roots,
        originals: false,
        transcripts: false,
      }),
    ).rejects.toThrow(/terminada/);
  }
  const before = db.projects();
  expect(await exportStory(projectId, dest, roots)).toBe(2);
  expect(db.projects()).toEqual(before);
  for (const [i, pin] of pins.entries()) {
    expect(await sha256(join(dest, movie(pin)))).toBe(chapters[i].sha256);
    const json = text(dest, project(pin) + "/project.json");
    expect(json).not.toContain("PRIVATE");
    expect(JSON.parse(json).revisions.at(-1).edl.revision).toBe(
      i === 0 ? 2 : 1,
    );
  }
  const fresh = join(temp, "complete-only");
  const recovery = cli("restore", dest, fresh);
  expect(recovery.status, recovery.stderr).toBe(0);
  const sql = new DatabaseSync(join(fresh, "workspace", "jobs.sqlite"), {
    readOnly: true,
  });
  try {
    const saved = sql
      .prepare("SELECT data FROM projects")
      .all()
      .map((row) => JSON.parse(String(row.data)));
    expect(saved.map((p) => p.revision).sort()).toEqual([1, 2]);
    expect(
      saved.every((p) => p.run.status === "succeeded" && !p.proposal),
    ).toBe(true);
  } finally {
    sql.close();
  }
  const unavailable = join(temp, "missing-pin");
  rmSync(db.artifact(db.get(projectId), pins[0].movieId));
  await expect(exportStory(projectId, unavailable, roots)).rejects.toThrow();
  expect(existsSync(unavailable)).toBe(false);
});

test("recovery guide keeps both library roots selected for the next shell export", () => {
  const guide = text(backup, "RECUPERAR.txt");
  const recovered = join(temp, "recovered library");
  const another = join(temp, "recovered copy");
  expect(guide).toContain("Ctrl+C");
  expect(guide).toContain(
    "Mis proyectos → Recuperar una copia → Copia guardada → Recuperar como historia nueva → Ver historia recuperada",
  );
  const commands = [
    'export WORKSPACE_ROOT="/ruta/recuperacion-nueva/workspace"',
    'export IMPORT_ROOT="/ruta/recuperacion-nueva/imports"',
    'pnpm chapters export ID_NUEVO "/ruta/copia-nueva"',
    'pnpm chapters verify "/ruta/copia-nueva"',
  ];
  for (const line of commands) expect(guide).toContain(line);
  const result = cli("restore", backup, recovered);
  expect(result.status, result.stderr).toBe(0);
  const id = result.stdout.match(/Proyecto de apertura · ([a-f0-9-]{36})/)![1];
  const script = commands
    .join("\n")
    .replaceAll("/ruta/recuperacion-nueva", "$1")
    .replaceAll("/ruta/copia-nueva", "$2")
    .replace("ID_NUEVO", '"$3"');
  const shell = spawnSync(
    "sh",
    ["-ec", script, "verify", recovered, another, id],
    {
      encoding: "utf8",
      timeout: 60000,
      env: { ...process.env, WORKSPACE_ROOT: work, IMPORT_ROOT: inputs },
    },
  );
  expect(shell.status, shell.stderr).toBe(0);
  expect(shell.stdout).toContain("2 capítulos aprobados");
  expect(JSON.parse(text(another, "story.json")).chapters[0].projectId).toBe(
    id,
  );
  expect(existsSync(source)).toBe(false);
});

async function activeLibrary(name: string) {
  const active = join(temp, name);
  cpSync(source + "-offline", active, { recursive: true });
  const liveWork = join(active, "workspace");
  const liveInputs = join(active, "imports");
  renameSync(liveInputs + "-offline", liveInputs);
  vi.stubEnv("WORKSPACE_ROOT", liveWork);
  vi.stubEnv("IMPORT_ROOT", liveInputs);
  vi.resetModules();
  const db = await import("../src/server/jobs/db");
  const api = await import("../src/server/chapters/backup");
  return { db, api };
}

test.each(["failed", "cancelled"] as const)(
  "a %s attempt can only rescue the displayed film and its complete editing history",
  async (status) => {
    const { db } = await activeLibrary("last-verified-" + status);
    const { exportProject } = await import("../src/server/archive/export");
    const { saveBackup, backupSummary, recoverBackup } =
      await import("../src/server/functions/backup.server");
    const drive = join(temp, "rescue-" + status);
    mkdirSync(drive);
    vi.stubEnv("HEIRLOOM_BACKUP_ROOT", drive);
    const p = db.get(current.id);
    const output = p.output!;
    const queued = db.command({
      projectId: p.id,
      expectedRevision: p.revision,
      commandId: "interrupted",
      action: status === "failed" ? "ingest" : "index",
    });
    const pin = {
      liveRevision: queued.revision,
      runId: queued.runId,
      outputRevision: output.revision,
      outputId: output.id,
      sha256: output.receipt!.final.sha256,
    };
    const opts = {
      work: db.root,
      inputs: db.imports,
      transcripts: false,
      originals: false,
    };
    const target = join(temp, "incomplete-" + status);
    const rescue = (lastVerified = pin) =>
      exportProject(p.id, target, { ...opts, lastVerified });
    await expect(rescue()).rejects.toThrow(/edición cambió/);
    const job = db.claim(p.id)!;
    await expect(rescue()).rejects.toThrow(/edición cambió/);
    if (status === "failed") {
      job.run.error = "PRIVATE-failure";
      job.name = "PRIVATE-failed-name";
      job.usage = [
        {
          stage: "vision",
          model: "PRIVATE-provider",
          input: 1,
          output: 2,
          cost: null,
        },
      ];
      expect(db.update(job, "failed")).toBe(true);
    } else {
      db.command({
        projectId: p.id,
        action: "cancel",
        expectedRevision: queued.revision,
        runId: queued.runId,
        commandId: "stop",
      });
    }
    const stopped = db.get(p.id);
    const older = chapters.find((c) => c.projectId === p.id)!;
    const inventory = new DatabaseSync(join(db.root, "jobs.sqlite"));
    let expectedFilms: ReturnType<typeof portableOutput>[];
    try {
      expectedFilms = inventory
        .prepare("SELECT data FROM published_films WHERE project=?")
        .all(p.id)
        .map((row) => portableOutput(JSON.parse(String(row.data))));
      const alternate = JSON.stringify(
        expectedFilms.find((film) => film.id === older.movieId)!,
      );
      if (status === "failed") {
        // A pre-ledger recovery retained this second v1 film only in its v1 archive.
        inventory
          .prepare(
            "UPDATE revisions SET data=json_set(data,'$.archive.films',json_array(json(?))) WHERE project=? AND rev=?",
          )
          .run(alternate, p.id, older.revision);
        inventory
          .prepare(
            "DELETE FROM published_films WHERE project=? AND rev=? AND movie=?",
          )
          .run(p.id, older.revision, older.movieId);
      }
      // A later comparison entry cannot replace the ledger or older checkpoint.
      inventory
        .prepare(
          "UPDATE revisions SET data=json_set(data,'$.history',json_array(json_set(json(?),'$.receipt.final.sha256',?))) WHERE project=? AND rev=?",
        )
        .run(alternate, "b".repeat(64), p.id, output.revision);
    } finally {
      inventory.close();
    }
    const choices = publishedChoices(db.root, p.id);
    expect(
      choices.filter((film) => film.revision === older.revision),
    ).toHaveLength(2);
    const library = db.projects();
    expect(stopped.run.status).toBe(status);
    expect(stopped.revision).toBe(p.revision + (status === "failed" ? 1 : 0));
    await expect(exportProject(p.id, target, opts)).rejects.toThrow(
      /terminada/,
    );
    for (const change of [
      { runId: p.run.id },
      { liveRevision: pin.liveRevision + 1 },
      { outputRevision: 1 },
      { outputId: "a".repeat(64) + ".mp4" },
      { sha256: "b".repeat(64) },
    ])
      await expect(rescue({ ...pin, ...change })).rejects.toThrow(
        /edición cambió/,
      );
    expect(existsSync(target)).toBe(false);

    await expect(
      exportProject(p.id, target, { ...opts, lastVerified: pin, notes: true }),
    ).rejects.toThrow(/solo el material de edición/);
    await expect(
      exportProject(p.id, target, {
        ...opts,
        lastVerified: pin,
        photoAccounts: true,
      }),
    ).rejects.toThrow(/solo el material de edición/);
    const created = await saveBackup({ projectId: p.id, lastVerified: pin });
    if (!("folder" in created)) throw Error(created.error);
    expect(created.folder).toContain("-v" + p.revision + "-");
    expect(db.projects()).toEqual(library);
    const path = join(drive, created.folder);
    const json = text(path, "project.json");
    expect(json).not.toContain("PRIVATE");
    const manifest = parseManifest(json);
    expect(manifest.name).toBe(p.name);
    expect(manifest.originals).toBeNull();
    expect(manifest.includeTranscripts).toBe(false);
    expect(manifest.captionRevisions).toEqual([]);
    expect(manifest.notes).toBeUndefined();
    expect(manifest.contributions).toBeUndefined();
    expect(manifest.photoAccounts).toBeUndefined();
    expect(manifest.revisions.map((r) => r.edl.revision)).toEqual([1, 2]);
    expect(manifest.revisions.at(-1)!.edl.acts).toEqual(p.edl!.acts);
    const archivedFilms = [
      ...manifest.revisions.map((r) => r.output),
      ...manifest.playbackHistory,
    ];
    for (const film of expectedFilms)
      expect(archivedFilms).toContainEqual(film);
    const film = join(path, "films/r" + output.revision + "-" + output.id);
    expect(await sha256(film)).toBe(pin.sha256);
    ff("-i", film, "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-");
    const result = await recoverBackup(
      created.folder,
      (await backupSummary(created.folder)).digest,
    );
    if (!("projectId" in result) || !result.projectId)
      throw Error("Recovery failed");
    expect(result.projectId).not.toBe(p.id);
    expect(db.get(result.projectId)).toMatchObject({
      name: p.name + " · Recuperada",
      revision: p.revision,
      run: { status: "succeeded" },
      output: { id: output.id },
      consent: false,
      limitedUse: false,
    });
    expect(db.get(p.id)).toEqual(stopped);
    const recovered = db.get(result.projectId);
    for (const film of expectedFilms)
      expect(recovered.archive!.films).toContainEqual(film);
    expect(publishedChoices(db.root, recovered.id)).toEqual(
      choices.map((film) => ({ ...film, projectId: recovered.id })),
    );
    for (const film of choices)
      expect(await sha256(db.artifact(recovered, film.movieId))).toBe(
        film.sha256,
      );

    // The current film, a historical publication and the editing masters
    // all belong to this archive. A partial archive cannot earn a receipt.
    for (const artifact of [
      output.id,
      older.movieId,
      masterId(manifest.revisions[0].catalog.clips[0]),
    ]) {
      const file = db.artifact(p, artifact);
      renameSync(file, file + ".good");
      await expect(rescue()).rejects.toThrow();
      expect(existsSync(target)).toBe(false);
      writeFileSync(file, "damaged");
      await expect(rescue()).rejects.toThrow();
      expect(existsSync(target)).toBe(false);
      renameSync(file + ".good", file);
    }
    const sql = new DatabaseSync(join(db.root, "jobs.sqlite"));
    try {
      // Another valid publication inside a ledger row cannot stand in for its key.
      const other = expectedFilms.find((film) => film.id === older.movieId)!;
      const replaceCurrent = sql.prepare(
        "UPDATE published_films SET data=? WHERE project=? AND rev=? AND movie=?",
      );
      replaceCurrent.run(
        JSON.stringify(other),
        p.id,
        output.revision,
        output.id,
      );
      await expect(rescue()).rejects.toThrow(/registro de la publicación/);
      expect(existsSync(target)).toBe(false);
      const conflicting = structuredClone(output);
      delete conflicting.receipt!.renderKey;
      conflicting.receipt!.final = {
        ...conflicting.receipt!.final,
        sha256: "a".repeat(64),
      };
      replaceCurrent.run(
        JSON.stringify(conflicting),
        p.id,
        output.revision,
        output.id,
      );
      await expect(rescue()).rejects.toThrow(/edición cambió/);
      expect(existsSync(target)).toBe(false);
      replaceCurrent.run(
        JSON.stringify(output),
        p.id,
        output.revision,
        output.id,
      );
      // The displayed receipt alone cannot vouch for a different saved edit.
      sql
        .prepare(
          "UPDATE revisions SET data=json_set(data, '$.output.receipt.final.sha256', ?) WHERE project=? AND rev=?",
        )
        .run("c".repeat(64), p.id, output.revision);
      await expect(rescue()).rejects.toThrow(/edición cambió/);
      sql
        .prepare("DELETE FROM revisions WHERE project=? AND rev=?")
        .run(p.id, output.revision);
      await expect(rescue()).rejects.toThrow(/Falta una edición terminada/);
      expect(existsSync(target)).toBe(false);
    } finally {
      sql.close();
    }
  },
);

test("rescue only the latest verified edition when earlier films and masters are offline", async () => {
  const { db } = await activeLibrary("one-edition");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const { saveBackup, backupSummary, recoverBackup } =
    await import("../src/server/functions/backup.server");
  const { exportProject } = await import("../src/server/archive/export");
  const drive = join(temp, "edition-backups");
  mkdirSync(drive);
  vi.stubEnv("HEIRLOOM_BACKUP_ROOT", drive);

  // Reimport different photos. The previous edit has a real master that the
  // latest catalog (including its unused takes) no longer needs.
  const before = db.get(current.id);
  for (const color of ["maroon", "navy"]) {
    copyFileSync(
      join(db.imports, color, "PRIVATE-photo.png"),
      join(
        db.imports,
        "teal",
        color === "maroon" ? "PRIVATE-photo.png" : "extra.png",
      ),
    );
  }
  db.command({
    action: "ingest",
    projectId: before.id,
    expectedRevision: before.revision,
    commandId: "replace-photos",
  });
  await processJob(db.claim(before.id)!);
  const first = db.get(before.id);
  expect(first.run.status, first.run.error).toBe("succeeded");
  const revision = first.revision;
  expect(revision).toBe(before.revision + 1);
  expect(first.catalog!.clips).toHaveLength(2);
  const oldMaster = masterId(before.catalog!.clips[0]);
  expect(first.catalog!.clips.map(masterId)).not.toContain(oldMaster);

  // Publish different bytes through the normal successful checkpoint boundary,
  // without bumping the revision. A subsequent cancellation keeps this edit.
  db.command({
    action: "render",
    projectId: first.id,
    expectedRevision: revision,
    commandId: "another-export",
  });
  const republished = db.claim(first.id)!;
  const initialFilm = first.output!;
  const receipt = initialFilm.receipt!;
  const alternate = join(temp, "same-revision.mp4");
  ff(
    "-i",
    db.artifact(first, initialFilm.id),
    "-c",
    "copy",
    "-metadata",
    "comment=otra exportación",
    alternate,
  );
  const digest = await sha256(alternate);
  const id = movieId(receipt.renderKey!, receipt.backend, digest);
  expect(id).not.toBe(initialFilm.id);
  renameSync(alternate, db.artifact(first, id));
  republished.output = {
    ...initialFilm,
    id,
    receipt: { ...receipt, final: { ...receipt.final, sha256: digest } },
  };
  republished.history = [initialFilm, ...(first.history ?? [])];
  expect(db.update(republished, "succeeded")).toBe(true);
  const complete = db.get(first.id);
  const run = db.command({
    action: "render",
    projectId: first.id,
    expectedRevision: revision,
    commandId: "stopped-export",
  });
  db.command({
    action: "cancel",
    projectId: first.id,
    expectedRevision: revision,
    runId: run.runId,
    commandId: "stop-export",
  });
  const stopped = db.get(first.id);
  expect(stopped.run.status).toBe("cancelled");
  const pin = {
    runId: run.runId,
    liveRevision: revision,
    outputRevision: revision,
    outputId: id,
    sha256: digest,
  };
  const edition = { ...pin, scope: "edition" as const };
  const target = join(temp, "unsealed-one-edition");
  const attempt = (lastVerified = edition) =>
    exportProject(first.id, target, {
      lastVerified,
      work: db.root,
      inputs: db.imports,
      originals: false,
      transcripts: false,
    });
  for (const name of [before.output!.id, oldMaster, initialFilm.id])
    rmSync(db.artifact(first, name));
  const full = await saveBackup({ projectId: first.id, lastVerified: pin });
  expect(full).toHaveProperty("error");
  expect(readdirSync(drive)).toEqual([]);
  const created = await saveBackup({
    projectId: first.id,
    lastVerified: edition,
  });
  if (!("folder" in created)) throw Error(created.error);
  expect(created.revisions).toBe(1);
  const path = join(drive, created.folder);
  const manifest = parseManifest(text(path, "project.json"));
  expect(manifest.revisions.map((r) => r.edl.revision)).toEqual([revision]);
  expect(manifest.revisions[0].edl.acts).toEqual(complete.edl!.acts);
  expect(manifest.revisions[0].catalog.clips.map(masterId)).toEqual(
    first.catalog!.clips.map(masterId),
  );
  expect(manifest.revisions[0].output).toEqual(portableOutput(complete.output));
  expect(manifest.playbackHistory).toEqual([]);
  expect(readdirSync(join(path, "films"))).toEqual(["r" + revision + "-" + id]);
  expect(await sha256(join(path, "films", "r" + revision + "-" + id))).toBe(
    digest,
  );
  expect(text(path, "RECUPERAR.txt")).toContain("solo esta exportación");
  expect(existsSync(join(path, "media", oldMaster))).toBe(false);

  const fresh = await recoverBackup(
    created.folder,
    (await backupSummary(created.folder)).digest,
  );
  if (!("projectId" in fresh) || !fresh.projectId)
    throw Error("Recovery failed");
  const restored = db.get(fresh.projectId);
  expect(restored.id).not.toBe(first.id);
  expect(publishedChoices(db.root, restored.id)).toEqual([
    { projectId: restored.id, revision, movieId: id, sha256: digest },
  ]);
  expect(await sha256(db.artifact(restored, id))).toBe(digest);
  expect(restored.grid).toEqual(complete.grid);
  expect(restored.edl!.acts).toEqual(complete.edl!.acts);
  db.command({
    action: "edit",
    projectId: restored.id,
    expectedRevision: revision,
    commandId: "shorten-rescued-edition",
    cutId: restored.edl!.acts[0][0].cutId,
    change: { op: "shorten", frames: 1 },
  });
  await processJob(db.claim(restored.id)!);
  const edited = db.get(restored.id);
  expect(edited.run.status, edited.run.error).toBe("succeeded");
  expect(edited.output!.revision).toBe(revision + 1);
  expect(edited.edl!.acts).not.toEqual(complete.edl!.acts);
  expect(db.get(first.id)).toEqual(stopped);

  // Each requested pin and every editing asset in the *selected* catalog
  // remains mandatory. Missing older assets must never mask these failures.
  await expect(attempt({ ...edition, runId: complete.run.id })).rejects.toThrow(
    /edición cambió/,
  );
  // @ts-expect-error Unknown scope from a runtime caller must fail closed.
  await expect(attempt({ ...edition, scope: "partial" })).rejects.toThrow(
    /ediciones quieres guardar/,
  );
  for (const name of [
    id,
    first.grid!.musicHash,
    ...first.catalog!.clips.map(masterId),
  ]) {
    const file = db.artifact(first, name);
    renameSync(file, file + ".hold");
    await expect(attempt()).rejects.toThrow();
    expect(existsSync(target)).toBe(false);
    writeFileSync(file, "damaged");
    await expect(attempt()).rejects.toThrow();
    expect(existsSync(target)).toBe(false);
    renameSync(file + ".hold", file);
  }
  const sql = new DatabaseSync(join(db.root, "jobs.sqlite"));
  try {
    const setCheckpoint = sql.prepare(
      "UPDATE revisions SET data=? WHERE project=? AND rev=?",
    );
    setCheckpoint.run(JSON.stringify(first), first.id, revision);
    await expect(attempt()).rejects.toThrow(/edición cambió/);
    setCheckpoint.run(JSON.stringify(complete), first.id, revision);
    const ledger = sql.prepare(
      "UPDATE published_films SET data=? WHERE project=? AND rev=? AND movie=?",
    );
    ledger.run(JSON.stringify(initialFilm), first.id, revision, id);
    await expect(attempt()).rejects.toThrow(/registro de la publicación/);
    const conflicting = structuredClone(complete.output!);
    delete conflicting.receipt!.renderKey;
    conflicting.receipt!.final = {
      ...conflicting.receipt!.final,
      sha256: "b".repeat(64),
    };
    ledger.run(JSON.stringify(conflicting), first.id, revision, id);
    await expect(attempt()).rejects.toThrow(/edición cambió/);
    sql
      .prepare(
        "DELETE FROM published_films WHERE project=? AND rev=? AND movie=?",
      )
      .run(first.id, revision, id);
    await expect(attempt()).rejects.toThrow(/registro de la publicación/);
    expect(existsSync(target)).toBe(false);
  } finally {
    sql.close();
  }
});

test("an older continuation retained only in a legacy receipt survives an isolated restore", async () => {
  const { db, api } = await activeLibrary("earlier-continuation");
  const [next, first] = chapters;
  const projectId = first.projectId;
  const newer = db.get(next.projectId).output!;
  expect(newer.revision).toBeGreaterThan(next.revision);
  expect(newer.id).not.toBe(next.movieId);

  // An upgraded library may have one same-revision alternate only in
  // the archive inventory of a completed checkpoint.
  const sql = new DatabaseSync(join(db.root, "jobs.sqlite"));
  try {
    const receipt = sql
      .prepare(
        "SELECT data FROM published_films WHERE project=? AND rev=? AND movie=?",
      )
      .get(next.projectId, next.revision, next.movieId)!;
    sql
      .prepare(
        "UPDATE revisions SET data=json_set(data,'$.archive.films',json_array(json(?))) WHERE project=? AND rev=?",
      )
      .run(receipt.data, next.projectId, next.revision);
    sql
      .prepare(
        "DELETE FROM published_films WHERE project=? AND rev=? AND movie=?",
      )
      .run(next.projectId, next.revision, next.movieId);
  } finally {
    sql.close();
  }
  const draft = await proposeChapter(db.root, {
    projectId,
    expectedVersion: 0,
    first,
    next,
  });
  expect(
    await sha256(
      await resolveChapter(db.root, projectId, 1, draft.proposal!.id),
    ),
  ).toBe(next.sha256);
  await decideChapter(db.root, {
    projectId,
    expectedVersion: draft.version,
    proposalId: draft.proposal!.id,
    decision: "approve",
  });
  const dest = join(temp, "legacy-edition-backup");
  await api.exportStory(projectId, dest, { work: db.root, inputs: db.imports });
  expect(await sha256(join(dest, movie(next)))).toBe(next.sha256);
  expect(await api.verifyStory(dest)).toBe(2);
  const fresh = join(temp, "legacy-edition-restored");
  const result = cli("restore", dest, fresh);
  expect(result.status, result.stderr).toBe(0);
  const restoredId = result.stdout.match(
    /Proyecto de apertura · ([a-f0-9-]+)/,
  )?.[1];
  expect(restoredId).toBeDefined();
  const library = join(fresh, "workspace");
  const restored = readStory(library, restoredId!);
  for (const [i, original] of [first, next].entries()) {
    const recovered = restored.chapters[i];
    expect(recovered.projectId).not.toBe(original.projectId);
    expect(recovered).toEqual({ ...original, projectId: recovered.projectId });
    expect(await sha256(await resolveChapter(library, restoredId!, i))).toBe(
      original.sha256,
    );
  }
  expect(
    publishedChoices(library, restored.chapters[1].projectId).some(
      (film) => film.revision === newer.revision && film.movieId === newer.id,
    ),
  ).toBe(true);
});

test("concurrent active-library recoveries keep originals, edit history, approved pins and credit independent", async () => {
  const { db, api } = await activeLibrary("active");
  const before = db.projects();
  const originalStory = readStory(db.root, chapters[0].projectId);
  const summary = await api.inspectStory(backup);
  expect(summary).toEqual({
    digest: await sha256(join(backup, "SHA256SUMS")),
    count: chapters.length,
    chapters: chapters.map(({ title, credit }) => ({ title, credit })),
  });
  const copies = await Promise.all([
    api.duplicateStory(backup, summary.digest),
    api.duplicateStory(backup, summary.digest),
  ]);
  expect(process.env.WORKSPACE_ROOT).toBe(db.root);
  expect(process.env.IMPORT_ROOT).toBe(db.imports);
  const recoveredIds: string[] = [];
  for (const { projectId, count } of copies) {
    expect(count).toBe(chapters.length);
    const story = readStory(db.root, projectId);
    expect(story.proposal).toBeUndefined();
    expect(story.chapters[0].projectId).toBe(projectId);
    expect(db.get(projectId).output?.id).toBe(current.output!.id);
    expect(db.editVersions(projectId, 2).map((e) => e.revision)).toEqual([1]);
    for (const [i, c] of story.chapters.entries()) {
      recoveredIds.push(c.projectId);
      expect(c).toEqual({ ...chapters[i], projectId: c.projectId });
      expect(await sha256(await resolveChapter(db.root, projectId, i))).toBe(
        c.sha256,
      );
      const local = db.get(c.projectId);
      expect(local).toMatchObject({
        consent: false,
        limitedUse: false,
        mode: "manual",
      });
      expect(local.proposal).toBeUndefined();
    }
  }
  expect(new Set(recoveredIds).size).toBe(chapters.length * 2);
  expect(db.projects().filter((p) => !recoveredIds.includes(p.id))).toEqual(
    before,
  );
  expect(readStory(db.root, chapters[0].projectId)).toEqual(originalStory);
  expect(text(db.root, "private-years.sqlite")).toBe("PRIVATE-notes");
  const sql = new DatabaseSync(join(db.root, "jobs.sqlite"));
  try {
    expect(sql.prepare("SELECT name FROM grants").all()).toEqual([
      { name: "PRIVATE-grant" },
    ]);
  } finally {
    sql.close();
  }
});

test("retry after the recovery process exits removes only its abandoned staged copies", async () => {
  const { db, api } = await activeLibrary("interruption");
  const before = db.projects();
  const work = readdirSync(db.root);
  const inputs = readdirSync(db.imports);
  const { digest } = await api.inspectStory(backup);
  const interrupt = () => {
    const child = spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        `import { duplicateStory } from "./src/server/chapters/backup.ts";
       await duplicateStory(process.argv[1],process.argv[2],(_,n)=>{
         if(n===2) process.exit(73);
       });`,
        backup,
        digest,
      ],
      {
        env: {
          ...process.env,
          WORKSPACE_ROOT: db.root,
          IMPORT_ROOT: db.imports,
        },
        encoding: "utf8",
        timeout: 30000,
      },
    );
    expect(child.status, child.stderr).toBe(73);
  };
  interrupt();
  const abandoned = readdirSync(db.root).find((n) => !work.includes(n))!;
  const abandonedInputs = readdirSync(db.imports).filter(
    (n) => !inputs.includes(n),
  );
  expect(abandonedInputs).toHaveLength(2);
  expect(db.projects()).toEqual(before);
  interrupt();
  const saved = readdirSync(db.root).find(
    (n) => n !== abandoned && !work.includes(n),
  )!;
  // Another attempt may already have cleaned the earlier copy. Create owner
  // entries in the most recent one to exercise ownership after a restart.
  expect(saved).toBeDefined();
  writeFileSync(join(db.root, saved, "added.txt"), "mine");
  const kept = join(db.root, saved, "catalog.json");
  rmSync(kept);
  writeFileSync(kept, "my replacement");
  const media = join(db.imports, "Fuentes recuperadas " + saved, "my file");
  writeFileSync(media, "do not remove");
  const recovered = await api.duplicateStory(backup, digest);
  expect(recovered.count).toBe(2);
  expect(db.projects()).toHaveLength(before.length + 2);
  expect(existsSync(join(db.root, abandoned))).toBe(false);
  for (const n of abandonedInputs)
    expect(existsSync(join(db.imports, n))).toBe(false);
  expect(text(db.root, saved + "/added.txt")).toBe("mine");
  expect(readFileSync(kept, "utf8")).toBe("my replacement");
  expect(readFileSync(media, "utf8")).toBe("do not remove");
  expect(readdirSync(join(db.root, saved)).sort()).toEqual([
    "added.txt",
    "catalog.json",
  ]);
  expect(
    readdirSync(db.imports).filter((n) => n.startsWith(saved)),
  ).toHaveLength(0);
  const approved = readStory(db.root, recovered.projectId);
  for (const [i, c] of approved.chapters.entries()) {
    expect(
      await sha256(await resolveChapter(db.root, recovered.projectId, i)),
    ).toBe(c.sha256);
  }
});

function recoveryChild(
  action: string,
  root: string,
  imports: string,
  digest: string,
  extra = "",
) {
  return spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "tests/chapter-recovery-child.ts",
      action,
      backup,
      digest,
      extra,
    ],
    {
      env: { ...process.env, WORKSPACE_ROOT: root, IMPORT_ROOT: imports },
      encoding: "utf8",
      timeout: 30000,
    },
  );
}

test("a copied database cannot reclaim a soundtrack that the original recovery has since published", async () => {
  const { inspectStory } = await import("../src/server/chapters/backup");
  const { digest } = await inspectStory(backup);
  const root = join(temp, "snapshot-library"),
    imports = join(temp, "shared-imports");
  const fork = join(temp, "snapshot-fork");
  mkdirSync(fork);
  const database = "jobs.sqlite";
  const snapshot = join(fork, database);
  const original = recoveryChild("snapshot", root, imports, digest, snapshot);
  expect(original.status, original.stderr).toBe(0);
  cpSync(snapshot, join(temp, "pristine-snapshot.sqlite"));
  const { id, track } = JSON.parse(original.stdout);
  const before = await sha256(track);

  // Both a new workspace sharing imports and a replacement database in the
  // same workspace must decline the stale journal's claim. All writers have exited.
  const elsewhere = recoveryChild("retry", fork, imports, digest);
  expect(elsewhere.status, elsewhere.stderr).toBe(0);
  expect(await sha256(track)).toBe(before);
  renameSync(join(root, database), join(root, database + ".original"));
  cpSync(join(temp, "pristine-snapshot.sqlite"), join(root, database));
  const inPlace = recoveryChild("retry", root, imports, digest);
  expect(inPlace.status, inPlace.stderr).toBe(0);
  expect(await sha256(track)).toBe(before);
  // A backup utility can also overwrite jobs.sqlite in place, preserving the
  // database inode. Do this on the original file with every writer closed.
  rmSync(join(root, database));
  renameSync(join(root, database + ".original"), join(root, database));
  const inode = statSync(join(root, database), { bigint: true }).ino;
  writeFileSync(
    join(root, database),
    readFileSync(join(temp, "pristine-snapshot.sqlite")),
  );
  expect(statSync(join(root, database), { bigint: true }).ino).toBe(inode);
  const rewound = recoveryChild("retry", root, imports, digest);
  expect(rewound.status, rewound.stderr).toBe(0);
  expect(await sha256(track)).toBe(before);
  expect(await sha256(join(root, id, "artifacts", chapters[0].movieId))).toBe(
    chapters[0].sha256,
  );
});

test.each(["first media", "second soundtrack"])(
  "retry after SIGKILL during %s removes unfinished media in both stores",
  async (point) => {
    const { db, api } = await activeLibrary("killed-" + point);
    const { digest } = await api.inspectStory(backup);
    const initial = [readdirSync(db.root), readdirSync(db.imports)];
    const before = db.projects();
    const child = recoveryChild("kill", db.root, db.imports, digest, point);
    expect(child.signal, child.stderr).toBe("SIGKILL");
    const partial = JSON.parse(child.stdout);
    expect(statSync(partial.destination).size).toBe(partial.block);
    expect(partial.block).toBeLessThan(partial.size);
    const outside = join(temp, "owner-album-" + point);
    mkdirSync(outside);
    writeFileSync(join(outside, "note"), "my album");
    symlinkSync(
      outside,
      join(dirname(partial.destination), "album-link"),
      "dir",
    );
    const abandoned = [db.root, db.imports].map((dir, i) =>
      readdirSync(dir)
        .filter((n) => !initial[i].includes(n))
        .map((n) => join(dir, n)),
    );
    expect(abandoned.every((paths) => paths.length > 0)).toBe(true);
    const result = await api.duplicateStory(backup, digest);
    expect(result.count).toBe(2);
    expect(db.projects()).toHaveLength(before.length + 2);
    expect(abandoned.flat().filter(existsSync)).toEqual([]);
    expect(text(outside, "note")).toBe("my album");
    const sql = new DatabaseSync(join(db.root, "jobs.sqlite"), {
      readOnly: true,
    });
    try {
      expect(sql.prepare("SELECT project FROM recovery_stages").all()).toEqual(
        [],
      );
    } finally {
      sql.close();
    }
  },
);

test("a crash after registration followed by a database-only rewind cannot reclaim a published film", async () => {
  const { inspectStory } = await import("../src/server/chapters/backup");
  const { digest } = await inspectStory(backup);
  const root = join(temp, "commit-rewind"),
    imports = join(temp, "commit-rewind-imports");
  const old = join(temp, "precommit.sqlite");
  const job = recoveryChild("snapshot-and-stop", root, imports, digest, old);
  expect(job.signal, job.stderr).toBe("SIGKILL");
  const file = join(root, "jobs.sqlite");
  const sql = new DatabaseSync(file);
  const story = sql.prepare("SELECT data FROM chapter_stories").get()!;
  sql.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  sql.close();
  const c = JSON.parse(String(story.data)).story.chapters[0] as Chapter;
  const film = join(root, c.projectId, "artifacts", c.movieId);
  const wav = join(
    imports,
    readdirSync(imports).find((x) => x.startsWith(c.projectId + "-"))!,
  );
  const before = await sha256(wav);
  expect(await sha256(film)).toBe(c.sha256);
  writeFileSync(file, readFileSync(old));
  const again = recoveryChild("retry", root, imports, digest);
  expect(again.status, again.stderr).toBe(0);
  expect(existsSync(film)).toBe(true);
  expect(await sha256(film)).toBe(c.sha256);
  expect(await sha256(wav)).toBe(before);
});

test("a crash just after registration leaves both committed films and soundtracks available on restart", async () => {
  const { db, api } = await activeLibrary("committed-interruption");
  const before = new Set(db.projects().map((p) => p.id));
  const { digest } = await api.inspectStory(backup);
  const child = recoveryChild("commit-kill", db.root, db.imports, digest);
  expect(child.signal, child.stderr).toBe("SIGKILL");
  const saved = db.projects().filter((p) => !before.has(p.id));
  expect(saved).toHaveLength(2);
  const markers = saved.map((p) =>
    join(db.root, p.id, ".heirloom-recovery-pending"),
  );
  expect(markers.every(existsSync)).toBe(true);
  await api.duplicateStory(backup, digest);
  expect(markers.filter(existsSync)).toEqual([]);
  for (const p of saved) {
    expect(await sha256(db.sourceTrack(p.musicId)!)).toBe(
      p.grid!.musicHash.split(".")[0],
    );
    expect(await sha256(db.artifact(p, p.output!.id))).toBe(
      p.output!.receipt!.final.sha256,
    );
  }
});

test("a damaged final chapter or a failed final SQL insert leaves the active library intact", async () => {
  const { db, api } = await activeLibrary("rollback");
  const sql = new DatabaseSync(join(db.root, "jobs.sqlite"));
  function state() {
    return {
      rows: [
        "projects",
        "revisions",
        "published_films",
        "runs",
        "chapter_stories",
        "commands",
        "grants",
      ].map((table) =>
        sql.prepare("SELECT * FROM " + table + " ORDER BY rowid").all(),
      ),
      folders: readdirSync(db.root).sort(),
      imports: readdirSync(db.imports).sort(),
    };
  }
  try {
    const before = state();
    const bad = join(temp, "PRIVATE-broken");
    cpSync(backup, bad, { recursive: true });
    const { digest } = await api.inspectStory(bad);
    rmSync(join(bad, movie(chapters.at(-1)!)));
    // The picker only reads indexes. Full verification and recovery read the files.
    expect((await api.inspectStory(bad)).digest).toBe(digest);
    await expect(api.duplicateStory(bad, digest)).rejects.toThrow(
      /^(?!.*PRIVATE)(?!.*\/).+$/,
    );
    expect(state()).toEqual(before);

    sql.exec(
      "CREATE TRIGGER fail_story BEFORE INSERT ON chapter_stories BEGIN SELECT RAISE(ABORT, 'PRIVATE-injection'); END",
    );
    await expect(api.duplicateStory(backup, digest)).rejects.toThrow(
      /^(?!.*PRIVATE)(?!.*\/).+$/,
    );
    expect(state()).toEqual(before);
  } finally {
    sql.close();
  }
});

test("review pins the whole checksum tree and rejects ambiguous archives and incomplete writes", async () => {
  const { api, db } = await activeLibrary("stale");
  const before = db.projects();
  const dir = join(temp, "changed-review");
  cpSync(backup, dir, { recursive: true });
  const old = await api.inspectStory(dir);
  const nested = project(chapters[1]) + "/SHA256SUMS";
  const reordered =
    text(dir, nested).trimEnd().split("\n").reverse().join("\n") + "\n";
  writeFileSync(join(dir, nested), reordered);
  await expect(api.inspectStory(dir)).rejects.toThrow();
  writeFileSync(
    join(dir, "SHA256SUMS"),
    text(backup, "SHA256SUMS").replace(
      textHash(text(backup, nested)),
      textHash(reordered),
    ),
  );
  const latest = await api.inspectStory(dir);
  expect(latest.digest).not.toBe(old.digest);
  await expect(api.duplicateStory(dir, old.digest)).rejects.toThrow();
  writeFileSync(join(dir, "project.json"), "{}");
  await expect(api.inspectStory(dir)).rejects.toThrow();
  await expect(api.duplicateStory(dir, latest.digest)).rejects.toThrow();
  rmSync(join(dir, "project.json"));
  writeFileSync(join(dir, project(chapters[0]), "EN-PROCESO.txt"), "PRIVATE");
  await expect(api.inspectStory(dir)).rejects.toThrow();
  expect(db.projects()).toEqual(before);
});

test("reject changes during recovery, keep concurrent files, and hide staged projects until publication", async () => {
  const { api, db } = await activeLibrary("races");
  const before = db.projects();
  const originalSourceChoices = db.sources();
  const dir = join(temp, "race-copy");
  cpSync(backup, dir, { recursive: true });
  const { digest } = await api.inspectStory(dir);
  const originalFiles = readdirSync(db.root);
  const originalInputs = readdirSync(db.imports);
  const nestedIndex = project(chapters[0]) + "/SHA256SUMS";
  const manifest = project(chapters[0]) + "/project.json";
  for (const changed of [
    "staged film",
    "linked output",
    "soundtrack",
    "same time soundtrack",
    "linked folder",
    "replaced folder",
    "story.json",
    manifest,
    nestedIndex,
  ]) {
    let edited = "";
    let editedBytes: Buffer | undefined;
    let moved = "";
    let ownerFile = "";
    let workFile = "";
    await expect(
      api.duplicateStory(dir, digest, (_, position) => {
        if (position !== 2) return;
        expect(db.projects()).toEqual(before);
        expect(db.sources()).toEqual(originalSourceChoices);
        const fresh = readdirSync(db.root).find(
          (name) => !originalFiles.includes(name),
        )!;
        const folder = readdirSync(db.imports).find(
          (name) =>
            name.startsWith("Fuentes recuperadas ") &&
            !originalInputs.includes(name),
        )!;
        ownerFile = join(db.imports, folder, "owner-added");
        workFile = join(db.root, fresh, "owner-added");
        writeFileSync(ownerFile, "conservar");
        writeFileSync(workFile, "conservar");
        if (changed === "staged film" || changed === "linked output") {
          const id =
            changed === "staged film"
              ? chapters[0].movieId
              : current.output!.id;
          edited = join(db.root, fresh, "artifacts", id);
          editedBytes = Buffer.from("PRIVATE-damage");
          writeFileSync(edited, editedBytes);
        } else if (
          changed === "soundtrack" ||
          changed === "same time soundtrack"
        ) {
          edited = join(
            db.imports,
            readdirSync(db.imports).find((n) => n.startsWith(fresh + "-"))!,
          );
          const reference = join(temp, "original-time");
          if (changed === "same time soundtrack") {
            writeFileSync(reference, "");
            execFileSync("touch", ["-r", edited, reference]);
          }
          editedBytes = readFileSync(edited);
          editedBytes[editedBytes.length - 1] ^= 1;
          writeFileSync(edited, editedBytes);
          if (changed === "same time soundtrack")
            execFileSync("touch", ["-r", reference, edited]);
        } else if (
          changed === "linked folder" ||
          changed === "replaced folder"
        ) {
          moved = join(temp, "owner-moved-artifacts");
          const artifacts = join(db.root, fresh, "artifacts");
          renameSync(artifacts, moved);
          if (changed === "linked folder") {
            symlinkSync(moved, artifacts, "dir");
            edited = join(moved, chapters[0].movieId);
          } else {
            mkdirSync(artifacts);
            edited = join(artifacts, chapters[0].movieId);
            linkSync(join(moved, chapters[0].movieId), edited);
          }
          editedBytes = readFileSync(edited);
        } else {
          writeFileSync(join(dir, changed), text(dir, changed) + "\n");
        }
      }),
    ).rejects.toThrow();
    expect(db.projects()).toEqual(before);
    expect(readFileSync(ownerFile, "utf8")).toBe("conservar");
    expect(readFileSync(workFile, "utf8")).toBe("conservar");
    const projectFolder = join(workFile, "..");
    if (editedBytes) {
      expect(readFileSync(edited)).toEqual(editedBytes);
      expect(await api.verifyStory(dir)).toBe(chapters.length);
      if (changed === "staged film" || changed === "linked output") {
        if (changed === "linked output")
          expect(readFileSync(join(projectFolder, "output/final.mp4"))).toEqual(
            editedBytes,
          );
        expect(await sha256(join(dir, movie(chapters[0])))).toBe(
          chapters[0].sha256,
        );
      } else if (moved) {
        if (changed === "linked folder")
          expect(readlinkSync(join(projectFolder, "artifacts"))).toBe(moved);
        rmSync(moved, { recursive: true });
      } else {
        rmSync(edited);
      }
    } else {
      writeFileSync(join(dir, changed), text(backup, changed));
    }
    expect(readdirSync(join(ownerFile, ".."))).toEqual(["owner-added"]);
    rmSync(join(ownerFile, ".."), { recursive: true });
    if (!editedBytes || changed.endsWith("soundtrack"))
      expect(readdirSync(projectFolder)).toEqual(["owner-added"]);
    rmSync(projectFolder, { recursive: true });
    expect(readdirSync(db.root)).toEqual(originalFiles);
    expect(readdirSync(db.imports)).toEqual(originalInputs);
  }
});

test("chapter progress reports real copied files, distinct decoded masters and verified files", async () => {
  const { db, api } = await activeLibrary("progress");
  const dir = join(temp, "progress-copy");
  const boundaries: [string, number, number][] = [];
  const counts: [number, ArchiveStep, number, number][] = [];
  const count = await api.exportStory(
    chapters[0].projectId,
    dir,
    { work: db.root, inputs: db.imports },
    (phase, position, total) => boundaries.push([phase, position, total]),
    {
      itemProgress(stage, completed, total) {
        counts.push([boundaries.at(-1)![1], stage, completed, total]);
      },
    },
  );
  expect(count).toBe(2);
  expect(boundaries).toEqual([
    ["Copiando", 1, 2],
    ["Copiando", 2, 2],
    ["Verificando", 1, 2],
    ["Verificando", 2, 2],
  ]);
  const expected: typeof counts = [];
  const verifying: typeof counts = [];
  for (const [i, chapter] of chapters.entries()) {
    const folder = join(dir, project(chapter));
    const m = parseManifest(text(folder, "project.json"));
    const files = payload(m).size;
    const masters = new Set(
      m.revisions.flatMap((r) => r.catalog.clips.map(masterId)),
    ).size;
    const entries = text(folder, "SHA256SUMS").trim().split("\n").length;
    for (let n = 0; n < files; n++)
      expected.push([i + 1, "Copiando archivos", n, files]);
    for (let n = 0; n < masters; n++)
      expected.push([i + 1, "Comprobando tomas", n, masters]);
    for (let n = entries - files; n < entries; n++)
      verifying.push([i + 1, "Verificando la copia", n, entries]);
  }
  expect(counts).toEqual([...expected, ...verifying]);
});

test("the owner can review and recover the approved story separately from a single project", async () => {
  const { db } = await activeLibrary("story-ui");
  const sourceId = chapters[0].projectId;
  const version = readStory(db.root, sourceId).version;
  const drive = join(temp, "story-drive");
  mkdirSync(drive);
  vi.stubEnv("HEIRLOOM_BACKUP_ROOT", drive);
  const api = await import("../src/server/functions/backup.server");
  const stale = await api.saveStoryBackup({
    projectId: sourceId,
    expectedVersion: version + 1,
  });
  expect(stale).toMatchObject({
    error: expect.stringContaining("historia cambió"),
  });
  expect((await api.backups()).folders).toEqual([]);
  const p = db.get(sourceId);
  const single = api.saveBackup({
    projectId: sourceId,
    revision: p.revision + 1,
    outputId: p.output!.id,
    originals: false,
    transcripts: false,
  });
  expect(api.backupProgress(sourceId)).toEqual({ kind: "project" });
  expect(
    await api.saveStoryBackup({
      projectId: sourceId,
      expectedVersion: version,
    }),
  ).toHaveProperty("error");
  expect(await single).toHaveProperty("error");
  expect(api.backupProgress(sourceId)).toBeNull();
  const copying = api.saveStoryBackup({
    projectId: sourceId,
    expectedVersion: version,
  });
  expect(api.backupProgress(sourceId)).toEqual({ kind: "story" });
  expect(api.backupProgress(chapters[1].projectId)).toBeNull();
  expect(
    await api.saveStoryBackup({
      projectId: sourceId,
      expectedVersion: version,
    }),
  ).toHaveProperty("error");
  const saved = await copying;
  if (!saved.folder) throw Error(saved.error);
  const path = join(drive, saved.folder);
  const summary = await api.backupSummary(saved.folder);
  expect(summary).toMatchObject({
    kind: "story",
    folder: saved.folder,
    count: chapters.length,
    chapters: chapters.map(({ title, credit }) => ({ title, credit })),
  });
  expect(JSON.stringify(summary)).not.toContain("PRIVATE-");
  expect(JSON.stringify(summary)).not.toContain("movieId");
  expect(api.backupProgress(sourceId)).toBeNull();
  expect((await api.backups()).folders).toEqual([saved.folder]);
  const previous = db.projects();
  const failure = await api.recoverBackup(saved.folder, "0".repeat(64));
  expect(failure).toHaveProperty("error");
  expect(db.projects()).toEqual(previous);
  const good = await api.recoverBackup(saved.folder, summary.digest);
  if (!good.projectId) throw Error(good.error);
  expect(good.projectId).not.toBe(sourceId);
  expect(
    readStory(db.root, good.projectId).chapters.map((c) => c.sha256),
  ).toEqual(chapters.map((c) => c.sha256));
  const count = db.projects().length;
  expect(count).toBe(previous.length + chapters.length);
  writeFileSync(join(path, "project.json"), "{}");
  expect((await api.backups()).folders).toEqual([]);
  await expect(api.backupSummary(saved.folder)).rejects.toThrow();
  expect(await api.recoverBackup(saved.folder, summary.digest)).toHaveProperty(
    "error",
  );
  expect(db.projects()).toHaveLength(count);
});
