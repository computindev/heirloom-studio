import { expect, onTestFinished, test, vi } from "vitest";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { compile, hash } from "../src/server/editorial/bounds";
import { ideas as alternatives } from "../src/arrange";
import { suggestScene } from "../src/server/editorial/story";
import type { Project } from "../src/schemas/commands";
import { matchingIdeas, readSidecar } from "../src/server/editorial/years";
import type { Catalog } from "../src/schemas/contracts";
import { noteDateLabel } from "../src/year-date";

function source(n: number) {
  return {
    clipId: "clip" + n,
    sourceHash: hash(n),
    frames: 180,
    photo: n % 2 === 0,
    hasAudio: n % 2 === 1,
    proxyId: hash(n) + ".mp4",
    keyframeIds: ["1", "2", "3"],
    description: "Alex · jardín · 20" + n + ".jpg",
    transcript: null,
    voice: null,
    laughter: null,
    emotionScore: null,
    visualQuality: null,
  };
}
const catalog: Catalog = {
  version: 1,
  projectId: "sample",
  targetFrames: 90,
  fps: 30,
  clips: [source(1), source(2), source(3), source(4)],
};
test("a six-second photo film keeps local recipes and a full-length substitute", () => {
  const still = (n: number) => {
    const clip = source(2 * n);
    return { ...clip, frames: 120, proxyId: clip.clipId + "-6.mp4" };
  };
  const album: Catalog = {
    ...catalog,
    clips: [still(1), still(2), still(3), still(4)],
  };
  const cuts = album.clips
    .slice(0, 3)
    .map(({ clipId }) => [
      { clipId, inFrame: 0, outFrame: 180, keepOriginalAudio: false },
    ]);
  const edl = compile({ acts: cuts }, album, 2);
  const drafts = alternatives({ catalog: album, edl } as Project);
  expect(drafts.length).toBeGreaterThan(0);
  for (const draft of drafts)
    expect(compile(draft, album, 3).durationFrames).toBe(540);
  const changed = suggestScene(edl, album, edl.acts[0][0].cutId, "otra toma");
  expect(changed.acts[0][0]).toMatchObject({
    clipId: still(4).clipId,
    inFrame: 0,
    outFrame: 180,
  });
  expect(album.clips.map((c) => c.frames)).toEqual([120, 120, 120, 120]);
});

const entry = (n: number, year: number) => ({
  sourceHash: hash(n),
  year,
  event: "Mi feria de otoño",
  subject: "Alex",
  evidence: "Ficha privada " + n,
});
const json = (...entries: unknown[]) => JSON.stringify({ version: 1, entries });

test("solo las fechas documentadas de fuentes distintas respaldan una idea", () => {
  const a = entry(2, 2002);
  const b = { ...entry(1, 1998), event: "mi   feria de OTOÑO" };
  const c = { ...entry(3, 2002), month: 11 };
  const notes = readSidecar(json(c, a, b));
  const ideas = matchingIdeas(notes, catalog);
  expect(ideas).toHaveLength(1);
  expect(ideas[0]).toMatchObject({
    kind: "event",
    years: [1998, 2002],
    sources: [hash(1), hash(2), hash(3)],
  });
  expect(matchingIdeas([a, b, c], catalog)).toEqual(ideas);
  expect(matchingIdeas([], catalog)).toEqual([]);
  expect(matchingIdeas([a, c, entry(99, 1997)], catalog)).toEqual([]);
  expect(matchingIdeas([a, { ...b, approximate: true }], catalog)).toEqual([]);
  expect(
    matchingIdeas(readSidecar(json(a, { ...b, exclude: true })), catalog),
  ).toEqual([]);
  expect(
    matchingIdeas([a, { ...b, event: "Mi feria de verano" }], catalog),
  ).toEqual([]);
  const topic = [a, b].map(({ event, ...rest }) => rest);
  expect(matchingIdeas(topic, catalog)[0].kind).toBe("subject");
  expect(
    matchingIdeas([a, { ...topic[1], subject: a.event }], catalog),
  ).toEqual([]);
});

test("year labels keep the precision of older notes as well as ranges", () => {
  const single = entry(1, 1912);
  expect(noteDateLabel(single)).toBe("1912");
  expect(noteDateLabel({ ...single, approximate: true })).toBe("Aprox. 1912");
  expect(noteDateLabel({ ...single, month: 3 })).toBe("marzo de 1912");
  expect(noteDateLabel({ ...single, month: 3, day: 2 })).toBe(
    "2 de marzo de 1912",
  );
  expect(noteDateLabel({ year: { from: 1925, to: 1927 } })).toBe(
    "Probablemente entre 1925 y 1927",
  );
});

