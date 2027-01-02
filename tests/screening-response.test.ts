import { expect, test } from "vitest";
import { captionProject } from "./caption-project";
import { answerChoices, keepShot } from "../src/kept-moment";
import { clean } from "../src/arrange";
import { pictureWindow } from "../src/picture-window";
import {
  readScreeningResponse,
  screeningPoint,
  matchesScreeningCopy,
} from "../src/screening-response";
import type { ScreeningCopy } from "../src/server/functions/screening-copy";

const copy: ScreeningCopy = {
  movieId: "final.mp4",
  runId: "r",
  revision: 3,
  frames: 180,
  seconds: 6.016,
  sha256: "f".repeat(64),
  masterSha256: "e".repeat(64),
};
const response = {
  format: "heirloom.screening-response.v1",
  sha256: copy.sha256,
  preference: "other",
  marks: [
    { seconds: 5.5, choice: "skip" },
    { seconds: 3, choice: "keep" },
  ],
};
const read = (override: Record<string, unknown> = {}) =>
  readScreeningResponse(JSON.stringify({ ...response, ...override }), copy);

test("a relative's choice is specific to the downloaded bytes, including legacy copies", () => {
  expect(read()).toEqual({
    preference: "other",
    marks: [...response.marks].reverse(),
  });
  expect(() => read({ sha256: copy.masterSha256 })).toThrow(/otra/i);
  expect(read({ preference: "this", marks: [] })).toEqual({
    preference: "this",
    marks: [],
  });
  expect(read({ preference: null, marks: [] })).toEqual({
    preference: null,
    marks: [],
  });
  const marks = Array.from({ length: 100 }, (_, i) => ({
    choice: "keep",
    seconds: i / 100,
  }));
  expect(read({ marks }).marks).toHaveLength(100);
  expect(() =>
    read({ marks: [...marks, { seconds: 1, choice: "keep" }] }),
  ).toThrow();
  expect(
    read({
      marks: [
        { seconds: 0, choice: "keep" },
        { seconds: copy.seconds, choice: "skip" },
      ],
    }).marks,
  ).toHaveLength(2);
});

test("only the viewer's bounded format is accepted, without free text or duplicate times", () => {
  for (const extra of [
    { format: "heirloom.screening-response.v2" },
    { sha256: "" },
    { sha256: copy.sha256.toUpperCase() },
    { preference: 0 },
    { preference: "none" },
    { marks: {} },
    { marks: [null] },
    { marks: [{ choice: "keep", seconds: 1, reviewer: "xx" }] },
    { marks: [{ choice: "keep", seconds: null }] },
    { marks: [{ choice: "keep", seconds: "2" }] },
    { marks: [{ choice: "skip", seconds: copy.seconds + 0.0001 }] },
    { marks: [{ choice: "skip", seconds: -1 }] },
    { marks: [{ choice: "delete", seconds: 2 }] },
    {
      marks: [
        { choice: "skip", seconds: 1 },
        { choice: "keep", seconds: 1 },
      ],
    },
    { note: "xx" },
  ])
    expect(() => read(extra)).toThrow();
  for (const raw of [
    "",
    "null",
    "[]",
    JSON.stringify(response).replace("5.5", "1e999"),
    " ".repeat(32768) + JSON.stringify(response),
  ])
    expect(() => readScreeningResponse(raw, copy)).toThrow();
});

function film() {
  const p = captionProject();
  p.protectVoices = true;
  p.catalog = {
    ...p.catalog!,
    clips: [
      ...p.catalog!.clips,
      {
        ...p.catalog!.clips[1],
        clipId: "photo",
        photo: true,
        hasAudio: false,
        frames: 120,
      },
    ],
  };
  const [lead, voice, last] = p.edl!.acts.flat();
  const acts = [
    [{ ...lead, inFrame: 0, outFrame: 30 }],
    [
      {
        ...voice,
        inFrame: 10,
        outFrame: 130,
        cutawayPhotoId: "photo",
        muteMusic: true,
        originalReduction: 6 as const,
      },
    ],
    [{ ...last, inFrame: 100, outFrame: 130 }],
  ] as const;
  const [mark] = answerChoices(acts.flat(), 1, p.catalog.clips[0]);
  expect(mark?.answer).toMatchObject({ inFrame: 40, outFrame: 105 });
  p.edl = { ...p.edl!, acts, durationFrames: 180, keptMoment: mark };
  p.output = {
    ...p.output!,
    frames: 180,
    receipt: {
      ...p.output!.receipt!,
      final: {
        ...p.output!.receipt!.final,
        sha256: copy.masterSha256,
        frames: 180,
      },
    },
  };
  return p;
}

