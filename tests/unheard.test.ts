import { expect, test } from "vitest";
import { captionProject } from "./caption-project";
import { clean, lengthOf } from "../src/arrange";
import { placeReply, insertReply } from "../src/keep-reply";
import { momentAt } from "../src/kept-moment";
import type { Catalog, Edl } from "../src/schemas/contracts";
import { unheard } from "../src/server/editorial/unheard";

type Clip = Catalog["clips"][number];
const first = { inFrame: 26, outFrame: 177 };
const next = { inFrame: 361, outFrame: 395 };
const reply = { inFrame: 406, outFrame: 435 };
const snow: Clip = {
  clipId: "road",
  sourceHash: "snow",
  frames: 873,
  hasAudio: true,
  proxyId: "road.mp4",
  keyframeIds: ["1", "2", "3"],
  description: "private",
  voice: [first, next, reply],
  transcript: [],
  laughter: null,
  emotionScore: null,
  visualQuality: null,
};
const cut = (
  a: number,
  b: number,
  keep = true,
  clipId = "road",
): Edl["acts"][number][number] => ({
  clipId,
  cutId: String(a),
  locked: false,
  inFrame: a,
  outFrame: b,
  keepOriginalAudio: keep,
});
const opening = cut(14, 193);
const find = (
  c: Clip = snow,
  extra: ReturnType<typeof cut>[] = [],
  others: Clip[] = [],
) => unheard([c, ...others], [opening, ...extra]);

test("one missed exchange includes a lead-in, a reply and a quiet tail without revealing the script", () => {
  const found = find();
  expect(found).toEqual({
    clipId: "road",
    inFrame: 331,
    outFrame: 462,
    at: 361,
  });
  expect(
    find({ ...snow, transcript: [{ ...next, text: "una frase de prueba" }] }),
  ).toEqual(found);
  expect(find({ ...snow, voice: [first, next] })).toBeUndefined();
  expect(
    find({ ...snow, voice: [first, { ...next, outFrame: 870 }] }),
  ).toBeUndefined();
  expect(
    find({ ...snow, voice: [first, { ...next, outFrame: 960 }] }),
  ).toBeUndefined();
});
test("never resurrect deliberately muted, partially used or already heard frames, including a duplicate", () => {
  expect(unheard([snow], [cut(14, 193, false)])).toBeUndefined();
  for (const cuts of [
    [cut(300, 483, false)],
    [cut(400, 490)],
    [cut(305, 381), cut(381, 505)],
    [cut(310, 340)],
  ]) {
    expect(find(snow, cuts)).toBeUndefined();
  }
  expect(
    find(snow, [cut(337, 456, true, "again")], [{ ...snow, clipId: "again" }]),
  ).toBeUndefined();
  expect(
    find(snow, [], [{ ...snow, clipId: "again", reservedVoice: [reply] }]),
  ).toBeUndefined();
});
test("treat silence, omitted words, irregular timing and sensitive material as reasons to hold the suggestion", () => {
  for (const edit of [
    { voice: null },
    { photo: true },
    { hasAudio: false },
    { reservedVoice: [first] },
    { transcript: [{ ...next, text: "No me grabes" }] },
    { transcript: [{ ...first, text: "Hola", intent: "delicate" as const }] },
    { transcript: [{ ...first, text: "Hola", omissionAfter: true }] },
    { transcript: [{ inFrame: 200, outFrame: 250, text: "prueba" }] },
    { voice: [{ inFrame: -1, outFrame: 1 }, first, next, reply] },
    { voice: [first, next, { inFrame: 470, outFrame: 470 }] },
  ])
    expect(find({ ...snow, ...edit })).toBeUndefined();
});
test("prefer a recording the film has used, keep exact source frames and skip excluded originals", () => {
  const other = {
    ...snow,
    clipId: "other",
    sourceHash: "other",
    voice: [{ inFrame: 90, outFrame: 270 }],
  };
  expect(unheard([other, snow], [opening])?.clipId).toBe("road");
  expect(unheard([other, snow], [opening], new Set(["snow"]))?.clipId).toBe(
    "other",
  );
  expect(
    unheard([other, snow], [opening], new Set(["snow", "other"])),
  ).toBeUndefined();
});
test("an unavailable recording can yield to a second eligible source", () => {
  const other = {
    ...snow,
    clipId: "other",
    sourceHash: "other",
    voice: [{ inFrame: 90, outFrame: 270 }],
  };
  expect(
    unheard([snow, other], [opening], new Set(), (clip) => clip === other)
      ?.clipId,
  ).toBe("other");
});