test("a probable filming interval survives a private note round trip without becoming a confirmed year", async () => {
  const { p, other, years, read, change } = await setup();
  const { invoke } = await import("../src/server/agent/headless");
  const publicCatalog = () =>
    invoke(
      "catalog",
      { projectId: p.id },
      { labels: true, transcripts: true, write: false, allowExternal: false },
    );
  const baseline = await publicCatalog();
  expect(baseline.ok).toBe(true);
  const interval = {
    ...entry(1, 1925),
    year: { from: 1925, to: 1927 },
    event: "Baile en la plaza",
    evidence:
      "Catálogo: probablemente entre 1925 y 1927. Posiblemente en Irlanda.",
  };
  expect(readSidecar(json(interval))).toEqual([interval]);
  for (const invalid of [
    { year: { from: 1927, to: 1925 } },
    { year: { from: 1925, to: 1925 } },
    { year: { from: 1925 } },
    { year: { from: 999, to: 1927 } },
    { year: { from: 1925, to: 10000 } },
    { year: { from: 1925.5, to: 1927 } },
    { year: { from: 1925, to: "1927" } },
    { month: 1 },
    { day: 1 },
    { approximate: false },
    { approximate: true },
  ])
    expect(() => readSidecar(json({ ...interval, ...invalid }))).toThrow();
  const exact = { ...entry(2, 1928), event: interval.event };
  change({ kind: "import", json: json(interval, exact) });
  change({ kind: "home", show: true });
  expect(read().entries).toEqual([interval, exact]);
  expect(read().ideas).toEqual([]);
  expect(years.featuredYearIdea()).toBeNull();
  expect(() =>
    change({
      kind: "albumEvent",
      sourceHash: interval.sourceHash,
      enabled: true,
    }),
  ).toThrow(/confirmada/);
  const confirmed = { ...interval, year: 1925 };
  change({ kind: "save", entry: confirmed });
  expect(read().ideas[0]?.years).toEqual([1925, 1928]);
  change({
    kind: "albumEvent",
    sourceHash: confirmed.sourceHash,
    enabled: true,
  });
  years.editYears({
    projectId: other.id,
    expectedRevision: 0,
    action: { kind: "save", entry: exact },
  });
  years.editYears({
    projectId: other.id,
    expectedRevision: 1,
    action: { kind: "albumEvent", sourceHash: exact.sourceHash, enabled: true },
  });
  expect(
    years.firstAlbumTradition(p.id)?.sources.map((source) => source.year),
  ).toEqual([1925, 1928]);
  change({ kind: "save", entry: interval });
  expect(years.firstAlbumTradition(p.id)).toBeNull();
  expect(read().albumEvents).toEqual([]);
  const exported = json(...read().entries);
  change({ kind: "clear" });
  change({ kind: "import", json: exported });
  expect(read().entries).toEqual([interval, exact]);
  expect(read().ideas).toEqual([]);
  expect(await publicCatalog()).toEqual(baseline);
});

test("un día requiere un mes y las fechas imposibles, duplicados y datos extra se rechazan", () => {
  const a = entry(1, 2000);
  expect(readSidecar(json({ ...a, month: 2, day: 29 }))).toHaveLength(1);
  for (const bad of [
    json(),
    json(a, a),
    "{}",
    "{",
    json({ ...a, day: 12 }),
    json({ ...a, year: 1900, month: 2, day: 29 }),
    json({ ...a, year: "2000" }),
    json({ ...a, year: 1999.5 }),
    json({ ...a, sourceHash: "clip1" }),
    json({ ...a, evidence: "  " }),
    json({ ...a, subject: undefined, event: undefined }),
    json({ ...a, event: "a".repeat(101) }),
    json({ ...a, scannedAt: "1999-03-01" }),
    JSON.stringify({ version: 2, entries: [a] }),
  ])
    expect(() => readSidecar(bad)).toThrow();
  expect(() =>
    readSidecar(json(a, { ...entry(2, 2000), evidence: "PRIVATE", month: 30 })),
  ).toThrow(/^(?!.*PRIVATE).*nota 2/);
});

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "hs-years-"));
  vi.resetModules();
  vi.stubEnv("WORKSPACE_ROOT", join(dir, "work"));
  vi.stubEnv("IMPORT_ROOT", join(dir, "inputs"));
  mkdirSync(join(dir, "inputs", "folder"), { recursive: true });
  onTestFinished(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });
  const db = await import("../src/server/jobs/db");
  const years = await import("../src/server/functions/years.server");
  function addProject(id: string) {
    const { projectId } = db.command({
      action: "create",
      commandId: id,
      name: id,
      folderId: db.sources().folders[0].id,
      musicId: "walzer-tender",
      targetFrames: 90,
    });
    const p = db.claim(projectId)!;
    p.catalog = { ...catalog, projectId };
    expect(db.update(p, "succeeded")).toBe(true);
    return p;
  }
  const p = addProject("A");
  const other = addProject("B");
  const path = join(db.root, "private-years.sqlite");
  const read = () => years.getYearNotes(p.id);
  const change = (action: unknown, expectedRevision = read().revision) =>
    years.editYears({ projectId: p.id, expectedRevision, action });
  return { db, p, other, years, path, read, change, addProject };
}

