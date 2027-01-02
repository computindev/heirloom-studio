import { readDraftFile, writeDraftFile } from "../src/draft-file";
import { suggestScene } from "../src/server/editorial/story";
import { applyPlan } from "../src/server/agent/apply";
import { localPlan } from "../src/server/agent/local";
import { expect, test } from "vitest";
import { compile, validate, withMoment } from "../src/server/editorial/bounds";
import { clean } from "../src/arrange";
import { keepShot, momentAt } from "../src/kept-moment";
import { musicPauses } from "../src/mix";
import { indexTimeline, changedRanges } from "../src/comparison";
import { reviewVersion, selectionChange } from "../src/proposal-review";
import { editSnapshot, proposedEdit } from "../src/server/agent/proposal";
import { pictureKey } from "../src/server/render/cache";
import { edgeFades } from "../src/server/render/ffmpeg";
import { mixIdentity, validateAudioPlan } from "../src/server/render/identity";
import { recover, checkedListening } from "../src/draft";
import { closingChoice, approveClosing } from "../src/server/editorial/closing";
import { numberedAlbum } from "./numbered-album";
import {
  carrySound,
  removeCarry,
  recordingCuts,
  canCarry,
  checkCarriedSound,
} from "../src/closing-sound";
import { plainLook } from "../src/agent/types";
import { replaceDraftPhoto } from "../src/draft-photo";