test("try the omitted reply after shot 14 of a finished three-minute edit", () => {
  const p = captionProject(null);
  p.musicId = "walzer-tender";
  // A short generated bed grows with the assembly, unlike an imported track.
  p.musicFrames = 5400;
  const clips = Array.from({ length: 39 }, (_, i) => ({
    ...snow,
    clipId: i === 13 ? snow.clipId : String(i),
    sourceHash: String(i),
  }));
  const photo = {
    ...snow,
    photo: true,
    hasAudio: false,
    clipId: "album",
    sourceHash: "album",
  };
  p.catalog = {
    ...p.catalog!,
    clips: [snow, ...clips.filter((c) => c.clipId !== snow.clipId), photo],
  };
  const cuts = clips.map((c, i) =>
    i === 13
      ? { ...opening, cutawayPhotoId: photo.clipId }
      : cut(0, i === 38 ? 152 : 137, false, c.clipId),
  );
  const mark = { ...cuts[13], sourceHash: snow.sourceHash };
  p.edl = {
    ...p.edl!,
    durationFrames: 5400,
    keptMoment: mark,
    acts: [
      [cuts[0], ...cuts.slice(1, 13)],
      [cuts[13], ...cuts.slice(14, 26)],
      [cuts[26], ...cuts.slice(27)],
    ],
  };
  const original = clean(p.edl);
  expect(original.flat().reduce((total, c) => total + lengthOf(c), 0)).toBe(
    5400,
  );
  const passage = find()!;
  const plan = placeReply(p, passage);
  expect(plan).toMatchObject({
    after: 14,
    frame: 13 * 137 + 179,
    shot: {
      clipId: "road",
      inFrame: 331,
      outFrame: 462,
      keepOriginalAudio: true,
      muteMusic: true,
    },
  });
  if ("error" in plan) throw Error(plan.error);
  const draft = insertReply(original, plan);
  expect(draft.map((a) => a.length)).toEqual([13, 14, 13]);
  expect(draft.flat().toSpliced(plan.after, 1)).toEqual(original.flat());
  expect(draft[1][0]).toMatchObject({ cutawayPhotoId: "album" });
  expect(momentAt(draft.flat(), mark)).toBe(13);
  expect(clean(p.edl)).toEqual(original);
  p.musicId = "fixed";
  expect(placeReply(p, passage)).toMatchObject({
    error: expect.stringContaining("pista"),
  });
  p.musicFrames = 5531;
  expect(placeReply(p, passage)).toEqual(plan);
});

test("finish continuous and gapped dialogue before adding a reply, keeping the closing picture", () => {
  const p = captionProject(null);
  p.musicId = "walzer-tender";
  p.catalog = { ...p.catalog!, clips: [snow, { ...snow, clipId: "other" }] };
  const passage = find()!;
  p.edl = {
    ...p.edl!,
    durationFrames: 175,
    acts: [
      [cut(0, 20, false, "other"), cut(600, 620)],
      [cut(620, 640), cut(640, 660), cut(660, 680)],
      [cut(680, 700), cut(30, 85, false, "other")],
    ],
  };
  expect(placeReply(p, passage)).toMatchObject({ after: 6 });
  p.edl = {
    ...p.edl,
    durationFrames: 150,
    acts: [
      [cut(0, 40, false, "other")],
      [cut(90, 120), cut(50, 80)], // parts of the same earlier exchange
      [cut(20, 70, false, "other")],
    ],
  };
  expect(placeReply(p, passage)).toMatchObject({ after: 3 });
  p.finish = {
    color: "natural",
    dissolve: false,
    title: "",
    credit: "Familia",
  };
  p.edl = {
    ...p.edl,
    durationFrames: 90,
    acts: [[cut(0, 30)], [cut(30, 60)], [cut(60, 90)]],
  };
  expect(placeReply(p, passage)).toHaveProperty("error");
});
