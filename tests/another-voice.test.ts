import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { captionProject } from "./caption-project";
import { hash } from "../src/server/editorial/bounds";
import {
  clearVoiceSuggestion,
  writeStore,
} from "../src/server/editorial/year-store";
import { decodeNotes, emptyNotes } from "../src/server/editorial/years";
import { findProject, root } from "../src/server/jobs/db";
import {
  changeVoiceIdea,
  currentVoicePassage,
  readVoiceIdea,
} from "../src/server/functions/unheard.server";

vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () => new Request("http://localhost"),
  setResponseHeader: vi.fn(),
}));
vi.mock("../src/server/jobs/db", () => ({
  root: process.env.WORKSPACE_ROOT!,
  findProject: vi.fn(),
  matchesCurrentPublishedEdit: () => true,
  mediaFile: () => join(process.env.WORKSPACE_ROOT!, "sample.mp4"),
}));
vi.mock("../src/server/chapters/store", () => ({ library: vi.fn() }));

const consent = hash("catalog");
const original = hash("original");
function album() {
  const p = captionProject(null, {
    sourceHash: original,
    frames: 1200,
    voice: [
      { inFrame: 240, outFrame: 360 },
      // A distinct cue whose padded preview would replay the first dismissal.
      { inFrame: 410, outFrame: 500 },
      { inFrame: 750, outFrame: 820 },
    ],
  });
  p.protectVoices = true;
  p.catalog = {
    ...p.catalog!,
    clips: [
      p.catalog!.clips[0],
      { ...p.catalog!.clips[1], sourceHash: "intro-original" },
    ],
  };
  p.edl = { ...p.edl!, catalogHash: consent };
  return p;
}

let p = album();
beforeEach(() => {
  mkdirSync(root, { recursive: true });
  rmSync(join(root, "private-years.sqlite"), { force: true });
  writeFileSync(join(root, "sample.mp4"), "test proxy");
  p = album();
  vi.mocked(findProject).mockReturnValue(p);
});
const choose = () =>
  changeVoiceIdea({
    kind: "choose",
    version: readVoiceIdea().version,
    album: {
      projectId: p.id,
      catalog: p.edl!.catalogHash,
      movieId: p.output!.id,
    },
  });
const act = (kind: string, version: number, key: string) =>
  changeVoiceIdea({ kind, version, key });
const dismiss = () => {
  const current = readVoiceIdea();
  act("dismiss", current.version, current.suggestion!.key);
  return readVoiceIdea();
};

test("dismissal pauses until the owner asks for another distinct passage, then only explicit undo can replay it", () => {
  expect(readVoiceIdea().suggestion).toBeNull();
  choose();
  const one = readVoiceIdea().suggestion!;
  expect(one).toMatchObject({ clipId: "voice", inFrame: 210, outFrame: 387 });
  const paused = dismiss();
  expect(paused).toMatchObject({
    suggestion: null,
    hidden: one.key,
    another: expect.any(String),
  });
  expect(JSON.stringify(paused)).not.toMatch(
    /sourceHash|inFrame|clipId|original/,
  );
  expect(
    currentVoicePassage(
      one.playback,
      p.id,
      one.clipId,
      one.inFrame,
      one.outFrame,
    ),
  ).toBe(false);
  expect(act("another", paused.version, one.key)).toBeNull();
  act("another", paused.version, paused.another!);
  expect(act("another", paused.version, paused.another!)).toBeNull();
  const two = readVoiceIdea().suggestion!;
  expect(two).toMatchObject({ clipId: "voice", inFrame: 720, outFrame: 847 });
  expect(
    currentVoicePassage(
      two.playback,
      p.id,
      two.clipId,
      two.inFrame,
      two.outFrame,
    ),
  ).toBe(true);
  const empty = dismiss();
  expect(empty).toMatchObject({
    suggestion: null,
    hidden: two.key,
    another: null,
  });
  act("restore", empty.version, empty.hidden!);
  expect(readVoiceIdea().suggestion?.key).toBe(two.key);
  expect(readVoiceIdea().suggestion?.playback).not.toBe(two.playback);
});

test("a changed publication or newly excluded recording invalidates an outstanding alternative", () => {
  choose();
  const paused = dismiss();
  p.output = { ...p.output!, id: "new.mp4" };
  expect(act("another", paused.version, paused.another!)).toBeNull();
  const refreshed = readVoiceIdea();
  expect(refreshed.another).not.toBe(paused.another);
  writeStore(root, (db) =>
    db.prepare("INSERT INTO memories VALUES(?,1,?)").run(
      p.id,
      JSON.stringify(
        decodeNotes({
          ...emptyNotes,
          entries: [
            {
              sourceHash: original,
              year: 2000,
              event: "Prueba",
              evidence: "Nota privada",
              exclude: true,
            },
          ],
        }),
      ),
    ),
  );
  expect(act("another", refreshed.version, refreshed.another!)).toBeNull();
  expect(readVoiceIdea()).toMatchObject({ suggestion: null, another: null });
});

