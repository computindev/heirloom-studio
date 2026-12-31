import { test, expect } from "vitest";
import { Schema as S } from "effect";
import { Catalog, BeatGrid } from "../src/schemas/contracts";
import { discoverStories } from "../src/server/editorial/discovery";
import { validate } from "../src/server/editorial/bounds";

const grid = S.decodeUnknownSync(BeatGrid)({
  musicHash: "song",
  method: "none",
  confidence: null,
  beats: [],
  onsets: [],
});
function source(clipId: string, photo: boolean, frames = 120) {
  return {
    clipId,
    sourceHash: clipId,
    frames,
    photo,
    hasAudio: !photo,
    proxyId: clipId + "p",
    keyframeIds: ["1", "2", "3"],
    description: clipId,
    transcript: null,
    voice: photo ? null : [],
    laughter: null,
    emotionScore: null,
    visualQuality: null,
  };
}
function album(line = "Can you remember the first time we came here?") {
  const clips = Array.from({ length: 40 }, (_, i) => source("photo" + i, true));
  const films = Array.from({ length: 12 }, (_, i) =>
    source("visit" + i, false, 600),
  );
  const voice = {
    ...source("memory", false, 245),
    voice: [{ inFrame: 8, outFrame: 231 }],
    transcript: [{ inFrame: 9, outFrame: 230, text: line, intent: "unknown" }],
  };
  return S.decodeUnknownSync(Catalog)({
    version: 1,
    projectId: "a",
    fps: 30,
    targetFrames: 5400,
    clips: [...clips.slice(0, 4), ...films, voice, ...clips.slice(4)],
  });
}
test("tres propuestas distintas, reversibles y sin inventar nombres o relaciones", () => {
  const c = album(),
    initial = structuredClone(c);
  const stories = discoverStories(c, grid, 1, true);
  expect(stories.map((s) => s.kind)).toEqual(
    expect.arrayContaining(["sequence", "photos", "voice"]),
  );
  expect(stories).toEqual(discoverStories(c, grid, 1, true));
  expect(c).toEqual(initial);
  for (const s of stories) {
    expect(validate(s.edl, c).durationFrames).toBe(5400);
    expect(s.edl.acts.every((a) => a.length)).toBe(true);
    expect(s.detail).not.toContain("remember");
  }
  const voice = stories.find((s) => s.kind === "voice")!.edl.acts.flat();
  expect(voice[1]).toMatchObject({
    clipId: "memory",
    inFrame: 0,
    outFrame: 245,
    keepOriginalAudio: true,
    muteMusic: true,
  });
  const photos = stories.find((s) => s.kind === "photos")!.edl.acts.flat();
  const count = (cuts: typeof voice) =>
    cuts.filter((x) => x.clipId.startsWith("photo")).length;
  expect(count(photos)).toBeGreaterThan(count(voice));
  expect(new Set(voice.map((x) => x.clipId)).size).toBe(voice.length);
  expect(new Set(stories.map((s) => JSON.stringify(s.edl.acts))).size).toBe(
    stories.length,
  );
});
test("el director no elige la voz si es delicada, no hay espacio o se desactiva la escucha", () => {
  for (const message of [
    "No me grabes",
    "Please don't record me",
    "Keep this private",
  ]) {
    const c = album(message);
    const options = discoverStories(c, grid, 1, true);
    expect(options.some((s) => s.kind === "voice")).toBe(false);
    expect(
      options.every((s) =>
        s.edl.acts
          .flat()
          .every((c) => c.clipId !== "memory" || !c.keepOriginalAudio),
      ),
    ).toBe(true);
  }
  expect(
    discoverStories(album(), grid, 1, false).some((s) => s.kind === "voice"),
  ).toBe(false);
  expect(
    discoverStories({ ...album(), targetFrames: 90 }, grid, 1, true).some(
      (s) => s.kind === "voice",
    ),
  ).toBe(false);
});
test("un solo recuerdo no se vende como tres historias distintas", () => {
  const c = S.decodeUnknownSync(Catalog)({
    ...album(),
    targetFrames: 105,
    clips: [source("one", true)],
  });
  const options = discoverStories(c, grid, 1, true);
  expect(options).toHaveLength(1);
  expect(options[0].edl.durationFrames).toBe(105);
});