function family(muted = false) {
  const p = numberedAlbum();
  p.protectVoices = true;
  const [old, opening, last, spare] = p.catalog!.clips;
  const clip = { ...old, voice: [], frames: 573 };
  p.catalog = {
    ...p.catalog!,
    targetFrames: 300,
    clips: [opening, clip, last, spare],
  };
  p.targetFrames = p.musicFrames = 300;
  p.evidence = {
    [clip.clipId]: {
      audioModel: "Silero VAD v6 · local",
      provider: "local",
      sampling: "test",
      sampleFrames: [0],
      audioOffsetSamples: 0,
      levels: "1".repeat(191),
    },
  };
  p.editingDigests = Object.fromEntries(
    p.catalog.clips.map((c) => [c.clipId, "a".repeat(64)]),
  );
  const first = {
    clipId: opening.clipId,
    inFrame: 9,
    outFrame: 109,
    keepOriginalAudio: false,
  };
  const middle = {
    clipId: clip.clipId,
    inFrame: 273,
    outFrame: 354,
    keepOriginalAudio: true,
    muteMusic: true,
  };
  const close = {
    clipId: last.clipId,
    inFrame: 1,
    outFrame: 120,
    keepOriginalAudio: false,
    ...(muted && { muteMusic: true }),
  };
  const acts = [[first], [middle], [close]];
  const mark = keepShot(middle, p.catalog, acts.flat());
  const edl = withMoment(
    compile({ acts }, p.catalog, p.revision),
    p.catalog,
    mark,
  );
  p.edl = edl;
  return { p, acts, clip, mark, edl, spare };
}
test.each([false, true])(
  "the next 119 recorded frames accompany a still without replacing the picture (already quiet %s)",
  (muted) => {
    const { p, acts, mark, edl, clip, spare } = family(muted);
    const next = carrySound(p, acts, mark)!;
    expect(next).toBeDefined();
    expect(next[2][0]).toMatchObject({
      ...acts[2][0],
      muteMusic: true,
      closingSound: {
        clipId: clip.clipId,
        inFrame: 354,
        outFrame: 473,
        wasMuted: muted,
      },
    });
    expect(removeCarry(next)).toEqual(acts);
    expect(next[1][0]).toEqual(acts[1][0]);
    expect(momentAt(next.flat(), mark)).toBe(1);
    expect(musicPauses(next.flat())).toEqual([{ start: 100, end: 300 }]);
    const mix = withMoment(
      compile({ acts: next }, p.catalog!, 4),
      p.catalog!,
      mark,
    );
    expect(clean(mix)).toEqual(next);
    const live = recordingCuts(mix.acts.flat());
    expect(live[2]).toMatchObject({
      clipId: clip.clipId,
      inFrame: 354,
      outFrame: 473,
      keepOriginalAudio: true,
    });
    expect(edgeFades(live, 1)).not.toContain("t=out");
    expect(edgeFades(live, 2)).not.toContain("t=in");
    expect(edgeFades(live, 2)).toContain("t=out");
    expect(pictureKey(edl, p.finish)).toBe(pictureKey(mix, p.finish));
    expect(mixIdentity("x", "v", edl.acts)).not.toBe(
      mixIdentity("x", "v", mix.acts),
    );
    expect(editSnapshot(acts)).not.toBe(editSnapshot(next));
    expect(
      changedRanges(indexTimeline(acts.flat()), indexTimeline(next.flat())),
    ).toEqual([181]);
    const review = reviewVersion(next, p.catalog!);
    expect([review.audioSources, review.audioFrames, review.frames]).toEqual([
      1, 200, 300,
    ]);
    expect(selectionChange(reviewVersion(acts, p.catalog!), review)).toMatch(
      /grabaci.n.*foto/i,
    );
    expect(selectionChange(review, reviewVersion(acts, p.catalog!))).toMatch(
      /deja de|termina/i,
    );
    p.edl = mix;
    p.revision = 4;
    expect(
      replaceDraftPhoto(
        p,
        { acts: next, keptMoment: mark, finish: plainLook },
        2,
        spare,
      )?.[2][0].closingSound,
    ).toEqual(next[2][0].closingSound);
    expect(proposedEdit(p, { acts: next }).acts[2][0].closingSound).toEqual(
      next[2][0].closingSound,
    );
  },
);
test("only the owner can add the continuation. Reject an unapproved proposal even if it has the right frames", () => {
  const { p, acts, mark } = family();
  const next = carrySound(p, acts, mark)!;
  expect(() => proposedEdit(p, { acts: next })).toThrow(/Montaje/);
  expect(
    recover(
      p,
      JSON.stringify({
        revision: p.revision,
        catalogHash: p.edl!.catalogHash,
        acts: next,
        finish: plainLook,
      }),
    ),
  ).toBeUndefined();
});
test("do not extend a recording with missing, untrusted, incomplete, ambiguous or speech evidence", () => {
  const { p, acts, clip, mark } = family();
  const start = p.catalog!;
  for (const patch of [
    { voice: null },
    { voice: [{ inFrame: 400, outFrame: 408 }] },
    { laughter: [{ inFrame: 408, outFrame: 417 }] },
    { transcript: [{ text: "hola", inFrame: 399, outFrame: 408 }] },
    { reservedVoice: [{ inFrame: 430, outFrame: 435 }] },
    { frames: 472 },
    { photo: true },
    { hasAudio: false },
  ]) {
    const q = {
      ...p,
      catalog: {
        ...start,
        clips: start.clips.map((c) =>
          c === clip ? { ...c, ...patch } : c,
        ) as unknown as typeof start.clips,
      },
    };
    expect(canCarry(q, acts.flat(), mark)).toBeUndefined();
  }
  const scan = p.evidence![clip.clipId];
  for (const patch of [
    { provider: "google" as const },
    { audioModel: undefined },
    { localTranscriptionIssue: "unavailable" as const },
    { levels: "1" },
    { levels: "0".repeat(191) },
  ])
    expect(
      canCarry(
        {
          ...p,
          evidence: { [clip.clipId]: { ...scan, ...patch } },
        } as typeof p,
        acts.flat(),
        mark,
      ),
    ).toBeUndefined();
  for (const patch of [
    { protectVoices: false },
    { editingDigests: undefined },
    { indexErrors: { [clip.clipId]: "Pendiente" } },
    { mode: "automatic" as const },
    { evidence: undefined },
  ])
    expect(canCarry({ ...p, ...patch }, acts.flat(), mark)).toBeUndefined();
  for (const patch of [
    { keepOriginalAudio: false },
    { muteMusic: false },
    { musicPause: { inFrame: 280, outFrame: 290 } },
    { cutawayPhotoId: "still-4" },
  ])
    expect(
      canCarry(
        p,
        [acts[0][0], { ...acts[1][0], ...patch }, acts[2][0]],
        undefined,
      ),
    ).toBeUndefined();
  expect(
    canCarry(
      p,
      [{ ...acts[1][0], inFrame: 440, outFrame: 490 }, ...acts.flat()],
      mark,
    ),
  ).toBeUndefined();
});
test("no stale editing decision may change a later export or hit the remix cache", () => {
  const { p, acts, edl, mark, clip } = family();
  const next = carrySound(p, acts, mark)!;
  const mix = withMoment(
    compile({ acts: next }, p.catalog!, 4),
    p.catalog!,
    mark,
  );
  const last = mix.acts[2][0],
    sound = last.closingSound!;
  const attempt = {
    edl: mix,
    sources: [],
    version: 1 as const,
    musicId: "music",
    mixId: "mix",
    width: 1920 as const,
    height: 1080 as const,
  };
  for (const patch of [
    { muteMusic: false },
    { inFrame: 2 },
    { closingSound: { ...sound, inFrame: 355 } },
    { closingSound: { ...sound, clipId: "bad" } },
    { closingSound: { ...sound, outFrame: 474 } },
  ]) {
    const wrong = {
      ...mix,
      acts: [...mix.acts.slice(0, 2), [{ ...last, ...patch }] as const],
    };
    expect(() => validate(wrong, p.catalog!)).toThrow();
    expect(() => validateAudioPlan(p, { ...attempt, edl: wrong })).toThrow();
  }
  const broken = { ...p, indexErrors: { [clip.clipId]: "Falta el audio" } };
  expect(() => checkCarriedSound(broken, mix)).toThrow();
  expect(() => checkCarriedSound(broken, edl)).not.toThrow();
  expect(() =>
    validateAudioPlan({ ...p, editingDigests: undefined }, attempt),
  ).toThrow();
});

