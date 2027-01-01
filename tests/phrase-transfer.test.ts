import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readRow, readStore } from "../src/server/editorial/year-store";
import { emptyNotes, readSidecar } from "../src/server/editorial/years";
import { phraseLibrary, phraseProject as projectId } from "./phrase-library";

const work = mkdtempSync(join(tmpdir(), "phrase-transfer-"));
vi.stubEnv("WORKSPACE_ROOT", join(work, "library"));
vi.stubEnv("IMPORT_ROOT", join(work, "imports"));
const { transferPhrases } =
  await import("../src/server/functions/phrase-transfer.server");
let library: ReturnType<typeof phraseLibrary>;
beforeEach(() => {
  library = phraseLibrary(
    process.env.WORKSPACE_ROOT!,
    Buffer.from("synthetic audition"),
  );
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(work, { recursive: true, force: true });
});
const current = () =>
  readStore(process.env.WORKSPACE_ROOT!, (db) => readRow(projectId, db));
function exporting() {
  return {
    projectId,
    selection: library.marks.slice(0, 2).map((m) => m.sourceHash),
  };
}
function clean() {
  library.saveNotes({ ...emptyNotes, entries: library.entries });
}
async function file() {
  const data = exporting();
  const preview = await transferPhrases(data);
  expect(preview.file).toBeNull();
  expect(preview.needsTranscripts).toBe(true);
  return (
    await transferPhrases({
      ...data,
      approval: { review: preview.review, consent: true },
    })
  ).file!;
}
test("exports precisely the selection and adds only reviewed marks to a clean notebook", async () => {
  const json = await file();
  expect(json).not.toMatch(
    /tetera|Evento privado|Fuente privada|opened|home|albumEvents|tv|approval|consent/,
  );
  expect(() => readSidecar(json)).toThrow();
  clean();
  const request = { projectId, json };
  const review = await transferPhrases(request);
  expect(review.rows.map((m) => m.words)).toEqual([
    "Pasa el pan",
    "Otra cucharada",
  ]);
  expect(current().state.voiceMarks).toBeUndefined();
  const restored = await transferPhrases({
    ...request,
    approval: { review: review.review, consent: true },
  });
  expect(restored.added).toBe(2);
  expect(current()).toEqual({
    revision: 2,
    state: {
      ...emptyNotes,
      entries: library.entries,
      voiceMarks: library.marks.slice(0, 2),
    },
  });
  const duplicate = await transferPhrases(request);
  expect(duplicate.rows.every((m) => m.exists)).toBe(true);
  expect(
    (
      await transferPhrases({
        ...request,
        approval: { review: duplicate.review, consent: true },
      })
    ).added,
  ).toBe(0);
  expect(current().revision).toBe(2);
});
test("rejects unreviewed changes and conflicting words without partially applying a file", async () => {
  const json = await file();
  clean();
  const request = { projectId, json };
  const review = await transferPhrases(request);
  await expect(
    transferPhrases({
      ...request,
      approval: { review: review.review, consent: false },
    }),
  ).rejects.toThrow();
  library.saveNotes({ ...emptyNotes, entries: library.entries, home: true }, 2);
  await expect(
    transferPhrases({
      ...request,
      approval: { review: review.review, consent: true },
    }),
  ).rejects.toThrow(/cambi/i);
  library.saveNotes({
    ...emptyNotes,
    entries: library.entries,
    voiceMarks: [{ ...library.marks[1], words: "Otros recuerdos" }],
  });
  await expect(transferPhrases(request)).rejects.toThrow(/otra frase/i);
  expect(current().state.voiceMarks).toHaveLength(1);
});
test("rejects mismatched projects, stale source media, approximate or excluded years and unavailable clips", async () => {
  const json = await file(),
    { p, clips, entries } = library;
  const restore = () => transferPhrases({ projectId, json });
  clean();
  await expect(
    transferPhrases({
      projectId: "12500000-0000-4000-8000-000000000002",
      json,
    }),
  ).rejects.toThrow(/proyecto/i);
  for (const override of [
    { year: 1990 },
    { approximate: true },
    { exclude: true },
  ]) {
    library.saveNotes({
      ...emptyNotes,
      entries: [{ ...entries[0], ...override }, ...entries.slice(1)],
    });
    await expect(restore()).rejects.toThrow(/año/i);
  }
  clean();
  for (const changes of [
    { frames: 119 },
    { hasAudio: false },
    { photo: true },
    { reservedVoice: [{ inFrame: 1, outFrame: 10 }] },
    { sourceHash: clips[2].sourceHash },
  ]) {
    library.saveProject({
      ...p,
      catalog: {
        ...p.catalog!,
        clips: [{ ...clips[0], ...changes }, ...clips.slice(1)],
      },
    });
    await expect(restore()).rejects.toThrow();
  }
  library.saveProject({ ...p, indexErrors: { [clips[0].clipId]: "fallo" } });
  await expect(restore()).rejects.toThrow();
  library.saveProject({ ...p, mode: "fixture" });
  await expect(restore()).rejects.toThrow();
  library.saveProject(p);
  writeFileSync(join(library.folder, clips[0].proxyId), "changed bytes");
  await expect(restore()).rejects.toThrow(/grabaci/i);
  expect(current().state.voiceMarks).toBeUndefined();
});
test("strictly validates both file and selection and binds export approval to current words", async () => {
  const data = exporting();
  await expect(
    transferPhrases({
      ...data,
      selection: [data.selection[0], data.selection[0]],
    }),
  ).rejects.toThrow();
  const review = await transferPhrases(data);
  const json = await file();
  const parsed = JSON.parse(json);
  for (const bad of [
    { ...parsed, home: true },
    { ...parsed, marks: [...parsed.marks, parsed.marks[0]] },
    { ...parsed, marks: [{ ...parsed.marks[0], outFrame: 32 }] },
  ]) {
    await expect(
      transferPhrases({ projectId, json: JSON.stringify(bad) }),
    ).rejects.toThrow();
  }
  library.saveNotes({
    ...library.owner,
    voiceMarks: library.marks.map((m) => ({
      ...m,
      words: "Una frase distinta",
    })),
  });
  await expect(
    transferPhrases({
      ...data,
      approval: { review: review.review, consent: true },
    }),
  ).rejects.toThrow(/cambi/i);
});

