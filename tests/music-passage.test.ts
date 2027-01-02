import { plainLook } from "../src/agent/types";
import { readDraftFile, writeDraftFile } from "../src/draft-file";
import { expect, test } from "vitest";
import { clean, move } from "../src/arrange";
import { roll, rollLimits } from "../src/cutting";
import { answerChoices, keepShot, momentAt } from "../src/kept-moment";
import { firstReturnShot, musicPauses, setMusicPassage } from "../src/mix";
import { changedAnswerPhoto } from "../src/proposal-answer";
import { compile, edit } from "../src/server/editorial/bounds";
import { captionProject } from "./caption-project";

const project = captionProject();
const catalog = project.catalog!;
const baseline = clean(project.edl!);
const pause = { inFrame: 63, outFrame: 87 };

test("select original frames across acts, keep them through a roll, and restore the previous mix", () => {
  const acts = setMusicPassage(baseline, 1, pause);
  expect(musicPauses(acts.flat())).toEqual([{ start: 73, end: 97 }]);
  expect(clean(compile({ acts }, catalog, 4))).toEqual(acts);
  expect(musicPauses(roll(acts, 1, 15, 300).flat())).toEqual([
    { start: 73, end: 97 },
  ]);
  expect(musicPauses([{ ...acts[1][0], inFrame: 66, outFrame: 100 }])).toEqual([
    { start: 0, end: 21 },
  ]);
  expect(firstReturnShot([{ ...acts[1][0], outFrame: 99 }])).toBe(0);
  expect(musicPauses([acts[1][0], { ...acts[2][0], muteMusic: true }])).toEqual(
    [{ start: 28, end: 75 }],
  );
  expect(setMusicPassage(acts, 2, undefined)).toEqual(baseline);
});

test("capture score transitions within an answer and refuse a changed pause in photo-only review", () => {
  const acts = setMusicPassage(baseline, 1, pause);
  const [answer] = answerChoices(acts.flat(), 1, catalog.clips[0]);
  expect(answer.answer?.mixChanges).toEqual([
    { at: 63, muteMusic: true },
    { at: 87, muteMusic: false },
  ]);
  expect(momentAt(acts.flat(), answer)).toBe(1);
  expect(momentAt(baseline.flat(), answer)).toBe(-1);
  const shot = keepShot(acts[1][0], catalog);
  expect(momentAt(baseline.flat(), shot)).toBe(-1);
  expect(
    changedAnswerPhoto(
      project.edl!,
      {
        acts: [
          baseline[0],
          [{ ...acts[1][0], cutawayPhotoId: "photo" }],
          acts[2],
        ],
      },
      "B",
    ),
  ).toBeUndefined();
});

test("reject reversed, fractional and out-of-source pauses and never select across different recordings", () => {
  for (const invalid of [
    { inFrame: 70, outFrame: 70 },
    { inFrame: 65.5, outFrame: 70 },
    { inFrame: 60, outFrame: 301 },
  ]) {
    expect(() =>
      compile(
        {
          acts: [
            baseline[0],
            [{ ...baseline[1][0], musicPause: invalid }],
            baseline[2],
          ],
        },
        catalog,
        4,
      ),
    ).toThrow();
  }
  expect(() =>
    setMusicPassage(baseline, 1, { inFrame: 34, outFrame: 70 }),
  ).toThrow();
});

test("reopen a draft with undo and replace a source without carrying its pause", () => {
  const acts = setMusicPassage(baseline, 1, pause);
  const previous = {
    selection: 1,
    edit: { name: "", missing: [], finish: plainLook, acts: baseline },
  };
  const current = { selection: 2, edit: { ...previous.edit, acts } };
  const copy = readDraftFile(
    project,
    writeDraftFile(project, current, previous),
  );
  expect(copy.current.edit.acts).toEqual(acts);
  expect(copy.previous?.edit.acts).toEqual(baseline);
  const edl = compile({ acts }, catalog, 4);
  const replaced = edit(edl, catalog, {
    projectId: project.id,
    expectedRevision: 4,
    commandId: "replace",
    action: "edit",
    cutId: "1-0",
    change: { op: "replace", clipId: "intro", start: 110 },
  });
  expect(replaced.acts[1][0]).not.toHaveProperty("musicPause");
  expect(replaced.acts[2][0].musicPause).toEqual(pause);
  const invalid = JSON.parse(writeDraftFile(project, current));
  invalid.current.acts[1][0].musicPause.outFrame = 301;
  expect(() => readDraftFile(project, JSON.stringify(invalid))).toThrow();
});

test("editing a range preserves a neighbouring pause after independently edited shots are joined", () => {
  const first = { inFrame: 46, outFrame: 55 };
  const second = { inFrame: 83, outFrame: 91 };
  const joined = [
    baseline[0],
    [{ ...baseline[1][0], musicPause: first }],
    [{ ...baseline[2][0], musicPause: second }],
  ];
  expect(setMusicPassage(joined, 1)[2]).toEqual(joined[2]);
  expect(setMusicPassage(joined, 2, { inFrame: 80, outFrame: 94 })[1]).toEqual(
    joined[1],
  );
});

test("a roll cannot erase either pause after independently edited recordings are joined", () => {
  const separated = move(baseline, 0, 1);
  const left = setMusicPassage(separated, 0, { inFrame: 66, outFrame: 73 });
  const both = setMusicPassage(left, 2, { inFrame: 79, outFrame: 90 });
  const joined = move(both, 0, 1);
  const windows = [
    { start: 76, end: 83 },
    { start: 89, end: 100 },
  ];
  expect(musicPauses(joined.flat())).toEqual(windows);
  expect(rollLimits(joined.flat(), 1, 300)).toEqual({
    min: -2,
    max: 4,
    musicPauseLimited: true,
  });
  for (const delta of [-9, -3, 5, 15])
    expect(roll(joined, 1, delta, 300)).toBe(joined);
  for (const delta of [-2, -1, 1, 4]) {
    const next = roll(joined, 1, delta, 300);
    expect(next[1][0].outFrame).toBe(75 + delta);
    expect(
      musicPauses(compile({ acts: next }, catalog, 4).acts.flat()),
    ).toEqual(windows);
  }
});

test.each([
  {
    name: "overlapping source ranges",
    left: { musicPause: { inFrame: 68, outFrame: 81 } },
    right: { musicPause: { inFrame: 70, outFrame: 84 } },
    min: -5,
    max: 6,
  },
  {
    name: "a pause in a trimmed handle",
    left: { musicPause: { inFrame: 78, outFrame: 81 } },
    right: {},
    min: -25,
    max: 3,
  },
  {
    name: "a whole-shot pause adjoining a partial pause",
    left: { muteMusic: true },
    right: { musicPause: { inFrame: 70, outFrame: 80 } },
    min: -5,
    max: 5,
  },
])(
  "rolling across $name preserves every scored frame",
  ({ left, right, min, max }) => {
    const acts = [
      baseline[0],
      [{ ...baseline[1][0], ...left }],
      [{ ...baseline[2][0], ...right }],
    ];
    const windows = musicPauses(acts.flat());
    expect(rollLimits(acts.flat(), 1, 300)).toEqual({
      min,
      max,
      musicPauseLimited: true,
    });
    for (const delta of [min, max]) {
      const next = roll(acts, 1, delta, 300);
      expect(next[1][0].outFrame).toBe(75 + delta);
      expect(musicPauses(next.flat())).toEqual(windows);
    }
  },
);