test("el regreso respeta el consentimiento, la apertura, el descarte y la corrección", async () => {
  const { years, p, other, read, change, path, db } = await setup();
  const before = db.get(p.id);
  const a = entry(1, 1990);
  const b = entry(2, 1992);
  const home = years.featuredYearIdea;
  expect(home()).toBeNull();
  expect(read().entries).toHaveLength(0);
  expect(existsSync(path)).toBe(false);
  change({ kind: "import", json: json(a, b) });
  expect(statSync(path).mode & 0o777).toBe(0o600);
  const imported = read();
  // Omitted boolean fields and explicit defaults mean the same thing.
  change({
    kind: "import",
    json: json({ ...a, approximate: false, exclude: false }),
  });
  expect(read()).toEqual(imported);
  const { id } = read().ideas[0];
  expect(home()).toBeNull();
  expect(years.getYearNotes(other.id).entries).toHaveLength(0);
  change({ kind: "home", show: true });
  expect(home()).toMatchObject({ projectId: p.id, id, years: [1990, 1992] });
  expect(JSON.stringify(home())).not.toMatch(/privada|Alex|feria/);
  change({ kind: "open", id });
  expect(home()).toBeNull();
  expect(read().ideas).toHaveLength(1);
  change({ kind: "save", entry: entry(3, 1994) });
  expect(home()?.years).toEqual([1990, 1992, 1994]);
  change({ kind: "dismiss", id });
  change({ kind: "import", json: json(a, b) });
  expect(home()).toBeNull();
  expect(read().ideas).toHaveLength(0);
  expect(read().discarded).toBe(1);
  change({ kind: "restore" });
  change({ kind: "remove", sourceHash: hash(3) });
  expect(home()?.years).toEqual([1990, 1992]);
  change({ kind: "save", entry: { ...b, year: 1990 } });
  expect(read().ideas).toHaveLength(0);
  expect(home()).toBeNull();
  expect(db.get(p.id)).toEqual(before);
  expect(readFileSync(join(db.folder(p), "manifest.json"), "utf8")).not.toMatch(
    /privada|feria/,
  );
  change({ kind: "clear" });
  expect(read()).toMatchObject({ entries: [], discarded: 0, home: false });
});

test("Inicio sirve una idea por vez aunque dos proyectos compartan las mismas fotos y fechas", async () => {
  const { years, p, other } = await setup();
  for (const { id: projectId } of [p, other]) {
    years.editYears({
      projectId,
      expectedRevision: 0,
      action: { kind: "import", json: json(entry(1, 1990), entry(2, 1992)) },
    });
    years.editYears({
      projectId,
      expectedRevision: 1,
      action: { kind: "home", show: true },
    });
  }
  const home = years.featuredYearIdea;
  const first = home()!;
  expect(home()).toEqual(first);
  years.editYears({
    projectId: first.projectId,
    expectedRevision: first.revision,
    action: { kind: "open", id: first.id },
  });
  const second = home()!;
  expect([first.projectId, second.projectId].sort()).toEqual(
    [p.id, other.id].sort(),
  );
  years.editYears({
    projectId: second.projectId,
    expectedRevision: second.revision,
    action: { kind: "dismiss", id: second.id },
  });
  expect(home()).toBeNull();
  expect(years.getYearNotes(first.projectId).ideas).toHaveLength(1);
  expect(years.getYearNotes(second.projectId).ideas).toHaveLength(0);
});