test("keep the reviewed sound while changing a draft photo, saving a private draft and returning after a break", async () => {
  const { p, acts, mark, spare, clip } = family();
  const next = carrySound(p, acts, mark)!;
  p.grid = {
    musicHash: "music.wav",
    method: "manual",
    confidence: null,
    beats: [],
    onsets: [],
  };
  p.output = { ...p.output!, frames: 300 };
  const { token: closingReview, trial } = closingChoice(p);
  expect(() => approveClosing(p, trial, true, closingReview)).toThrow();
  expect(() => approveClosing(p, trial, false, "a".repeat(64))).toThrow();
  expect(() => approveClosing(p, trial, false, closingReview)).not.toThrow();
  const edit = {
    acts: next,
    keptMoment: mark,
    closingReview,
    finish: plainLook,
    name: "Prueba",
    missing: [],
  };
  const changed = replaceDraftPhoto(p, edit, 2, spare);
  expect(changed?.[2][0].clipId).toBe(spare.clipId);
  const previous = { edit, selection: 2 };
  const raw = writeDraftFile(
    p,
    { edit: { ...edit, acts: changed! }, selection: 2 },
    previous,
  );
  const copy = readDraftFile(p, raw);
  expect(copy.current.edit.closingReview).toBe(closingReview);
  expect(copy.previous?.edit.acts).toEqual(next);
  expect(await checkedListening(p, copy.current.edit)).toBe(true);
  expect(
    await checkedListening(p, {
      ...copy.previous!.edit,
      closingReview: "a".repeat(64),
    }),
  ).toBe(false);
  for (const stale of [
    { ...p, run: { ...p.run, id: "different" } },
    { ...p, grid: { ...p.grid, beats: [1] } },
    { ...p, output: { ...p.output!, id: "elsewhere" } },
    { ...p, proposal: trial },
    {
      ...p,
      editingDigests: { ...p.editingDigests, [clip.clipId]: "b".repeat(64) },
    },
  ]) {
    expect(await checkedListening(stale, copy.current.edit)).toBe(false);
    expect(() => approveClosing(stale, trial, false, closingReview)).toThrow();
  }
  const changedToken = JSON.parse(raw);
  changedToken.current.acts[2][0].closingSound.wasMuted = true;
  expect(() => readDraftFile(p, JSON.stringify(changedToken))).toThrow();
  expect(() =>
    readDraftFile({ ...p, indexErrors: { [clip.clipId]: "falló" } }, raw),
  ).toThrow();
  expect(() =>
    readDraftFile({ ...p, editingDigests: undefined }, raw),
  ).toThrow();
  expect(() => readDraftFile({ ...p, evidence: undefined }, raw)).toThrow();
});
test("a request to silence the final still must not report success while its recording is audible", () => {
  const { p, acts, mark } = family();
  const next = carrySound(p, acts, mark)!;
  p.edl = withMoment(
    compile({ acts: next }, p.catalog!, p.revision),
    p.catalog!,
    mark,
  );
  expect(() =>
    suggestScene(p.edl!, p.catalog!, p.edl!.acts[2][0].cutId, "sin audio"),
  ).toThrow(/continuación/);
  expect(() =>
    applyPlan(p, localPlan("Quita el sonido original de la toma 3", 3, 3)),
  ).toThrow(/continuación/);
});
