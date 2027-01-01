import { expect, test } from "vitest";
import type { Piece, Sequence } from "../src/arrange";
import {
  reviewVersion,
  reviewStops,
  finishChanges,
  selectionChange,
} from "../src/proposal-review";
import { captionProject } from "./caption-project";

const p = captionProject(null);
const film = p.catalog!.clips[0];
const photo = {
  ...film,
  clipId: "photo",
  sourceHash: "picture",
  photo: true,
  hasAudio: false,
  frames: 120,
};
const catalog = {
  ...p.catalog!,
  clips: [
    film,
    photo,
    { ...photo, clipId: "grandmother", sourceHash: "portrait" },
  ] as const,
};
const cut = (
  start: number,
  end: number,
  options: Partial<Piece> = {},
): Piece => ({
  clipId: film.clipId,
  inFrame: start,
  outFrame: end,
  keepOriginalAudio: true,
  ...options,
});
const version = (acts: Sequence, finish = p.finish) =>
  reviewVersion(acts, catalog, finish);

test("count occurrences, source files, and contiguous music pauses independently across acts", () => {
  const summary = version([
    [cut(4, 94, { cutawayPhotoId: "photo", muteMusic: true })],
    [cut(94, 154, { muteMusic: true })],
    [cut(0, 150, { clipId: "photo", keepOriginalAudio: false })],
  ]);
  expect(summary).toMatchObject({
    frames: 300,
    shots: 3,
    photos: 1,
    overlays: 1,
    sources: 2,
    audioSources: 1,
    audioShots: 2,
    audioFrames: 150,
    pauses: 1,
    pausedFrames: 150,
  });
});

test("find an actually omitted source frame when the surviving audio moved or was split", () => {
  const saved = version([[cut(20, 120)], [cut(120, 180)], [cut(180, 240)]]);
  const moved = version([[cut(180, 240)], [cut(20, 75)], [cut(90, 180)]]);
  expect(reviewStops(saved, moved)).toContainEqual(
    expect.objectContaining({
      kind: "removedAudio",
      side: "saved",
      frame: 55,
    }),
  );
  const preserved = version([[cut(180, 240)], [cut(20, 75)], [cut(75, 180)]]);
  expect(reviewStops(saved, preserved).map((x) => x.kind)).not.toContain(
    "removedAudio",
  );
});

test("find overlays inside the picture, a pause, and the original when every proposed shot is muted", () => {
  const saved = version([
    [cut(0, 60)],
    [cut(60, 180, { cutawayPhotoId: "photo", muteMusic: true })],
    [cut(180, 240)],
  ]);
  const proposed = version(
    saved.acts.map((a) =>
      a.map((c) => ({
        ...c,
        keepOriginalAudio: false,
        muteMusic: false,
        cutawayPhotoId: undefined,
      })),
    ),
  );
  expect(reviewStops(saved, proposed)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "overlay", side: "saved", frame: 90 }),
      expect.objectContaining({ kind: "pause", side: "saved", frame: 60 }),
      expect.objectContaining({
        kind: "removedAudio",
        side: "saved",
        frame: 0,
      }),
    ]),
  );
  expect(
    reviewStops(saved, proposed).some(
      (x) => x.kind === "original" && x.side === "proposal",
    ),
  ).toBe(false);
});

test("describe effective finish settings in both directions, including titles and the mix", () => {
  const acts = [[cut(0, 60)], [cut(60, 180)], [cut(180, 300)]];
  const plain = version(acts);
  const edited = version(acts, {
    color: "sun",
    dissolve: false,
    duckDb: 0,
    quietEnding: true,
    sourceReduction: 6,
    title: "Una tarde",
    credit: "La familia",
  });
  expect(finishChanges(plain, edited)).toEqual(
    expect.arrayContaining([
      { label: "Título", saved: "Sin título", proposal: "Una tarde" },
      { label: "Créditos", saved: "Sin créditos", proposal: "La familia" },
      { label: "Música bajo el original", saved: "−14 dB", proposal: "0 dB" },
    ]),
  );
  expect(finishChanges(edited, plain)).toContainEqual({
    label: "Cierre tranquilo",
    saved: "Sí",
    proposal: "No",
  });
  for (const [a, b, side] of [
    [plain, edited, "proposal"],
    [edited, plain, "saved"],
  ] as const) {
    const stops = reviewStops(a, b);
    expect(stops).toContainEqual(
      expect.objectContaining({
        kind: "credit",
        side,
        frame: expect.any(Number),
      }),
    );
    expect(stops.find((x) => x.kind === "credit")!.frame).toBe(170);
    expect(stops).toContainEqual(
      expect.objectContaining({ kind: "title", side, frame: 0 }),
    );
  }
  expect(
    finishChanges(
      plain,
      version(acts, {
        color: "natural",
        dissolve: false,
        title: "",
        credit: "",
        duckDb: 14,
        sourceReduction: 0,
      }),
    ),
  ).toEqual([]);
});

test("an optional gentle music return is identified at the actual end of a pause", () => {
  const acts = [
    [cut(0, 60, { muteMusic: true })],
    [cut(60, 120)],
    [cut(120, 180)],
  ];
  const plain = version(acts);
  const look = {
    color: "natural" as const,
    dissolve: false,
    title: "",
    credit: "",
    quietReturn: true,
  };
  const gentle = version(acts, look);
  expect(finishChanges(plain, gentle)).toContainEqual({
    label: "Vuelta suave de la música",
    saved: "No",
    proposal: "Sí",
  });
  expect(reviewStops(plain, gentle)).toContainEqual(
    expect.objectContaining({ kind: "return", side: "proposal", frame: 30 }),
  );
});