test("una edición antigua, un conflicto o un archivo ajeno no dejan cambios parciales", async () => {
  const { read, change, path, p } = await setup();
  const a = entry(1, 1990);
  const b = entry(2, 1992);
  change({ kind: "save", entry: a });
  const original = read();
  expect(() => change({ kind: "save", entry: b }, 0)).toThrow(/cambiaron/);
  expect(() =>
    change({ kind: "import", json: json(b, entry(99, 2000)) }),
  ).toThrow(/catálogo/);
  expect(() =>
    change({ kind: "import", json: json(b, { ...a, year: 2001 }) }),
  ).toThrow(/corregir/);
  expect(() => change({ kind: "dismiss", id: hash(1) })).toThrow();
  expect(read()).toEqual(original);
  const sql = new DatabaseSync(path);
  sql
    .prepare("UPDATE memories SET data=? WHERE project=?")
    .run(json(a, b), p.id);
  sql.close();
  expect(() => read()).toThrow();
  expect(() => change({ kind: "save", entry: b }, original.revision)).toThrow();
});

test("un archivo vacío tras un primer arranque interrumpido se puede recuperar", async () => {
  const { path, read, years, change } = await setup();
  new DatabaseSync(path).close();
  expect(read().entries).toHaveLength(0);
  expect(years.featuredYearIdea()).toBeNull();
  change({ kind: "save", entry: entry(1, 1990) });
  expect(read().entries).toHaveLength(1);
});

test("el agente no ve notas ni acciones y las ideas disponibles se agotan sin repetirse", async () => {
  const { p, years, change, read } = await setup();
  const { invoke } = await import("../src/server/agent/headless");
  const permissions = {
    write: true,
    allowExternal: false,
    labels: true,
    transcripts: true,
  };
  const snapshot = () =>
    Promise.all(
      ["project", "catalog"].map((method) =>
        invoke(method, { projectId: p.id }, permissions),
      ),
    );
  const before = await snapshot();
  expect(before.every((result) => result.ok)).toBe(true);
  const topics = [entry(1, 1990), entry(2, 1992)].map(({ event, ...n }) => ({
    ...n,
    place: "Patio de las Rosas",
  }));
  change({
    kind: "import",
    json: json(...topics, entry(3, 1990), entry(4, 1995)),
  });
  change({ kind: "home", show: true });
  const [event, place, topic] = read().ideas;
  expect(years.featuredYearIdea()?.kind).toBe("event");
  change({ kind: "dismiss", id: event.id });
  expect(years.featuredYearIdea()?.kind).toBe("place");
  expect(JSON.stringify(years.featuredYearIdea())).not.toContain(place.label);
  change({ kind: "open", id: place.id });
  expect(years.featuredYearIdea()?.kind).toBe("subject");
  change({ kind: "open", id: topic.id });
  expect(years.featuredYearIdea()).toBeNull();
  expect(await snapshot()).toEqual(before);
  const clear = {
    projectId: p.id,
    expectedRevision: read().revision,
    action: { kind: "clear" },
  };
  expect((await invoke("command", { command: clear }, permissions)).ok).toBe(
    false,
  );
  expect(read().entries).toHaveLength(4);
});

test("un lugar confirmado conecta años independientemente del evento o tema", () => {
  const a = { ...entry(1, 1976), place: "Patio del Olmo" };
  const b = { ...entry(2, 1989), place: "patio  del olmo" };
  const c = { ...entry(3, 1992), place: "Patio del Pino" };
  const d = { ...entry(4, 1995), place: a.place, approximate: true };
  const group = (entries: unknown[]) =>
    matchingIdeas(readSidecar(json(...entries)), catalog);
  const place = group([d, c, b, a]).find((idea) => idea.kind === "place");
  expect(place).toMatchObject({
    label: a.place,
    years: [1976, 1989],
    sources: [a.sourceHash, b.sourceHash],
  });
  expect(group([a, b]).map((idea) => idea.kind)).toEqual(["event", "place"]);
  const onlyPlace = { ...b, subject: undefined, event: undefined };
  expect(group([a, onlyPlace])).toEqual([place]);
  expect(group([a, { ...onlyPlace, exclude: true }])).toEqual([]);
  expect(group([a, { ...onlyPlace, place: c.place }])).toEqual([]);
  expect(group([a, { ...onlyPlace, year: a.year }])).toEqual([]);
  expect(group([a, { ...onlyPlace, sourceHash: hash(90) }])).toEqual([]);
});

