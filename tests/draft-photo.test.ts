import { applyPlan } from "../src/server/agent/apply";
import { localPlan } from "../src/server/agent/local";
import { numberedAlbum } from "./numbered-album";

import { expect, test } from "vitest";
import { clean } from "../src/arrange";
import { draftPhotoChoices, replaceDraftPhoto } from "../src/draft-photo";
import type { DraftEdit } from "../src/draft";
import { keepShot } from "../src/kept-moment";
import type { Catalog } from "../src/schemas/contracts";
import { captionProject } from "./caption-project";

function album() {
  const p = captionProject();
  const voice = p.catalog!.clips[0];
  const photo = (clipId: string, fields: Partial<typeof voice> = {}) => ({
    ...voice,
    clipId,
    sourceHash: clipId,
    photo: true,
    hasAudio: false,
    proxyId: clipId + "-6.mp4",
    keyframeIds: [clipId + ".jpg", "b", "c"],
    frames: 120,
    signature: "00".repeat(108),
    transcript: null,
    ...fields,
  });
  const last = photo("last");
  const near = photo("near");
  const other = photo("other", { signature: undefined });
  const clips: Catalog["clips"] = [
    voice,
    last,
    other,
    near,
    photo("overlay"),
    photo("used-alias", { sourceHash: voice.sourceHash }),
    photo("overlay-alias", { sourceHash: "overlay" }),
    photo("short", { frames: 119 }),
    photo("mixed", { hasAudio: true }),
    photo("failed"),
    photo("last-alias", { sourceHash: "last" }),
    photo("near-alias", { sourceHash: "near" }),
  ];
  p.indexErrors = { failed: "Error" };
  p.catalog = { ...p.catalog!, clips };
  const [a, b, c] = p.edl!.acts.flat();
  p.edl = {
    ...p.edl!,
    durationFrames: 209,
    acts: [
      [
        {
          ...a,
          clipId: "voice",
          inFrame: 0,
          outFrame: 60,
          cutawayPhotoId: "overlay",
          originalReduction: 6,
        },
      ],
      [{ ...b, inFrame: 60, outFrame: 90, muteMusic: true }],
      [
        {
          ...c,
          clipId: "last",
          inFrame: 1,
          outFrame: 120,
          keepOriginalAudio: false,
          muteMusic: true,
        },
      ],
    ],
  };
  const edit: DraftEdit = {
    acts: clean(p.edl),
    finish: { title: "Luz", credit: "", color: "sun", dissolve: true },
    name: "Mi versión",
    missing: [],
  };
  edit.keptMoment = keepShot(edit.acts[1][0], p.catalog, edit.acts.flat());
  return { p, edit, near, other, last, photo };
}

test("only unused ordinary photos that fit the source out-point, related first", () => {
  const { p, edit, near, other } = album();
  expect(draftPhotoChoices(p, edit, 2)).toEqual([near, other]);
  expect(draftPhotoChoices(p, edit, 0)).toEqual([]);
  expect(draftPhotoChoices(p, edit, 1)).toEqual([]);
  const next = replaceDraftPhoto(p, edit, 2, near);
  expect(next).toEqual([
    edit.acts[0],
    edit.acts[1],
    [{ ...edit.acts[2][0], clipId: "near" }],
  ]);
  expect(edit.acts[2][0].clipId).toBe("last");
  expect(replaceDraftPhoto(p, edit, 2, p.catalog!.clips[4])).toBeUndefined();
});

test("declines a protected still, broken protection, technical splits and stale catalog choices", () => {
  const { p, edit, near } = album();
  const updated = {
    ...p,
    catalog: {
      ...p.catalog!,
      clips: p.catalog!.clips.map((c) =>
        c === near ? { ...near, sourceHash: "different-original" } : c,
      ) as unknown as Catalog["clips"],
    },
  };
  expect(replaceDraftPhoto(updated, edit, 2, near)).toBeUndefined();
  expect(
    replaceDraftPhoto(p, edit, 2, { ...near, clipId: "retired" }),
  ).toBeUndefined();
  edit.keptMoment = keepShot(edit.acts[2][0], p.catalog!, edit.acts.flat());
  expect(draftPhotoChoices(p, edit, 2)).toEqual([]);
  edit.keptMoment = { ...edit.keptMoment, sourceHash: "stale" };
  expect(draftPhotoChoices(p, edit, 2)).toEqual([]);
  edit.keptMoment = undefined;
  const cut = edit.acts[2][0];
  edit.acts[1] = [{ ...cut, inFrame: 1, outFrame: 61 }];
  edit.acts[2] = [{ ...cut, inFrame: 61 }];
  expect(draftPhotoChoices(p, edit, 1)).toEqual([]);
  expect(draftPhotoChoices(p, edit, 2)).toEqual([]);
});