test("a replacement movie, run or unapproved revision is never the same screening", () => {
  const p = film();
  expect(matchesScreeningCopy(p, copy)).toBe(true);
  expect(matchesScreeningCopy(p, null)).toBe(false);
  for (const patch of [
    { masterSha256: copy.sha256 },
    { frames: 170 },
    { runId: "other" },
    { revision: 4 },
    { movieId: "different" },
    { seconds: 0 },
    { seconds: NaN },
    { sha256: "" },
  ])
    expect(matchesScreeningCopy(p, { ...copy, ...patch })).toBe(false);
  for (const changed of [
    { ...p, proposal: p.edl },
    { ...p, proposalId: "other" },
    { ...p, revision: 2 },
    { ...p, output: undefined },
    { ...p, edl: undefined },
    { ...p, run: { ...p.run, status: "queued" as const } },
  ])
    expect(matchesScreeningCopy(changed, copy)).toBe(false);
});

test("only the photo over the selected protected answer may be tried in a draft", () => {
  const p = film(),
    original = JSON.stringify(p);
  const keep = (frame: number) =>
    screeningPoint(p, { choice: "keep", seconds: frame / 30 });
  const start = keep(60);
  expect(start).toMatchObject({ frame: 60, index: 1, offset: 30 });
  expect(start.trial?.range).toEqual({ start: 60, end: 120 });
  const next = clean(p.edl!);
  next[1][0] = {
    clipId: "voice",
    inFrame: 10,
    outFrame: 130,
    keepOriginalAudio: true,
    originalReduction: 6,
    muteMusic: true,
  };
  expect(start.trial?.acts).toEqual(next);
  expect(keep(119).trial).toBeDefined();
  const at = (seconds: number) =>
    screeningPoint(p, { choice: "keep", seconds });
  // Chromium displays a new frame at 4.1 but can save 4.099999.
  expect(at(4.099999).frame).toBe(123);
  expect(at(4.099998).frame).toBe(122);
  expect(at(1.999999).trial).toBeDefined();
  expect(at(3.999999).trial).toBeUndefined();
  expect(at(3.999998).trial).toBeDefined();
  for (const at of [0, 30, 59, 120, 121, 149, 150, 179, 180])
    expect(keep(at).trial).toBeUndefined();
  expect(
    screeningPoint(p, { choice: "keep", seconds: copy.seconds }),
  ).toMatchObject({ frame: 179, index: 2, offset: 29 });
  expect(
    screeningPoint(p, { choice: "skip", seconds: 2 }).trial,
  ).toBeUndefined();
  expect(JSON.stringify(p)).toBe(original);
  // This timestamp is inside the same source interval but belongs to a repeat.
  const again: typeof p = {
    ...p,
    edl: {
      ...p.edl!,
      durationFrames: 300,
      acts: [
        p.edl!.acts[0],
        p.edl!.acts[1],
        [...p.edl!.acts[1], ...p.edl!.acts[2]],
      ],
    },
  };
  expect(
    screeningPoint(again, { choice: "keep", seconds: 6.05 }).trial,
  ).toBeUndefined();
  const mark = p.edl!.keptMoment!;
  for (const changed of [
    undefined,
    keepShot(next[1][0], p.catalog!),
    { ...mark, sourceHash: "changed" },
    { ...mark, inFrame: 48 },
  ]) {
    p.edl = { ...p.edl!, keptMoment: changed };
    expect(keep(66).trial).toBeUndefined();
  }
});

test("a photo remains when the mark is in the surrounding breath, or outside the actual still", () => {
  const p = film(),
    catalog = p.catalog!,
    edl = p.edl!;
  const source = {
    ...catalog.clips[0],
    transcript: [{ inFrame: 61, outFrame: 89, text: "Sí, mamá" }],
  };
  const [withContext] = answerChoices(edl.acts.flat(), 1, source, true);
  expect(withContext.inFrame).toBeLessThan(61);
  p.edl = { ...edl, keptMoment: withContext };
  p.catalog = {
    ...catalog,
    clips: [source, catalog.clips[1], { ...catalog.clips[2], frames: 30 }],
  };
  const keep = (frame: number) =>
    screeningPoint(p, { choice: "keep", seconds: frame / 30 });
  expect(keep(80).trial).toBeUndefined();
  expect(keep(81).trial?.range).toEqual({ start: 75, end: 105 });
  expect(keep(104).trial).toBeDefined();
  expect(keep(105).trial).toBeUndefined();
});

test("picture comparison includes the entire answer, centers the camera on the same frames and stops at a cut", () => {
  const p = film();
  expect(pictureWindow(p, 1)).toEqual({
    from: 30,
    to: 150,
    start: 60,
    end: 120,
    source: 40,
    clipId: "voice",
  });
  for (const index of [-1, 0, 1.5, 2, 3, NaN])
    expect(pictureWindow(p, index)).toBeUndefined();
  expect(pictureWindow({ ...p, edl: undefined }, 1)).toBeUndefined();
  const e = p.edl!;
  expect(
    pictureWindow({ ...p, edl: { ...e, keptMoment: undefined } }, 1),
  ).toBeUndefined();
  const again: typeof p = {
    ...p,
    edl: {
      ...e,
      durationFrames: 300,
      acts: [e.acts[0], e.acts[1], [...e.acts[1], ...e.acts[2]]],
    },
  };
  expect(pictureWindow(again, 2)).toBeUndefined();
});