test.each(["mixto", "fotos", "vídeos"])(
  "ofrece otro ritmo en un álbum %s sin conversación cuando los cortes se repetirían",
  (kind) => {
    const pictures = Array.from({ length: 8 }, (_, i) => source("p" + i, true));
    const movies = Array.from({ length: 8 }, (_, i) =>
      source("v" + i, false, 250),
    );
    const clips =
      kind === "mixto"
        ? [...pictures.slice(0, 5), ...movies.slice(0, 2), ...pictures.slice(5)]
        : kind === "vídeos"
          ? movies
          : pictures;
    const c = S.decodeUnknownSync(Catalog)({
      ...album(),
      targetFrames: 270,
      clips,
    });
    const stories = discoverStories(c, grid, 1, true);
    expect(stories.length).toBeGreaterThan(1);
    expect(stories[1].edl.acts.flat().map((c) => c.clipId)).not.toEqual(
      stories[0].edl.acts.flat().map((c) => c.clipId),
    );
    for (const s of stories)
      expect(validate(s.edl, c).durationFrames).toBe(270);
  },
);

test.each(["¡Feliz cumpleaños!", "¿Dónde dejamos las cajas?"])(
  "la historia que abre con voz cumple la promesa de silencio incluso con «%s»",
  (line) => {
    const data = album(line);
    const voice = discoverStories(data, grid, 1, true).find(
      (s) => s.kind === "voice",
    );
    expect(voice?.edl.acts.flat()[1]).toMatchObject({
      clipId: "memory",
      keepOriginalAudio: true,
      muteMusic: true,
    });
  },
);

const hiddenClip = {
  ...source("grabación", false, 36000),
  voice: [
    { inFrame: 31894, outFrame: 31915 },
    { inFrame: 31916, outFrame: 31997 },
  ],
};
function singleRecording(
  clip: Catalog["clips"][number] = hiddenClip,
  targetFrames = 240,
) {
  return S.decodeUnknownSync(Catalog)({
    version: 1,
    projectId: "grabación-larga",
    fps: 30,
    targetFrames,
    clips: [clip],
  });
}

test("en una grabación de veinte minutos se pueden oír los dos turnos y su pausa antes de elegir la película", () => {
  const catalog = singleRecording();
  const choice = discoverStories(
    catalog,
    { ...grid, method: "manual", beats: [62, 196] },
    1,
    true,
  );
  expect(choice.map((s) => s.title)).toEqual([
    "Tal como llegó",
    "Escuchar la voz",
  ]);
  expect(choice[0].edl.acts[0][0].inFrame).toBe(0);
  const focus = choice[1];
  expect(focus.detail).toContain("17:43");
  expect(focus.detail).toContain("3,4 s");
  expect(focus.detail).toContain("solo el sonido original");
  expect(validate(focus.edl, catalog).durationFrames).toBe(240);
  expect(
    focus.edl.acts.map((act) =>
      act.map((c) => [
        c.inFrame,
        c.outFrame,
        c.keepOriginalAudio,
        !!c.muteMusic,
      ]),
    ),
  ).toEqual([
    [[31826, 31886, true, true]],
    [[31886, 32024, true, true]],
    [[32024, 32066, true, true]],
  ]);
});

test.each([
  [15, 51, 240, 0, false],
  [35949, 35985, 240, 35760, true],
  [120, 156, 66, 105, true],
  [2000, 2900, 1200, 1850, false],
])(
  "conserva la frase %i–%i en un montaje de %i fotogramas",
  (start, end, total, first, quietClose) => {
    const c = singleRecording(
      {
        ...hiddenClip,
        voice: [{ inFrame: start, outFrame: end }],
        transcript: [
          {
            inFrame: start,
            outFrame: end,
            text: "Palabras que solo recordamos aquí",
          },
        ],
      },
      total,
    );
    const [, story] = discoverStories(c, grid, 1, true);
    const [open, middle, close] = story.edl.acts.flat();
    expect(story.detail).not.toContain("recordamos");
    expect(open.inFrame).toBe(first);
    expect(open.outFrame).toBe(middle.inFrame);
    expect(middle.outFrame).toBe(close.inFrame);
    expect(middle.inFrame).toBeLessThanOrEqual(start);
    expect(middle.outFrame).toBeGreaterThanOrEqual(end);
    expect(close.outFrame).toBe(first + total);
    expect(!!close.muteMusic).toBe(quietClose);
    expect(validate(story.edl, c).durationFrames).toBe(total);
  },
);

