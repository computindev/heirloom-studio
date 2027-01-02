import { plainLook } from "../src/agent/types";
import { readDraftFile, writeDraftFile } from "../src/draft-file";
import { expect, test } from "vitest";
import { clean, ideas, move } from "../src/arrange";
import { roll, rollLimits } from "../src/cutting";
import {
  answerChoices,
  keepShot,
  momentAt,
  sameMoment,
  momentConflict,
} from "../src/kept-moment";
import { firstReturnShot, musicPauses, setMusicPassage } from "../src/mix";
import { changedAnswerPhoto } from "../src/proposal-answer";
import { compile, edit, withMoment } from "../src/server/editorial/bounds";
import { applyPlan } from "../src/server/agent/apply";
import { localPlan } from "../src/server/agent/local";
import { suggestScene } from "../src/server/editorial/story";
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

test("reselecting the same source and start preserves the existing music decision", () => {
  const piece = {
    ...baseline[1][0],
    keepOriginalAudio: false,
    musicPause: { inFrame: 63, outFrame: 70 },
  };
  const edl = compile(
    { acts: [baseline[0], [piece], baseline[2]] },
    catalog,
    4,
  );
  const next = edit(edl, catalog, {
    projectId: project.id,
    expectedRevision: 4,
    commandId: "same",
    action: "edit",
    cutId: "1-0",
    change: { op: "replace", clipId: piece.clipId, start: piece.inFrame },
  });
  expect(next.acts).toEqual(edl.acts);
});

function sharedPauseProject() {
  const p = captionProject(null, { voice: [] });
  p.musicFrames = p.targetFrames;
  p.edl = compile(
    { acts: setMusicPassage(baseline, 1, pause) },
    p.catalog!,
    p.revision,
  );
  return p;
}

test.each(["con música", "solo música"])(
  "the selected shot regains its score through both director entry points: %s",
  (request) => {
    const p = sharedPauseProject();
    const before = clean(p.edl!);
    const proposal = applyPlan(p, localPlan(request + " en la toma 2", 1, 3));
    const direct = suggestScene(p.edl!, p.catalog!, "1-0", request);
    expect(proposal.candidate).toBeDefined();
    for (const acts of [proposal.candidate!.acts, clean(direct)]) {
      expect(acts[0]).toEqual(before[0]);
      expect(acts[2]).toEqual(before[2]);
      expect(acts[1][0]).not.toHaveProperty("musicPause");
      expect(acts[1][0].keepOriginalAudio).toBe(request === "con música");
      expect(musicPauses(acts.flat())).toEqual([{ start: 85, end: 97 }]);
    }
    expect(clean(p.edl!)).toEqual(before);
  },
);

test.each(["con música", "solo música"])(
  "a film-wide recipe restores the score in all partial pauses: %s",
  (request) => {
    const p = sharedPauseProject();
    const versions = ideas(p, request);
    expect(versions.length).toBeGreaterThan(0);
    for (const version of versions) {
      expect(musicPauses(version.acts.flat())).toEqual([]);
      expect(version.missing).toEqual([]);
    }
  },
);

test("explicit score restoration respects the saved protected mix and reports an unapplied whole-film request", () => {
  const p = sharedPauseProject();
  const mark = keepShot(p.edl!.acts[1][0], p.catalog!);
  p.edl = { ...p.edl!, keptMoment: mark };
  expect(() =>
    applyPlan(p, localPlan("con música en la toma 2", 1, 3)),
  ).toThrow(expect.objectContaining({ reason: momentConflict }));
  expect(() => suggestScene(p.edl!, p.catalog!, "1-0", "con música")).toThrow(
    expect.objectContaining({ reason: momentConflict }),
  );
  const versions = ideas(p, "con música");
  expect(versions.length).toBeGreaterThan(0);
  for (const version of versions) {
    expect(momentAt(version.acts.flat(), mark)).toBeGreaterThanOrEqual(0);
    expect(version.missing).toContain(
      "cambio de sonido · se conserva la mezcla de cada toma",
    );
  }
});

test("a new pause either side of a protected voice cannot fade music inside it", () => {
  const [mark] = answerChoices(baseline.flat(), 1, catalog.clips[0]);
  const edgeCases = [
    { inFrame: 35, outFrame: 40 },
    { inFrame: 105, outFrame: 109 },
  ];
  for (const near of edgeCases) {
    const edited = setMusicPassage(baseline, 1, near);
    expect(momentAt(edited.flat(), mark)).toBe(-1);
    expect(() =>
      withMoment(compile({ acts: edited }, catalog, 4), catalog, mark),
    ).toThrow();
    const [preserveFade] = answerChoices(edited.flat(), 1, catalog.clips[0]);
    expect(momentAt(edited.flat(), preserveFade)).toBe(1);
    expect(momentAt(baseline.flat(), preserveFade)).toBe(-1);
    expect(momentAt(roll(edited, 1, 3, 300).flat(), preserveFade)).toBe(1);
  }
});

test("a whole shot tracks the return of music from an adjacent recording", () => {
  const pieces = baseline.flat();
  const cleanMark = keepShot(pieces[1], catalog);
  const outside = setMusicPassage(baseline, 0, { inFrame: 63, outFrame: 81 });
  const shifted = setMusicPassage(baseline, 0, { inFrame: 63, outFrame: 80 });
  expect(momentAt(outside.flat(), cleanMark)).toBe(-1);
  expect(momentAt(shifted.flat(), cleanMark)).toBe(1);
  const marked = keepShot(outside[1][0], catalog, outside.flat());
  expect(momentAt(outside.flat(), marked)).toBe(1);
  expect(momentAt(shifted.flat(), marked)).toBe(-1);
  expect(sameMoment(marked, cleanMark)).toBe(false);
});

test("only the score fade near the saved words matters, even with a legacy pin", () => {
  const pieces = baseline.flat();
  const [mark] = answerChoices(pieces, 1, catalog.clips[0]);
  const legacy = { ...mark };
  Reflect.deleteProperty(legacy, "scoreEdges");
  const wholeIntro = [{ ...pieces[0], muteMusic: true }, ...pieces.slice(1)];
  // Earlier releases allowed full-shot music choices next to a pin.
  expect(momentAt(wholeIntro, legacy)).toBe(1);
  const partial = setMusicPassage(baseline, 1, { inFrame: 35, outFrame: 40 });
  expect(momentAt(partial.flat(), legacy)).toBe(-1);
  const quieter = setMusicPassage(baseline, 1, { inFrame: 37, outFrame: 109 });
  const [onlyVoice] = answerChoices(quieter.flat(), 1, catalog.clips[0]);
  const dry = pieces.map((c) => ({ ...c, muteMusic: true }));
  expect(momentAt(dry, onlyVoice)).toBe(1);
  const moreTime = pieces.map((c, i) =>
    i === 2 ? { ...c, outFrame: 130 } : c,
  );
  expect(
    momentAt(
      moreTime.map((c, i) =>
        i === 2 ? { ...c, musicPause: { inFrame: 115, outFrame: 122 } } : c,
      ),
      mark,
    ),
  ).toBe(-1);
  expect(
    momentAt(
      moreTime.map((c, i) =>
        i === 2 ? { ...c, musicPause: { inFrame: 116, outFrame: 122 } } : c,
      ),
      mark,
    ),
  ).toBe(1);
});
