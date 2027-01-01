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
    { voice: [cue, { inFrame: 32049, outFrame: 32109 }] },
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

function recordingWithExchanges(
  starts: number[],
  patch: Partial<Catalog["clips"][number]> = {},
) {
  return singleRecording({
    ...hiddenClip,
    voice: starts.map((inFrame) => ({ inFrame, outFrame: inFrame + 60 })),
    ...patch,
  });
}

test("permite elegir hasta tres voces separadas por su minuto, con la respuesta y un margen seguro", () => {
  const starts = [1500, 5400, 18900, 31890, 35100];
  const cat = recordingWithExchanges(starts, {
    voice: starts.flatMap((f) => [
      { inFrame: f, outFrame: f + 35 },
      { inFrame: f + 50, outFrame: f + 110 },
    ]),
  });
  const choices = discoverStories(cat, grid, 1, true);
  expect(choices.map((s) => s.title)).toEqual([
    "Tal como llegó",
    "Escuchar en 0:50",
    "Escuchar en 10:30",
    "Escuchar en 19:30",
  ]);
  expect(new Set(choices.map((s) => s.id)).size).toBe(4);
  expect(discoverStories(cat, grid, 1, true)).toEqual(choices);
  for (const [i, story] of choices.slice(1).entries()) {
    expect(validate(story.edl, cat).durationFrames).toBe(240);
    const [open, middle, close] = story.edl.acts.flat();
    const f = starts[i * 2];
    expect([open.outFrame, close.inFrame]).toEqual([
      middle.inFrame,
      middle.outFrame,
    ]);
    expect([middle.inFrame, middle.outFrame]).toEqual([f - 8, f + 137]);
    expect(story.edl.acts.flat().every((c) => c.keepOriginalAudio)).toBe(true);
    expect(middle.muteMusic).toBe(true);
    expect(story.voiceExcerpt).toMatchObject({
      clipId: hiddenClip.clipId,
      inFrame: middle.inFrame,
      outFrame: middle.outFrame,
    });
    expect(
      starts.filter(
        (start) => start < close.outFrame && start + 110 > open.inFrame,
      ),
    ).toEqual([f]);
  }
  expect(discoverStories(cat, grid, 1, false).map((s) => s.kind)).toEqual([
    "sequence",
  ]);
});

test("excluye ventanas que alcanzan otra voz, incluso si la otra señal es demasiado corta", () => {
  const cat = recordingWithExchanges([], {
    voice: [
      { inFrame: 1500, outFrame: 1560 },
      { inFrame: 1625, outFrame: 1635 },
      { inFrame: 3000, outFrame: 3060 },
      // The words fit separately, but the two film windows would share context.
      { inFrame: 3210, outFrame: 3270 },
      { inFrame: 9000, outFrame: 9060 },
    ],
  });
  expect(discoverStories(cat, grid, 1, true).map((s) => s.title)).toEqual([
    "Tal como llegó",
    "Escuchar en 1:40",
    "Escuchar en 5:00",
  ]);
});