test("equal totals distinguish picture order, changed trims, and a per-shot mix edit", () => {
  const saved = version([[cut(0, 60)], [cut(60, 120)], [cut(120, 180)]]);
  expect(
    selectionChange(
      saved,
      version([[cut(120, 180)], [cut(0, 60)], [cut(60, 120)]]),
    ),
  ).toBe("Cambia el orden de las tomas.");
  expect(
    selectionChange(
      saved,
      version([[cut(1, 61)], [cut(60, 120)], [cut(120, 180)]]),
    ),
  ).toMatch(/fragmentos/);
  const quieter = version([
    [cut(0, 60)],
    [cut(60, 120)],
    [cut(120, 180, { originalReduction: 6 })],
  ]);
  expect(selectionChange(saved, quieter)).toMatch(/mezcla/);
  expect(reviewStops(saved, quieter)).toContainEqual(
    expect.objectContaining({ kind: "original", side: "proposal", frame: 120 }),
  );
  const replaced = version([
    [cut(0, 60, { clipId: "photo", keepOriginalAudio: false })],
    [cut(60, 120)],
    [cut(120, 180)],
  ]);
  expect(selectionChange(saved, replaced)).toMatch(/1 archivo nuevo/);
});

test("skip a shared opening pause and photo to find the first changed moment on its own side", () => {
  const acts = (proposed: boolean): Sequence => [
    [cut(0, 90, { muteMusic: true, cutawayPhotoId: "photo" })],
    [cut(90, 180), cut(180, 270, { muteMusic: proposed })],
    [cut(0, 90, proposed ? {} : { cutawayPhotoId: "grandmother" })],
  ];
  const before = version(acts(false)),
    after = version(acts(true));
  for (const [a, b, added, removed] of [
    [before, after, "proposal", "saved"],
    [after, before, "saved", "proposal"],
  ] as const) {
    const stops = reviewStops(a, b);
    expect(stops.find((s) => s.kind === "pause")).toMatchObject({
      side: added,
      frame: 180,
    });
    expect(stops.find((s) => s.kind === "overlay")).toMatchObject({
      side: removed,
      frame: 292,
    });
  }
  const unchanged = reviewStops(before, before);
  expect(unchanged.find((s) => s.kind === "pause")).toMatchObject({
    label: expect.stringMatching(/ejemplo/i),
    frame: 0,
  });
  expect(unchanged.find((s) => s.kind === "overlay")).toMatchObject({
    label: expect.stringMatching(/ejemplo/i),
    frame: 22,
  });
});

test("seek inside a partly shared pause and distinguish replacement pictures at the same frame", () => {
  const before = version([
    [cut(0, 60, { muteMusic: true })],
    [cut(60, 120)],
    [cut(120, 210, { cutawayPhotoId: "photo" })],
  ]);
  const after = version([
    [cut(0, 60, { muteMusic: true })],
    [cut(60, 120, { muteMusic: true })],
    [cut(120, 210, { cutawayPhotoId: "grandmother" })],
  ]);
  expect(reviewStops(before, after)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "pause", side: "proposal", frame: 60 }),
      expect.objectContaining({
        kind: "overlay",
        side: "proposal",
        frame: 142,
      }),
    ]),
  );
});

test("rank a changed return before unchanged examples and allow one second to hear the end of a joined pause", () => {
  const acts = [
    [cut(0, 90, { muteMusic: true })],
    [cut(90, 160, { muteMusic: true })],
    [cut(160, 225)],
  ];
  const plain = version(acts);
  const finish = {
    color: "natural",
    dissolve: false,
    title: "",
    credit: "",
    quietReturn: true,
  } as const;
  const gentle = version(acts, finish);
  expect(reviewStops(plain, gentle)[0]).toMatchObject({
    kind: "return",
    side: "proposal",
    frame: 130,
  });
  expect(reviewStops(gentle, plain)[0]).toMatchObject({
    kind: "return",
    side: "saved",
    frame: 130,
  });
});

test("start an ending audition in the scored part when the ramp begins during a pause", () => {
  const acts = [
    [cut(0, 180)],
    [cut(0, 90, { muteMusic: true })],
    [cut(0, 180)],
  ];
  const quiet = {
    color: "natural" as const,
    dissolve: false,
    title: "",
    credit: "",
    quietEnding: true,
  };
  expect(reviewStops(version(acts), version(acts, quiet))[0]).toMatchObject({
    kind: "ending",
    side: "proposal",
    frame: 270,
  });
  const muted = acts.map((a) => a.map((c) => ({ ...c, muteMusic: true })));
  expect(
    reviewStops(version(muted), version(muted, quiet)).some(
      (s) => s.kind === "ending",
    ),
  ).toBe(false);
});

test("jump to the four-second photo that connects two recordings, on the side with the option", () => {
  const scanned = {
    ...catalog,
    clips: [{ ...film, voice: [] }, photo] as const,
  };
  const acts: Sequence = [
    [cut(0, 80)],
    [cut(0, 120, { clipId: "photo", keepOriginalAudio: false })],
    [cut(100, 260)],
  ];
  const plain = reviewVersion(acts, scanned);
  const eased = reviewVersion(acts, scanned, {
    ...plain.finish,
    musicBridge: true,
  });
  expect(finishChanges(plain, eased)).toContainEqual({
    label: "Música suave entre las tomas",
    saved: "No",
    proposal: "Sí",
  });
  expect(reviewStops(plain, eased)[0]).toMatchObject({
    kind: "bridge",
    side: "proposal",
    frame: 80,
  });
  expect(reviewStops(eased, plain)[0]).toMatchObject({
    kind: "bridge",
    side: "saved",
    frame: 80,
  });
});