test("dos álbumes comparan solo notas autorizadas y descartan la pareja exacta", async () => {
  const { p, other, years, read, change, db } = await setup();
  const first = { ...entry(1, 1991), month: 4, day: 7 };
  const second = {
    ...entry(2, 2005),
    month: 5,
    day: 9,
    event: "Mi  FERIA de otoño",
  };
  const peer = (action: unknown) =>
    years.editYears({
      projectId: other.id,
      expectedRevision: years.getYearNotes(other.id).revision,
      action,
    });
  const approve = (sourceHash: string, enabled = true) => ({
    kind: "albumEvent",
    sourceHash,
    enabled,
  });
  const compare = () => years.firstAlbumTradition(p.id);
  change({ kind: "save", entry: first });
  peer({ kind: "save", entry: second });
  change({ kind: "home", show: true });
  expect(read().ideas).toEqual([]);
  expect(years.featuredYearIdea()).toBeNull();
  expect(compare()).toBeNull();
  change(approve(first.sourceHash));
  expect(compare()).toBeNull();
  peer(approve(second.sourceHash));
  const idea = compare()!;
  expect(
    idea.sources.map((s) => [s.album, s.year, s.month, s.day, s.evidence]),
  ).toEqual([
    [p.name, 1991, 4, 7, first.evidence],
    [other.name, 2005, 5, 9, second.evidence],
  ]);
  expect(JSON.stringify(idea)).not.toContain("Alex");
  const decline = {
    kind: "dismissAlbumEvent",
    id: idea.id,
    peer: other.id,
    review: idea.review,
  };
  peer({ kind: "save", entry: { ...second, year: 2004 } });
  expect(compare()).toBeNull();
  expect(() => change(decline)).toThrow();
  peer(approve(second.sourceHash));
  expect(compare()!.sources[1].year).toBe(2004);
  expect(() => change(decline)).toThrow();
  change({ ...decline, review: compare()!.review });
  expect(compare()).toBeNull();
  expect(years.firstAlbumTradition(other.id)).toBeNull();
  change({ kind: "restore" });
  expect(compare()!.id).toBe(idea.id);
  peer(approve(second.sourceHash, false));
  expect(compare()).toBeNull();
  peer({ kind: "save", entry: { ...first, year: 2001 } });
  peer(approve(first.sourceHash));
  expect(compare()).toBeNull(); // The same original cannot support both dates.
  peer({ kind: "save", entry: { ...second, approximate: true } });
  expect(() => peer(approve(second.sourceHash))).toThrow();
  peer({ kind: "save", entry: { ...second, exclude: true } });
  expect(() => peer(approve(second.sourceHash))).toThrow();
  peer({ kind: "save", entry: second });
  peer(approve(second.sourceHash));
  expect(compare()).toBeNull(); // A conflicting year on the same bytes also disqualifies that source beside another photo.
  peer({ kind: "remove", sourceHash: first.sourceHash });
  expect(compare()!.sources.map((s) => s.year)).toEqual([1991, 2005]);
  const updated = db.get(other.id);
  updated.catalog = { ...updated.catalog!, clips: [source(3)] };
  const sql = new DatabaseSync(join(db.root, "jobs.sqlite"));
  sql
    .prepare("UPDATE projects SET data=? WHERE id=?")
    .run(JSON.stringify(updated), other.id);
  sql.close();
  expect(compare()).toBeNull();
  expect(read().entries).toEqual([first]);
});