test("solo ofrece música si hay tres segundos para oírla al abrir o al volver", () => {
  for (const [lead, tail] of [
    [89, 70],
    [90, 71],
    [108, 89],
    [109, 90],
  ]) {
    // The cue gets eight frames before and 27 after, irrespective of the beat grid.
    const total = 2 * (lead + 8) + 60;
    const cat = singleRecording(
      { ...hiddenClip, voice: [{ inFrame: 1500, outFrame: 1560 }] },
      total,
    );
    const [, s] = discoverStories(cat, grid, 1, true);
    const [open, middle, close] = s.edl.acts.flat();
    expect(open.outFrame - open.inFrame).toBe(lead);
    expect(close.outFrame - close.inFrame).toBe(tail);
    expect(!!open.muteMusic).toBe(lead < 90);
    expect(!!close.muteMusic).toBe(tail < 90);
    expect(middle.muteMusic).toBe(true);
    expect(s.edl.acts.flat().every((c) => c.keepOriginalAudio)).toBe(true);
  }
});

test("omite la propuesta cuando faltan señales, márgenes, privacidad o acuerdo entre las pistas", () => {
  const cue = { inFrame: 31894, outFrame: 31997 };
  const variants: Partial<Catalog["clips"][number]>[] = [
    { photo: true, hasAudio: false },
    { hasAudio: false },
    { voice: null },
    { voice: [] },
    { voice: [{ inFrame: 14, outFrame: 51 }] },
    { voice: [{ inFrame: 35845, outFrame: 35986 }] },
    { voice: [{ inFrame: 500, outFrame: 535 }] },
    { voice: [{ inFrame: 1000, outFrame: 1901 }] },
    { voice: [cue, { inFrame: 33000, outFrame: 33060 }] },
    { voice: [cue, { inFrame: 475, outFrame: 456 }] },
    { transcript: [{ inFrame: 35900, outFrame: 36001, text: "Otra voz" }] },
    { reservedVoice: [cue] },
    { transcript: [{ ...cue, text: "Keep this private" }] },
    { transcript: [{ ...cue, text: "Hasta luego", intent: "delicate" }] },
    { transcript: [{ ...cue, text: "Te quiero mucho", intent: "routine" }] },
    {
      transcript: [
        { inFrame: 31894, outFrame: 31915, text: "¿Dónde dejamos las cajas?" },
        { inFrame: 31916, outFrame: 31997, text: "¡Feliz cumpleaños!" },
      ],
    },
    {
      transcript: [
        { inFrame: 31894, outFrame: 31915, text: "Por favor, no" },
        { inFrame: 31916, outFrame: 31997, text: "me grabes" },
      ],
    },
  ];
  for (const patch of variants) {
    const choices = discoverStories(
      singleRecording({ ...hiddenClip, ...patch }),
      grid,
      1,
      true,
    );
    expect(
      choices.map((s) => s.kind),
      JSON.stringify(patch),
    ).toEqual(["sequence"]);
  }
  for (const c of [
    singleRecording(hiddenClip, 132),
    singleRecording(
      { ...hiddenClip, frames: 240, voice: [{ inFrame: 60, outFrame: 120 }] },
      240,
    ),
    singleRecording(
      { ...hiddenClip, voice: [{ inFrame: 1000, outFrame: 1901 }] },
      1200,
    ),
  ])
    expect(discoverStories(c, grid, 1, true).map((s) => s.kind)).toEqual([
      "sequence",
    ]);
  expect(
    discoverStories(singleRecording(), grid, 1, false).map((s) => s.kind),
  ).toEqual(["sequence"]);
});