test("uses long-still capacity only for compatible masters and checks the whole draft on apply", () => {
  const { p, edit, near, photo } = album();
  const legacy = photo("legacy", { proxyId: "legacy-old.mp4" });
  p.catalog = { ...p.catalog!, clips: [...p.catalog!.clips, legacy] };
  edit.acts[2][0] = { ...edit.acts[2][0], outFrame: 180 };
  p.edl = { ...p.edl!, durationFrames: 269 };
  expect(draftPhotoChoices(p, edit, 2)).toContain(near);
  expect(draftPhotoChoices(p, edit, 2)).not.toContain(legacy);
  expect(replaceDraftPhoto(p, edit, 2, near)).toBeDefined();
  edit.acts[0][0] = { ...edit.acts[0][0], outFrame: 500 };
  expect(replaceDraftPhoto(p, edit, 2, near)).toBeUndefined();
});

test.each([
  "Cambia la foto de la toma 3 por la foto 4",
  "Replace the photo in shot 3 with photo 4",
  "Termina con la foto 4",
  "End with photo 4",
])("the director replaces exactly one still for %s", (message) => {
  const p = numberedAlbum();
  const initial = clean(p.edl!);
  const prior = applyPlan(p, localPlan("Título: Río", 1, 3)).candidate!;
  const result = applyPlan(p, localPlan(message, 1, 3), prior);
  expect(result.candidate?.acts).toEqual([
    initial[0],
    initial[1],
    [{ ...initial[2][0], clipId: "still-4" }],
  ]);
  expect(result.candidate?.finish.title).toBe("Río");
  expect(result.changes.join(" ")).toMatch(/Toma 3.*foto 3.*foto 4/i);
  expect(clean(p.edl!)).toEqual(initial);
});

test("numbered still requests require one target and never fall back to covering a recording", () => {
  const p = numberedAlbum();
  const ask = (s: string) => applyPlan(p, localPlan(s, 1, 3));
  for (const s of [
    "Cambia la foto por la foto 4",
    "End with photo 4 and shorten shot 2 by 3 frames",
    "Replace the photo in shot 3 with photo 4 or photo 5",
    "End with photo 4 and end with photo 5",
  ])
    expect(ask(s).candidate).toBeUndefined();
  expect(() => ask("Replace the photo in shot 1 with photo 4")).toThrow();
  expect(ask("Pon la foto 4 en la toma 1").candidate?.acts[0][0]).toMatchObject(
    {
      clipId: "voice",
      cutawayPhotoId: "still-4",
      keepOriginalAudio: true,
    },
  );
  expect(() => ask("Termina con la foto 2")).toThrow();
  p.edl = {
    ...p.edl!,
    keptMoment: keepShot(p.edl!.acts[2][0], p.catalog!, p.edl!.acts.flat()),
  };
  expect(() => ask("Termina con la foto 4")).toThrow();
});

test("changing back to the saved photograph clears the preview, unless another finish is pending", () => {
  const p = numberedAlbum();
  const initial = applyPlan(
    p,
    localPlan("Termina con la foto 4", 1, 3),
  ).candidate!;
  const back = localPlan("Termina con la foto 3", 1, 3);
  const undo = applyPlan(p, back, initial);
  expect(undo.candidate).toBeUndefined();
  expect(undo.restoredSaved).toBe(true);
  const titled = applyPlan(
    p,
    localPlan("Título: Río", 1, 3),
    initial,
  ).candidate!;
  const same = applyPlan(p, back, titled);
  expect(same.candidate?.finish.title).toBe("Río");
  expect(same.candidate?.acts).toEqual(clean(p.edl!));
  expect(same.restoredSaved).toBeUndefined();
});
test("a cumulative still request can change the same photo but keeps the review to one interval", () => {
  const p = numberedAlbum();
  const initial = applyPlan(
    p,
    localPlan("Termina con la foto 4", 1, 3),
  ).candidate!;
  const replace = applyPlan(
    p,
    localPlan("Termina con la foto 5", 1, 3),
    initial,
  );
  expect(replace.candidate?.acts[2][0].clipId).toEqual("still-5");
  const swap = localPlan("Cambia la foto de la toma 2 por la foto 5", 1, 3);
  expect(() => applyPlan(p, swap, initial)).toThrow(/revisa|revisión/i);
  expect(() =>
    applyPlan(p, localPlan("Acorta la toma 2 en 3 fotogramas", 1, 3), initial),
  ).toThrow(/revisa|revisión/i);
});
