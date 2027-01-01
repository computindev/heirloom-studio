import { expect, test } from "vitest";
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