test("a new edit including a dismissal can only surface the next recording on an explicit request", () => {
  choose();
  const paused = dismiss();
  const baseline = p.edl!;
  p.edl = {
    ...baseline,
    acts: [
      baseline.acts[0],
      baseline.acts[1],
      [{ ...baseline.acts[2][0], inFrame: 200, outFrame: 390 }],
    ],
  };
  p.output = { ...p.output!, id: "revised.mp4" };
  expect(act("restore", paused.version, paused.hidden!)).toBeNull();
  const later = readVoiceIdea();
  expect(later).toMatchObject({
    version: paused.version,
    hidden: null,
    paused: true,
    another: expect.any(String),
    suggestion: null,
  });
  act("another", later.version, later.another!);
  expect(readVoiceIdea().suggestion?.at).toBe(750);
  p.edl = baseline;
  expect(readVoiceIdea().suggestion?.at).toBe(750);
});

test("an older digest-only dismissal stays private and can advance only on an exact match", () => {
  const key = hash([p.id, original, 210, 387]);
  writeStore(root, (db) => {
    db.exec(
      "CREATE TABLE voice_suggestion(id INTEGER PRIMARY KEY, version INTEGER, project TEXT, catalog TEXT, dismissed TEXT)",
    );
    db.prepare("INSERT INTO voice_suggestion VALUES(1,7,?,?,?)").run(
      p.id,
      consent,
      key,
    );
  });
  const old = readVoiceIdea();
  expect(old).toMatchObject({
    suggestion: null,
    hidden: key,
    another: expect.any(String),
  });
  act("another", old.version, old.another!);
  expect(readVoiceIdea().suggestion!.inFrame).toBe(720);
  // Restore the legacy record to exercise an edit made before migration.
  writeStore(root, (db) =>
    db
      .prepare("UPDATE voice_suggestion SET version=7, dismissed=? WHERE id=1")
      .run(key),
  );
  const baseline = p.edl!;
  p.edl = {
    ...baseline,
    acts: [
      baseline.acts[0],
      baseline.acts[1],
      [{ ...baseline.acts[2][0], inFrame: 200, outFrame: 380 }],
    ],
  };
  expect(readVoiceIdea()).toMatchObject({
    suggestion: null,
    hidden: null,
    another: null,
    paused: true,
  });
  expect(act("another", old.version, old.another!)).toBeNull();
  expect(act("restore", old.version, key)).toBeNull();
  expect(readVoiceIdea().suggestion).toBeNull();
  p.edl = baseline;
  act("restore", old.version, key);
  expect(readVoiceIdea().suggestion?.key).toBe(key);
  const paused = dismiss();
  act("another", paused.version, paused.another!);
  writeStore(root, (db) => clearVoiceSuggestion(db, p.id));
  expect(readVoiceIdea()).toMatchObject({
    project: null,
    suggestion: null,
    hidden: null,
    another: null,
  });
  choose();
  expect(readVoiceIdea().suggestion!.key).toBe(key);
});

test("re-indexing needs fresh consent and turning off forgets all dismissals", () => {
  choose();
  const first = readVoiceIdea().suggestion!;
  const hidden = dismiss();
  p.edl = { ...p.edl!, catalogHash: hash("reindexed") };
  expect(act("another", hidden.version, hidden.another!)).toBeNull();
  expect(act("restore", hidden.version, hidden.hidden!)).toBeNull();
  expect(readVoiceIdea()).toMatchObject({
    suggestion: null,
    another: null,
    hidden: null,
  });
  choose();
  expect(readVoiceIdea().suggestion?.key).toBe(first.key);
  const paused = dismiss();
  act("another", paused.version, paused.another!);
  const second = readVoiceIdea();
  const off = changeVoiceIdea({
    kind: "choose",
    version: second.version,
    album: null,
  });
  expect(off).toMatchObject({
    project: null,
    catalog: null,
    hidden: null,
    another: null,
    suggestion: null,
  });
  expect(act("dismiss", second.version, second.suggestion!.key)).toBeNull();
  choose();
  expect(readVoiceIdea().suggestion?.key).toBe(first.key);
});

test("bounded storage stops offering alternatives before any dismissal would be silently evicted", () => {
  const voice = Array.from({ length: 33 }, (_, i) => ({
    inFrame: 300 + 180 * i,
    outFrame: 360 + 180 * i,
  }));
  p.catalog = {
    ...p.catalog!,
    clips: [
      { ...p.catalog!.clips[0], voice, frames: 6500 },
      p.catalog!.clips[1],
    ],
  };
  choose();
  for (let i = 0; i < 32; i++) {
    expect(readVoiceIdea().suggestion!.at).toBe(voice[i].inFrame);
    const paused = dismiss();
    if (i < 31) {
      expect(paused.another).toEqual(expect.any(String));
      act("another", paused.version, paused.another!);
    } else {
      expect(paused).toMatchObject({
        suggestion: null,
        another: null,
        hidden: expect.any(String),
      });
      act("restore", paused.version, paused.hidden!);
      expect(readVoiceIdea().suggestion!.at).toBe(voice[i].inFrame);
    }
  }
});