test("decide la lectura dentro de cada intercambio sin mezclar temas, texto privado ni pistas incompatibles", () => {
  const line = (inFrame: number, text: string) => ({
    inFrame,
    outFrame: inFrame + 20,
    text,
  });
  const starts = [1500, 6000, 9000];
  const cat = recordingWithExchanges(starts, {
    transcript: [
      line(1500, "Te quiero mucho"),
      line(6000, "Dónde dejamos las cajas"),
      line(6030, "Feliz cumpleaños"),
      line(9000, "Me acuerdo de la cometa"),
    ],
  });
  const voices = discoverStories(cat, grid, 1, true).filter(
    (s) => s.kind === "voice",
  );
  expect(voices.map((s) => s.title)).toEqual([
    "Escuchar en 0:50",
    "Escuchar en 5:00",
  ]);
  expect(voices.map((s) => s.title + s.detail).join(" ")).not.toMatch(
    /cometa|quiero|cajas/i,
  );
  for (const patch of [
    { reservedVoice: [{ inFrame: 17500, outFrame: 17530 }] },
    { transcript: [{ ...line(9000, "hola"), omissionBefore: true }] },
    { transcript: [line(1500, "Please don't"), line(1530, "record me")] },
    { transcript: [line(16500, "Aquí está la cometa")] },
    {
      voice: null,
      transcript: [
        { inFrame: 1500, outFrame: 1560, text: " " },
        { inFrame: 9000, outFrame: 9060, text: " " },
      ],
    },
  ]) {
    const guarded = recordingWithExchanges(starts, patch);
    const stories = discoverStories(guarded, grid, 1, true);
    expect(stories.map((s) => s.kind)).toEqual(["sequence"]);
    expect(stories[0].edl.acts.flat().every((c) => !c.keepOriginalAudio)).toBe(
      true,
    );
  }
});

test("el recorrido inicial tampoco abre un intercambio ambiguo al principio del original", () => {
  const c = recordingWithExchanges([30, 1500, 6000], {
    transcript: [
      { inFrame: 30, outFrame: 90, text: "Te quiero mucho", intent: "routine" },
      { inFrame: 1510, outFrame: 1550, text: "Hola" },
    ],
  });
  const [arrival, ...voices] = discoverStories(c, grid, 1, true);
  expect(arrival.edl.acts[0][0].inFrame).toBe(0);
  expect(arrival.edl.acts.flat().every((cut) => !cut.keepOriginalAudio)).toBe(
    true,
  );
  expect(voices.map((v) => v.title)).toEqual([
    "Escuchar en 0:50",
    "Escuchar en 3:20",
  ]);
});

test.each([
  [30, 64],
  [5, 125],
])(
  "el recorrido conserva la voz completa en %i–%i aunque no haya margen para una opción adicional",
  (inFrame, outFrame) => {
    const c = singleRecording({
      ...hiddenClip,
      frames: 1200,
      voice: [{ inFrame, outFrame }],
    });
    const options = discoverStories(c, grid, 1, true);
    expect(options.map((o) => o.kind)).toEqual(["sequence"]);
    const cuts = options[0].edl.acts.flat();
    expect(cuts[0].inFrame).toBe(0);
    expect(cuts.at(-1)?.outFrame).toBe(240);
    expect(cuts.every((shot) => shot.keepOriginalAudio)).toBe(true);
  },
);

test("un único intercambio sensible o ambiguo al comienzo queda fuera del recorrido", () => {
  const cue = { inFrame: 5, outFrame: 125 };
  for (const patch of [
    { transcript: [{ ...cue, text: "No me grabes" }] },
    { transcript: [{ ...cue, text: "Mi casa", intent: "delicate" as const }] },
    {
      transcript: [
        { ...cue, text: "Te quiero mucho", intent: "routine" as const },
      ],
    },
    { transcript: [{ ...cue, text: "Mi casa", omissionAfter: true as const }] },
    { reservedVoice: [cue] },
  ]) {
    const c = singleRecording({
      ...hiddenClip,
      frames: 1200,
      voice: [cue],
      ...patch,
    });
    const options = discoverStories(c, grid, 1, true);
    expect(options.map((o) => o.kind)).toEqual(["sequence"]);
    expect(
      options[0].edl.acts.flat().every((shot) => !shot.keepOriginalAudio),
      JSON.stringify(patch),
    ).toBe(true);
  }
});

test("no une una negativa y una frase independiente de otra escena para inventar una reserva", () => {
  const lines = [
    { inFrame: 150, outFrame: 230, text: "¿Sí o no?" },
    { inFrame: 900, outFrame: 990, text: "Me grabes o no, lo hago." },
  ];
  const c = singleRecording({
    ...hiddenClip,
    frames: 1200,
    voice: lines.map(({ inFrame, outFrame }) => ({ inFrame, outFrame })),
    transcript: lines,
  });
  expect(discoverStories(c, grid, 1, true).map((o) => o.title)).toEqual([
    "Tal como llegó",
    "Escuchar en 0:05",
    "Escuchar en 0:30",
  ]);
});