test("una tercera ficha tiene su propio permiso y un descarte afecta solo a los dos álbumes", async () => {
  const { p, other, addProject, db, years } = await setup();
  const third = addProject("C");
  const { invoke } = await import("../src/server/agent/headless");
  const { candidates } = await import("../src/tv/library");
  const publicView = async () => ({
    tv: candidates(),
    agent: await invoke(
      "catalog",
      { projectId: p.id },
      { write: false, allowExternal: false, labels: true, transcripts: true },
    ),
    manifest: readFileSync(join(db.folder(p), "manifest.json"), "utf8"),
  });
  const before = await publicView();
  expect(before.agent.ok).toBe(true);
  const edit = (projectId: string, action: unknown) =>
    years.editYears({
      projectId,
      expectedRevision: years.getYearNotes(projectId).revision,
      action,
    });
  for (const [i, album] of [p, other, third].entries()) {
    const note = entry(i + 1, 1980 + i);
    edit(album.id, { kind: "save", entry: note });
    if (album !== third)
      edit(album.id, {
        kind: "albumEvent",
        sourceHash: note.sourceHash,
        enabled: true,
      });
  }
  expect(years.firstAlbumTradition(third.id)).toBeNull();
  const idea = years.firstAlbumTradition(p.id)!;
  expect(idea.peer).toBe(other.id);
  edit(p.id, {
    kind: "dismissAlbumEvent",
    peer: other.id,
    id: idea.id,
    review: idea.review,
  });
  expect(years.firstAlbumTradition(p.id)).toBeNull();
  edit(third.id, { kind: "albumEvent", sourceHash: hash(3), enabled: true });
  expect(years.firstAlbumTradition(p.id)?.peer).toBe(third.id);
  expect(years.firstAlbumTradition(other.id)?.peer).toBe(third.id);
  expect(await publicView()).toEqual(before);
  edit(third.id, { kind: "clear" });
  edit(third.id, { kind: "import", json: json(entry(3, 1982)) });
  expect(years.firstAlbumTradition(p.id)).toBeNull();
  expect(years.getYearNotes(third.id).albumEvents).toEqual([]);
});

test("an owner can mark a missed line without changing the recording, dated notes or library exports", async () => {
  const { read, change, p, db, years, path } = await setup();
  const before = db.get(p.id);
  const note = entry(1, 1989);
  const mark = {
    sourceHash: hash(1),
    inFrame: 8,
    outFrame: 90,
    words: "Palabras de casa",
  };
  const pin = { kind: "markVoice", mark };
  expect(() => change(pin)).toThrow(/confirmada/);
  change({ kind: "import", json: json(note, entry(2, 1990), entry(3, 2001)) });
  const saved = read();
  for (const bad of [
    { sourceHash: hash(2) },
    { sourceHash: hash(4) },
    { inFrame: 90 },
    { inFrame: -1 },
    { inFrame: 5.1 },
    { outFrame: 181 },
    { outFrame: 9 },
    { words: "  " },
    { words: "..." },
    { words: "no me grabes" },
    { words: "A\nB" },
    { words: "x".repeat(141) },
    { extra: "HIDDEN" },
  ])
    expect(() =>
      change({ kind: "markVoice", mark: { ...mark, ...bad } }),
    ).toThrow();
  expect(read()).toEqual(saved);
  expect(() => change(pin, saved.revision - 1)).toThrow(/otra pestaña/);
  change(pin);
  expect(read().voiceMarks).toEqual([mark]);
  const markedKey = read().voiceKeys[mark.sourceHash];
  expect(markedKey).toMatch(/^[a-f0-9]{64}$/);
  expect(markedKey).not.toBe(saved.voiceKeys[mark.sourceHash]);
  expect(read().entries).toEqual(saved.entries);
  expect(
    JSON.stringify([
      read().entries,
      read().ideas,
      years.featuredYearIdea(),
      db.get(p.id),
    ]),
  ).not.toContain(mark.words);
  expect(() => readSidecar(json({ ...note, voiceMarks: [mark] }))).toThrow();
  expect(db.get(p.id)).toEqual(before);
  change({ kind: "markVoice", mark: { ...mark, words: "Hablamos temprano" } });
  expect(read().voiceMarks).toEqual([{ ...mark, words: "Hablamos temprano" }]);
  expect(read().voiceKeys[mark.sourceHash]).not.toBe(markedKey);
  change({ kind: "unmarkVoice", sourceHash: hash(1) });
  expect(read().voiceMarks).toEqual([]);
  for (const action of [
    { kind: "save", entry: { ...note, year: 1991 } },
    { kind: "save", entry: { ...note, approximate: true } },
    { kind: "save", entry: { ...note, exclude: true } },
    { kind: "remove", sourceHash: hash(1) },
    { kind: "clear" },
  ]) {
    change({ kind: "save", entry: note });
    change(pin);
    change({ kind: "save", entry: entry(3, 1988) });
    expect(read().voiceMarks).toEqual([mark]);
    change(action);
    expect(read().voiceMarks).toEqual([]);
    expect(readFileSync(path).includes(Buffer.from(mark.words))).toBe(false);
    if (action.kind === "save" && action.entry?.year === 1989)
      expect(() => change(pin)).toThrow(/confirmada/);
  }
});

