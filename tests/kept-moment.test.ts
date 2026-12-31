import { expect, test } from "vitest";
import { clean, ideas, type Piece } from "../src/arrange";
import { recover } from "../src/draft";
import { musicPauses } from "../src/mix";
import type { Catalog } from "../src/schemas/contracts";
import type { Project } from "../src/schemas/commands";
import { proposedEdit } from "../src/server/agent/proposal";
import { compile, hash, validate } from "../src/server/editorial/bounds";
import { snapToBeat } from "../src/server/editorial/direct";
import { applyPlan } from "../src/server/agent/apply";
import { localPlan } from "../src/server/agent/local";

const clip = (clipId: string): Catalog["clips"][number] => ({
  clipId,
  sourceHash: "original-" + clipId,
  proxyId: clipId,
  frames: 180,
  hasAudio: clipId !== "photo",
  photo: clipId === "photo",
  keyframeIds: ["a", "b", "c"],
  description: "",
  transcript: null,
  voice: null,
  laughter: null,
  visualQuality: null,
  emotionScore: null,
});
const catalog: Catalog = {
  version: 1,
  fps: 30,
  projectId: "family",
  targetFrames: 180,
  clips: [clip("before"), clip("exchange"), clip("after"), clip("photo")],
};
const before = {
  clipId: "before",
  inFrame: 5,
  outFrame: 45,
  keepOriginalAudio: false,
};
const after = {
  clipId: "after",
  inFrame: 0,
  outFrame: 50,
  keepOriginalAudio: false,
};
const recording = {
  clipId: "exchange",
  inFrame: 38,
  outFrame: 128,
  keepOriginalAudio: true,
  muteMusic: true,
};
const finish = {
  title: "",
  credit: "",
  color: "natural",
  dissolve: false,
} as const;

function marked(piece: Piece = recording): Project {
  const edl = compile(
    { acts: [[before], [piece], [after]] },
    catalog,
    4,
    false,
  );
  return {
    catalog,
    finish,
    targetFrames: 180,
    musicFrames: 300,
    musicId: "bed",
    id: "family",
    revision: 4,
    name: "Test",
    folderId: "test",
    updated: 0,
    excluded: [],
    protectVoices: true,
    run: { id: "job", status: "succeeded", progress: 100, stage: "" },
    edl: { ...edl, keptMoment: { ...piece, sourceHash: "original-exchange" } },
  };
}

test("two different arrangements carry the full exchange, centered photo and score pause to different movie times", () => {
  const piece = { ...recording, cutawayPhotoId: "photo" };
  const p = marked(piece);
  const initial = structuredClone(p);
  const variants = ideas(p);
  const offsets = new Set<number>();
  for (const idea of variants) {
    const candidate = proposedEdit(p, idea);
    expect(candidate.keptMoment).toEqual(p.edl!.keptMoment);
    expect(candidate.durationFrames).toBe(180);
    const cuts = clean(candidate).flat();
    expect(cuts).toEqual(expect.arrayContaining([piece, before, after]));
    const at = cuts.findIndex((c) => c.clipId === "exchange");
    const start = cuts
      .slice(0, at)
      .reduce((t, c) => t + c.outFrame - c.inFrame, 0);
    expect(musicPauses(cuts)).toEqual([{ start, end: start + 90 }]);
    if (JSON.stringify(cuts) !== JSON.stringify(clean(p.edl!).flat()))
      offsets.add(start);
  }
  expect(offsets.size).toBeGreaterThanOrEqual(2);
  expect(p).toEqual(initial);
  const result = applyPlan(p, localPlan("Montaje dinámico", 1, 3));
  expect(result.candidate?.acts.flat()).toContainEqual(piece);
  expect(() =>
    proposedEdit(p, { acts: [[before], [recording], [after]] }),
  ).toThrow();
});

test("ordered source coverage survives technical cuts across acts and fails closed on missing frames, mix changes or insertions", () => {
  const p = marked();
  const left = { ...recording, outFrame: 65 };
  const middle = { ...recording, inFrame: 65, outFrame: 88 };
  const right = { ...recording, inFrame: 88 };
  const split = proposedEdit(p, {
    acts: [[before, left], [middle], [right, after]],
  });
  expect(split.keptMoment).toEqual(p.edl!.keptMoment);
  expect(
    proposedEdit(p, { acts: [[recording], [before], [after]] }).keptMoment,
  ).toEqual(split.keptMoment);
  for (const acts of [
    [[before], [{ ...recording, inFrame: 39 }], [after]],
    [[before], [{ ...recording, outFrame: 127 }], [after]],
    [[before], [left, { ...middle, keepOriginalAudio: false }, right], [after]],
    [[before], [left, { ...middle, muteMusic: false }, right], [after]],
    [[before], [left, after, middle], [right]],
    [[before], [right, middle], [left, after]],
    [[before], [{ ...recording, cutawayPhotoId: "photo" }], [after]],
    [
      [before],
      [{ ...recording, clipId: "photo", keepOriginalAudio: false }],
      [after],
    ],
  ])
    expect(() => proposedEdit(p, { acts })).toThrow();
  const wrong = {
    ...catalog,
    clips: [
      clip("before"),
      { ...clip("exchange"), sourceHash: "other" },
      clip("after"),
    ],
  } as const;
  expect(() =>
    validate({ ...split, catalogHash: hash(wrong) }, wrong),
  ).toThrow();
});

test("a quiet visual stays quiet through reordering, requests for audio and beat snapping", () => {
  const silent = { ...recording, keepOriginalAudio: false, muteMusic: false };
  const p = marked(silent);
  for (const idea of ideas(p, "Con audio original")) {
    expect(idea.acts.flat()).toContainEqual(silent);
    expect(idea.missing.length).toBeGreaterThan(0);
  }
  const snapped = snapToBeat(
    p.edl!,
    {
      beats: [42, 128],
      onsets: [],
      confidence: 1,
      method: "manual",
      musicHash: "test",
    },
    catalog,
  );
  expect(clean(snapped.edl).flat()).toContainEqual(silent);
  expect(() =>
    proposedEdit(p, { acts: [[before], [recording], [after]] }),
  ).toThrow();
  expect(ideas({ ...p, edl: { ...p.edl!, durationFrames: 115 } })).toEqual([]);
});

test("draft recovery keeps explicit changes in this revision and never applies an older release over the owner's current choice", () => {
  const p = marked();
  const release = {
    revision: p.revision,
    catalogHash: p.edl!.catalogHash,
    finish,
    acts: clean(p.edl!),
    keptMoment: null,
  };
  const next = { ...before, sourceHash: "original-before" };
  expect(
    recover(p, JSON.stringify({ ...release, keptMoment: next }))?.keptMoment,
  ).toEqual(next);
  expect(recover(p, JSON.stringify(release))?.keptMoment).toBeUndefined();
  expect(
    recover(p, JSON.stringify({ ...release, revision: 3 }), true)?.keptMoment,
  ).toEqual(p.edl!.keptMoment);
  expect(
    recover(
      p,
      JSON.stringify({
        ...release,
        keptMoment: { ...next, sourceHash: "wrong" },
      }),
    ),
  ).toBeUndefined();
});