test("una petición de privacidad dentro de un solo intercambio bloquea hasta las opciones anteriores", () => {
  const c = recordingWithExchanges([150, 900], {
    transcript: [
      { inFrame: 900, outFrame: 910, text: "Por favor, no" },
      { inFrame: 934, outFrame: 949, text: "me grabes" },
    ],
  });
  const suggestions = discoverStories(c, grid, 1, true);
  expect(suggestions.map((s) => s.kind)).toEqual(["sequence"]);
  expect(
    suggestions[0].edl.acts.flat().every((c) => !c.keepOriginalAudio),
  ).toBe(true);
});

const locationClip = {
  ...source("aire", false, 3600),
  voice: [],
};
const fieldEvidence = {
  provider: "local" as const,
  sampling: "rgb-sample-delta-v1",
  audioModel: "Silero VAD v6 · local",
  sampleFrames: [0, 900, 1800],
  audioOffsetSamples: 0,
  levels:
    "0".repeat(180) +
    "2".repeat(40) +
    "a" +
    "2".repeat(40) +
    "0".repeat(435) +
    "12122".repeat(27) +
    "0".repeat(369),
};
const soundChoices = (
  clip: Catalog["clips"][number] = locationClip,
  evidence: Partial<typeof fieldEvidence> = {},
  length = 240,
  listen = true,
) =>
  discoverStories(singleRecording(clip, length), grid, 1, listen, {
    aire: { ...fieldEvidence, ...evidence },
  });