test("un tercer año necesita tres notas vigentes y respeta los descartes de cada pareja", async () => {
  const { p, other, years, addProject } = await setup();
  const third = addProject("C");
  const edit = (projectId: string, action: unknown) =>
    years.editYears({
      projectId,
      expectedRevision: years.getYearNotes(projectId).revision,
      action,
    });
  const allow = (id: string, n: number, enabled = true) =>
    edit(id, { kind: "albumEvent", sourceHash: hash(n), enabled });
  for (const [i, project] of [p, other, third].entries()) {
    edit(project.id, {
      kind: "save",
      entry: entry(i + 1, [1991, 2005, 1998][i]),
    });
    if (i < 2) allow(project.id, i + 1);
  }
  const pair = years.firstAlbumTradition(p.id)!;
  const input = {
    projectId: p.id,
    peer: other.id,
    id: pair.id,
    review: pair.review,
  };
  const compare = () => years.anotherAlbumYear(input);
  const dates = () => compare()?.sources.map((s) => s.year);
  expect(dates()).toEqual([1991, 2005]);
  allow(third.id, 3);
  expect(dates()).toEqual([1991, 1998, 2005]);
  expect(compare()?.sources[1].evidence).toBe("Ficha privada 3");
  expect(years.firstAlbumTradition(p.id)!.sources).toHaveLength(2);
  expect(years.featuredYearIdea()).toBeNull();
  edit(third.id, {
    kind: "save",
    entry: { ...entry(3, 1997), evidence: "Dorso corregido" },
  });
  expect(dates()).toEqual([1991, 2005]);
  allow(third.id, 3);
  expect(compare()?.sources[1]).toMatchObject({
    year: 1997,
    evidence: "Dorso corregido",
  });
  edit(third.id, { kind: "save", entry: entry(1, 2001) });
  allow(third.id, 1);
  expect(dates()).toEqual([1991, 2005]);
  allow(third.id, 1, false);
  const declined = years.firstAlbumTradition(third.id)!;
  edit(third.id, {
    kind: "dismissAlbumEvent",
    id: declined.id,
    peer: declined.peer,
    review: declined.review,
  });
  expect(dates()).toEqual([1991, 2005]);
  edit(third.id, { kind: "restore" });
  expect(dates()).toEqual([1991, 1997, 2005]);
  allow(other.id, 2, false);
  expect(compare()).toBeNull();
  allow(other.id, 2);
  expect(compare()).toBeNull();
});

test("una búsqueda parcial continúa sin confundir otro evento o una fecha repetida", async () => {
  const { p, other, years, addProject } = await setup();
  const albums = Array.from({ length: 13 }, (_, i) =>
    addProject("adicional-" + i),
  ).sort((a, b) => (a.id < b.id ? -1 : 1));
  const mark = (id: string, note: ReturnType<typeof entry>) => {
    const edit = (action: unknown) =>
      years.editYears({
        projectId: id,
        expectedRevision: years.getYearNotes(id).revision,
        action,
      });
    edit({ kind: "save", entry: note });
    edit({ kind: "albumEvent", sourceHash: note.sourceHash, enabled: true });
  };
  mark(p.id, entry(1, 1934));
  mark(other.id, entry(2, 1939));
  const base = years.firstAlbumTradition(p.id)!;
  for (const [i, album] of albums.entries()) {
    const item =
      i === 12
        ? entry(3, 1937)
        : i % 2 === 0
          ? entry(4, 1934)
          : { ...entry(4, 1937), event: "Otro evento" };
    mark(album.id, item);
  }
  const lookup = {
    projectId: p.id,
    peer: other.id,
    id: base.id,
    review: base.review,
  };
  const first = years.anotherAlbumYear(lookup);
  expect(first?.sources.map((s) => s.year)).toEqual([1934, 1939]);
  expect(first?.nextAfter).toBe(albums[11].id);
  const second = years.anotherAlbumYear({ ...lookup, after: first!.nextAfter });
  expect(second?.sources.map((s) => s.year)).toEqual([1934, 1937, 1939]);
  expect(second?.sources[1].projectId).toBe(albums[12].id);
  expect(years.anotherAlbumYear({ ...lookup, id: hash("wrong") })).toBeNull();
});
