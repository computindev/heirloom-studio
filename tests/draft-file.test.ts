import { expect, test } from "vitest";
import { clean } from "../src/arrange";
import { archivalSilence } from "../src/archival-silence";
import {
  readDraftFile,
  writeDraftFile,
  invalidDraftFile,
  staleDraftFile,
  draftFileLimit,
} from "../src/draft-file";
import { recover, type EditStep } from "../src/draft";
import { answerChoices, keepShot } from "../src/kept-moment";
import { captionProject } from "./caption-project";

function fixture() {
  const p = captionProject();
  const acts = clean(p.edl!);
  const current: EditStep = {
    selection: 1,
    edit: {
      name: "Never include the creative request",
      missing: ["Never include unconfirmed subjects"],
      finish: {
        title: "",
        lowerTitle: false,
        credit: "Créditos de hoy",
        color: "silver",
        dissolve: false,
      },
      acts,
    },
  };
  const previous: EditStep = {
    selection: 0,
    edit: {
      ...current.edit,
      finish: { ...current.edit.finish, title: "Withdrawn title" },
      keptMoment: keepShot(acts[0][0], p.catalog!),
    },
  };
  return { p, current, previous };
}

test("an ordinary copy contains only the selected decisions and preserves an explicitly cleared title and released shot", () => {
  const { p, current, previous } = fixture();
  p.edl = { ...p.edl!, keptMoment: previous.edit.keptMoment };
  const raw = writeDraftFile(p, current);
  expect(JSON.parse(raw)).not.toHaveProperty("previous");
  for (const privateText of [
    previous.edit.finish.title,
    p.name,
    p.folderId,
    current.edit.name,
    current.edit.missing[0],
    "¿Cómo estás",
    "sourceHash",
    "proxyId",
    "cutId",
    "transcript",
  ])
    expect(raw).not.toContain(privateText);
  const restored = readDraftFile(p, raw);
  expect(restored.current.selection).toBe(1);
  expect(restored.current.edit).toMatchObject({
    finish: current.edit.finish,
    acts: current.edit.acts,
    missing: [],
  });
  expect(restored.current.edit.keptMoment).toBeUndefined();
  expect(restored.previous).toBeUndefined();
});

test("an explicitly included undo step has its own selection, finish and source-bound protection", () => {
  const { p, current, previous } = fixture();
  const restored = readDraftFile(p, writeDraftFile(p, current, previous));
  expect(restored.previous).toMatchObject({
    selection: previous.selection,
    edit: {
      acts: previous.edit.acts,
      keptMoment: previous.edit.keptMoment,
      finish: previous.edit.finish,
    },
  });
});

test("an extended archival edit and its shorter prior decision reopen without a music track", () => {
  const { p, current } = fixture();
  p.musicId = archivalSilence;
  const previous = {
    ...current,
    edit: {
      ...current.edit,
      acts: current.edit.acts.map((act) =>
        act.map((cut) => ({ ...cut, keepOriginalAudio: false })),
      ),
    },
  };
  const extended = structuredClone(previous);
  extended.edit.acts[2][0].outFrame += 15;
  const raw = writeDraftFile(p, extended, previous);
  const restored = readDraftFile(p, raw);
  expect(restored.current.edit.acts).toEqual(extended.edit.acts);
  expect(restored.previous?.edit.acts).toEqual(previous.edit.acts);
  expect(() =>
    readDraftFile({ ...p, musicId: "track", musicFrames: 120 }, raw),
  ).toThrow(invalidDraftFile);
});

test("the file belongs to exactly one project, catalog and revision in either direction", () => {
  const { p, current } = fixture();
  const raw = writeDraftFile(p, current);
  for (const other of [
    {
      ...p,
      id: "same-shots-elsewhere",
      catalog: { ...p.catalog!, projectId: "same-shots-elsewhere" },
    },
    { ...p, catalog: { ...p.catalog!, projectId: "other-owner" } },
    { ...p, edl: { ...p.edl!, revision: p.revision + 1 } },
    { ...p, revision: p.revision + 1 },
    { ...p, revision: p.revision - 1 },
    { ...p, edl: { ...p.edl!, catalogHash: "replaced" } },
  ])
    expect(() => readDraftFile(other, raw)).toThrow(staleDraftFile);
});

test("reject both steps atomically, malformed files, excessive input, bad ranges and changed source protection", () => {
  const { p, current, previous } = fixture();
  const raw = writeDraftFile(p, current, previous);
  const doc = JSON.parse(raw);
  for (const bad of [
    "{",
    "x".repeat(draftFileLimit + 1),
    JSON.stringify({ ...doc, format: "other" }),
    JSON.stringify({ ...doc, current: { ...doc.current, selection: -1 } }),
    JSON.stringify({ ...doc, previous: { ...doc.previous, selection: 3 } }),
    JSON.stringify({ ...doc, current: { ...doc.current, durationFrames: 0 } }),
    raw.replace('"sourceHash":"original"', '"sourceHash":"another"'),
    raw.replace('"inFrame":53', '"inFrame":99999'),
  ])
    expect(() => readDraftFile(p, bad)).toThrow(invalidDraftFile);
});

test("only offer a download when both the current edit and the chosen undo step can reopen", () => {
  const { p, current, previous } = fixture();
  expect(() =>
    writeDraftFile(p, current, { ...previous, selection: 800 }),
  ).toThrow(invalidDraftFile);
  expect(() =>
    writeDraftFile({ ...p, revision: p.revision + 1 }, current),
  ).toThrow(staleDraftFile);
});

test("no imported draft step may introduce a microphone filter on other recordings", () => {
  const { p, current, previous } = fixture();
  const valid = writeDraftFile(p, current, previous);
  for (const name of ["current", "previous"]) {
    const parsed = JSON.parse(valid);
    parsed[name].finish.reduceWind = true;
    expect(() => readDraftFile(p, JSON.stringify(parsed))).toThrow(
      invalidDraftFile,
    );
  }
});

test("a shortened reply retains its protection in tab recovery and the private file", () => {
  const { p, current } = fixture();
  p.musicFrames = 120;
  const shorter = structuredClone(current);
  shorter.edit.acts[2][0] = { ...shorter.edit.acts[2][0], outFrame: 105 };
  const [answer] = answerChoices(
    current.edit.acts.flat(),
    1,
    p.catalog!.clips[0],
  );
  expect(answer?.answer).toBeDefined();
  shorter.edit.keptMoment = answer;
  const checkpoint = {
    ...shorter.edit,
    durationFrames: 115,
    revision: p.revision,
    catalogHash: p.edl!.catalogHash,
  };
  expect(recover(p, JSON.stringify(checkpoint))?.keptMoment).toEqual(answer);
  const reopened = readDraftFile(p, writeDraftFile(p, shorter, current));
  expect(reopened.current.edit.keptMoment).toEqual(answer);
});

test("a shorter copy retains its undo and respects the score limit on the same revision", () => {
  const { p, current } = fixture();
  p.musicFrames = 120;
  const shorter = structuredClone(current);
  shorter.edit.acts[2][0] = { ...shorter.edit.acts[2][0], outFrame: 105 };
  const reopened = readDraftFile(p, writeDraftFile(p, shorter, current));
  expect(reopened.current.edit.acts[2][0].outFrame).toBe(105);
  expect(reopened.previous?.edit.acts[2][0].outFrame).toBe(110);
  expect(() => writeDraftFile({ ...p, musicFrames: 114 }, shorter)).toThrow(
    invalidDraftFile,
  );
});