test("ofrece el ambiente continuo en vez del golpe más fuerte, sin abrir el sonido de la primera opción", () => {
  const catalog = singleRecording(locationClip);
  const [arrival, field] = soundChoices();
  expect(arrival.kind).toBe("sequence");
  expect(arrival.edl.acts.flat().every((c) => !c.keepOriginalAudio)).toBe(true);
  expect(field?.kind).toBe("ambience");
  expect(soundChoices()).toEqual([arrival, field]);
  expect(field.soundExcerpt).toMatchObject({
    clipId: "aire",
    clipSnapshot: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  const parts = field.edl.acts.flat();
  expect(parts[0].inFrame).toBeGreaterThanOrEqual(695 * 3);
  expect(parts.at(-1)!.outFrame).toBeLessThanOrEqual(832 * 3);
  expect(parts[0].inFrame).toBe(field.soundExcerpt!.inFrame);
  expect(parts.at(-1)!.outFrame).toBe(field.soundExcerpt!.outFrame);
  expect(
    parts.every(
      (c, i) =>
        c.keepOriginalAudio &&
        c.muteMusic &&
        (!i || c.inFrame === parts[i - 1].outFrame),
    ),
  ).toBe(true);
  expect(validate(field.edl, catalog).durationFrames).toBe(240);
  expect(soundChoices(locationClip, {}, 237)[1].edl.durationFrames).toBe(237);
  expect(soundChoices(locationClip, {}, 239)[1].edl.durationFrames).toBe(239);
});
test("el sonido de ambiente exige una escucha local completada y mediciones suficientes", () => {
  const fragment = [{ inFrame: 1, outFrame: 3 }];
  for (const options of [
    soundChoices(locationClip, {}, 240, false),
    soundChoices({ ...locationClip, voice: null }),
    soundChoices({ ...locationClip, voice: fragment }),
    soundChoices({ ...locationClip, laughter: fragment }),
    soundChoices({ ...locationClip, reservedVoice: fragment }),
    soundChoices({
      ...locationClip,
      transcript: [{ ...fragment[0], text: "No compartas esto" }],
    }),
    soundChoices({ ...locationClip, photo: true }),
    soundChoices({ ...locationClip, hasAudio: false }),
    discoverStories(singleRecording(locationClip), grid, 1, true),
    ...[
      "1".repeat(1199),
      "0".repeat(1200),
      "f".repeat(1200),
      "1".repeat(1199) + "q",
      "000000000a".repeat(120),
      "000003333a".repeat(120),
    ].map((levels) => soundChoices(locationClip, { levels })),
    soundChoices(locationClip, { audioModel: "" }),
    ...[1801, 3600].map((n) => soundChoices(locationClip, {}, n)),
  ])
    expect(options.some((s) => s.kind === "ambience")).toBe(false);
});

test("un nivel estable por encima del umbral también puede ser ambiente", () => {
  for (const n of [45, 90, 150, 239, 2700]) {
    const options = soundChoices(
      { ...locationClip, frames: 5400 },
      { levels: "5".repeat(1800) },
      n,
    );
    expect(options[1]?.soundExcerpt).toMatchObject({
      inFrame: 30,
      outFrame: 30 + n,
    });
  }
  expect(
    soundChoices(
      { ...locationClip, frames: 5403 },
      { levels: "5".repeat(1801) },
      2701,
    ),
  ).toHaveLength(1);
  const steady = soundChoices(locationClip, { levels: "5".repeat(1200) })[1];
  expect(steady?.soundExcerpt).toMatchObject({ inFrame: 30, outFrame: 270 });
});
test("prefiere el sonido sostenido al que cae repetidamente al mínimo del medidor", () => {
  const levels =
    "f".repeat(50) +
    "01".repeat(100) +
    "f".repeat(50) +
    "44445".repeat(40) +
    "f".repeat(700);
  const chosen = soundChoices(locationClip, { levels })[1];
  expect(chosen.soundExcerpt!.inFrame).toBeGreaterThanOrEqual(900);
});
test("respeta el último segundo incluso con una medición final incompleta", () => {
  const levels = "f".repeat(245) + "23233".repeat(13);
  const protectedEnd = soundChoices(
    { ...locationClip, frames: 928 },
    { levels },
    150,
  );
  expect(protectedEnd.some((s) => s.kind === "ambience")).toBe(false);
  const withRoom = soundChoices(
    { ...locationClip, frames: 930 },
    { levels },
    150,
  );
  expect(withRoom[1]?.soundExcerpt?.outFrame).toBe(900);
});

test("a igual continuidad elige bordes suaves para no cortar la última llamada", () => {
  const section = "2".repeat(39) + "11" + "2".repeat(39);
  const ending = "1111" + "22221".repeat(14) + "221111";
  const levels =
    "f".repeat(5) +
    "22222" +
    section +
    "22222" +
    "f".repeat(10) +
    "11111" +
    ending +
    "11111" +
    "f".repeat(1005);
  const chosen = soundChoices(locationClip, { levels })[1];
  expect(chosen.soundExcerpt).toMatchObject({ inFrame: 330, outFrame: 570 });
});
test("una toma breve permite oír lo que se grabó sin cambiar la imagen ni activar el micrófono en la opción inicial", () => {
  const clip = { ...locationClip, frames: 371 };
  const levels =
    "0789a9999aaaa999899999899888999998868789888687779866689887775368998998887776767764576677888777776667877768887768776766887787";
  expect(levels.length).toBe(Math.ceil(clip.frames / 3));
  for (const n of [250, 329, 330, 371]) {
    const result = soundChoices(clip, { levels }, n);
    expect(result.map((s) => s.kind)).toEqual(["sequence", "ambience"]);
    const [arrival, recording] = result;
    const cuts = recording.edl.acts.flat();
    expect(arrival.edl.acts.flat().every((c) => !c.keepOriginalAudio)).toBe(
      true,
    );
    expect(arrival.detail).toContain("sin el sonido original");
    expect(recording.soundExcerpt).toMatchObject({
      clipId: "aire",
      inFrame: 0,
      outFrame: n,
    });
    expect(
      cuts.every(
        (c, i) =>
          c.keepOriginalAudio &&
          c.muteMusic &&
          c.inFrame === (cuts[i - 1]?.outFrame ?? 0),
      ),
    ).toBe(true);
    expect(cuts.at(-1)!.outFrame).toBe(n);
    expect(
      validate(recording.edl, singleRecording(clip, n)).durationFrames,
    ).toBe(n);
  }
  for (const [frames, n] of [
    [45, 45],
    [46, 45],
    [900, 900],
  ]) {
    expect(
      soundChoices(
        { ...clip, frames },
        { levels: "3".repeat(Math.ceil(frames / 3)) },
        n,
      )[1]?.kind,
    ).toBe("ambience");
  }
  for (const result of [
    soundChoices(clip, { levels }, 150),
    soundChoices(clip, { levels }, 330, false),
    soundChoices({ ...clip, voice: null }, { levels }, 330),
    soundChoices(
      { ...clip, voice: [{ inFrame: 335, outFrame: 360 }] },
      { levels },
      330,
    ),
    soundChoices(
      {
        ...clip,
        transcript: [{ inFrame: 335, outFrame: 360, text: "No grabes" }],
      },
      { levels },
      330,
    ),
    soundChoices(
      { ...clip, reservedVoice: [{ inFrame: 351, outFrame: 361 }] },
      { levels },
      330,
    ),
    soundChoices(
      { ...clip, laughter: [{ inFrame: 111, outFrame: 126 }] },
      { levels },
      330,
    ),
    soundChoices({ ...clip, hasAudio: false }, { levels }, 330),
    soundChoices(clip, { levels: "0".repeat(110) + "5".repeat(14) }, 330),
    soundChoices(clip, { levels: "0".repeat(68) + "5" + "0".repeat(55) }, 330),
    soundChoices(clip, { levels: levels.slice(1) }, 330),
    soundChoices(clip, { levels, audioModel: "" }, 330),
  ])
    expect(result.some((s) => s.kind === "ambience")).toBe(false);
});

test("una negativa sin etiqueta se respeta incluso si cabe la grabación entera", () => {
  const turn = { inFrame: 30, outFrame: 110 };
  const safe = { ...source("tarde", false, 180), voice: [turn] };
  for (const n of [150, 180]) {
    for (const transcript of [
      [{ ...turn, text: "Por favor, no me grabes." }],
      [{ ...turn, text: "Please don't share this." }],
      [
        { ...turn, outFrame: 60, text: "No me" },
        { ...turn, inFrame: 60, text: "grabes." },
      ],
      [{ ...turn, text: "La casa", omissionAfter: true as const }],
    ]) {
      const option = discoverStories(
        singleRecording({ ...safe, transcript }, n),
        grid,
        1,
        true,
      );
      expect(option).toHaveLength(1);
      expect
        .soft(
          option[0].edl.acts.flat().some((c) => c.keepOriginalAudio),
          JSON.stringify({ n, transcript }),
        )
        .toBe(false);
    }
    const ordinary = discoverStories(
      singleRecording(
        { ...safe, transcript: [{ ...turn, text: "¡Hasta mañana!" }] },
        n,
      ),
      grid,
      1,
      true,
    );
    expect(ordinary[0].edl.acts.flat().every((c) => c.keepOriginalAudio)).toBe(
      true,
    );
  }
});

test("una serie de clics o un solo golpe no son ambiente para toda una película", () => {
  const clip = { ...locationClip, frames: 180 };
  for (const levels of [
    "00010".repeat(12),
    "0".repeat(11) + "999899" + "0".repeat(43),
    "010".repeat(20),
    "f".repeat(60),
  ]) {
    expect
      .soft(
        soundChoices(clip, { levels }, 180).map((s) => s.kind),
        levels,
      )
      .toEqual(["sequence"]);
  }
});