test("concurrent approvals retain a single mark per source and preserve local-only preferences", async () => {
  const json = await file();
  const local = { ...library.owner, voiceMarks: [library.marks[2]] };
  library.saveNotes(local, 3);
  const request = { projectId, json };
  const { review } = await transferPhrases(request);
  const approve = () =>
    transferPhrases({ ...request, approval: { review, consent: true } });
  const results = await Promise.allSettled([approve(), approve()]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(current()).toEqual({
    revision: 4,
    state: {
      ...local,
      voiceMarks: [library.marks[2], ...library.marks.slice(0, 2)],
    },
  });
});

test("identical clips do not identify a Studio copy without its immediate archive source", async () => {
  const { hash } = await import("../src/server/editorial/bounds");
  const { writeStore } = await import("../src/server/editorial/year-store");
  const json = await file();
  const { p, entries, clips } = library;
  const destination = "12500000-0000-4000-8000-000000000081";
  const copy = {
    ...p,
    id: destination,
    name: "Reunión · Recuperada",
    catalog: { ...p.catalog!, projectId: destination },
  };
  const dir = join(process.env.WORKSPACE_ROOT!, destination, "artifacts");
  mkdirSync(dir, { recursive: true });
  for (const clip of clips)
    writeFileSync(join(dir, clip.proxyId), "synthetic audition");
  writeStore(process.env.WORKSPACE_ROOT!, (db) =>
    db
      .prepare("INSERT INTO memories VALUES (?,?,?)")
      .run(destination, 1, JSON.stringify({ ...emptyNotes, entries })),
  );
  const incoming = { projectId: destination, json };
  library.saveProject(copy);
  await expect(transferPhrases(incoming)).rejects.toThrow(/proyecto/i);
  const archive = {
    originals: false,
    films: [],
    captionFilms: [],
    sourceProjectHash: hash("unrelated"),
  };
  library.saveProject({ ...copy, archive });
  await expect(transferPhrases(incoming)).rejects.toThrow(/proyecto/i);
  const recovered = {
    ...copy,
    archive: { ...archive, sourceProjectHash: hash(projectId) },
  };
  library.saveProject(recovered);
  const review = await transferPhrases(incoming);
  expect(review.projectName).toBe(copy.name);
  library.saveProject({ ...recovered, name: "Otro destino" });
  await expect(
    transferPhrases({
      ...incoming,
      approval: { review: review.review, consent: true },
    }),
  ).rejects.toThrow(/cambi/i);
  library.saveProject({ ...copy, archive });
  await expect(
    transferPhrases({
      ...incoming,
      approval: { review: review.review, consent: true },
    }),
  ).rejects.toThrow(/proyecto/i);
});
