import { expect, test } from "vitest";
import {
  cueTime,
  sourceTime,
  searchClips,
  previewClock,
  previewRange,
  type ClipFilters,
} from "../src/clip-search";
import { earlierVoice, firstVoiceCue } from "../src/first-voice";
import { captionProject } from "./caption-project";
import { clipCaptions } from "../src/captions";
import type { Catalog, Edl } from "../src/schemas/contracts";

type Clip = Catalog["clips"][number];
const base: Clip = {
  clipId: "a",
  sourceHash: "one",
  frames: 180,
  hasAudio: true,
  keyframeIds: ["1", "2", "3"],
  proxyId: "p",
  description: "Mañana en el jardín",
  transcript: [
    { text: "¿Dónde estás?", inFrame: 12, outFrame: 38 },
    { text: "¿DÓNDE ESTÁS ahora?", inFrame: 92, outFrame: 122 },
  ],
  voice: [{ inFrame: 11, outFrame: 40 }],
  laughter: [{ inFrame: 68, outFrame: 80 }],
  moments: [{ kind: "sonrisa", inFrame: 60, outFrame: 61 }],
  emotionScore: null,
  visualQuality: null,
};
const photo: Clip = {
  ...base,
  clipId: "b",
  description: "La plaza",
  photo: true,
  frames: 120,
  hasAudio: false,
  transcript: null,
  voice: null,
  laughter: null,
  moments: [{ kind: "abrazo", inFrame: 1, outFrame: 2 }],
};
const short: Clip = {
  ...base,
  clipId: "c",
  description: "Sonrisa sin confirmar",
  frames: 90,
  voice: null,
  laughter: [],
  transcript: null,
  moments: [],
};
const last: Clip = {
  ...short,
  clipId: "d",
  description: "Café del barrio",
  transcript: [{ text: "¡Qué alegría!", inFrame: 4, outFrame: 19 }],
};
const catalog: Catalog = {
  version: 1,
  projectId: "demo",
  fps: 30,
  targetFrames: 45,
  clips: [base, photo, short, last],
};
function take(clipId: string, inFrame: number) {
  return [
    {
      clipId,
      inFrame,
      outFrame: inFrame + 15,
      locked: false,
      keepOriginalAudio: false,
      cutId: clipId + inFrame,
    },
  ] as const;
}
const edl: Edl = {
  version: 1,
  revision: 1,
  catalogHash: "c",
  beatsHash: "b",
  durationFrames: 45,
  fps: 30,
  acts: [take("b", 0), take("a", 50), take("b", 15)],
};
const source = {
  catalog,
  edl,
  indexErrors: { a: "Imagen", c: "Audio", gone: "Antiguo" },
};
const ids = (q: ClipFilters = {}) =>
  searchClips(source, q).rows.map((c) => c.clipId);

test("busca en las descripciones sin depender de acentos, puntuación ni mayúsculas", () => {
  expect(ids({ text: "  MANANA, en el Jardin " })).toEqual(["a"]);
  expect(ids({ text: "café DEL" })).toEqual(["d"]);
  expect(ids({ text: "imposible" })).toEqual([]);
  expect(ids({ text: "   " })).toEqual(ids());
});
test("cada intervención coincidente conserva sus límites y el clip aparece una sola vez", () => {
  const { hits, rows } = searchClips(source, { text: "donde estas" });
  expect(rows).toEqual([base]);
  expect(hits).toEqual(
    base.transcript!.map((t) => ({ ...t, kind: "transcript", clipId: "a" })),
  );
  expect(searchClips(source, { text: "alegria" }).hits[0].inFrame).toBe(4);
  expect(searchClips(source, { text: "jardin" }).hits[0]).toMatchObject({
    kind: "description",
    inFrame: 0,
  });
});
test("la voz usa también los textos cronometrados sin duplicar las detecciones solapadas", () => {
  expect(ids({ moment: "voice" })).toEqual(["a", "d"]);
  expect(
    searchClips(source, { moment: "voice" }).hits.map((h) => h.inFrame),
  ).toEqual([11, 92, 4]);
  expect(
    searchClips(source, { moment: "transcript" }).hits.map((h) => h.inFrame),
  ).toEqual([12, 92, 4]);
});
test("las risas y los gestos requieren evidencia y apuntan al instante observado", () => {
  expect(searchClips(source, { moment: "laughter" }).hits).toMatchObject([
    { inFrame: 68, outFrame: 80, clipId: "a" },
  ]);
  expect(ids({ moment: "gestures" })).toEqual(["a", "b"]);
  expect(ids({ moment: "sonrisa" })).toEqual(["a"]);
  expect(ids({ moment: "abrazo" })).toEqual(["b"]);
  expect(ids({ moment: "sonrisa", text: "sonrisa" })).toEqual([]);
  expect(
    searchClips(source, { moment: "laughter", text: "jardin" }).hits[0].inFrame,
  ).toBe(68);
  expect(
    searchClips(source, { moment: "laughter", text: "ahora" }).hits[0].inFrame,
  ).toBe(92);
});
test("los filtros de medio, uso y pendientes se combinan y cuentan solo los clips actuales", () => {
  expect(ids({ media: "photo" })).toEqual(["b"]);
  expect(ids({ media: "video", usage: "used" })).toEqual(["a"]);
  expect(ids({ usage: "unused", pending: true })).toEqual(["c"]);
  expect(ids({ media: "photo", pending: true })).toEqual([]);
  expect(searchClips(source, { text: "plaza" })).toMatchObject({
    total: 4,
    pending: 2,
  });
  expect(searchClips({}, {})).toEqual({
    total: 0,
    pending: 0,
    rows: [],
    hits: [],
  });
  expect(searchClips({ catalog }, { usage: "unused" }).rows).toEqual([]);
});
test("ordena por duración o primera aparición, conserva empates y respeta la edición guardada", () => {
  const before = structuredClone(source);
  expect(ids({ order: "shortest" })).toEqual(["c", "d", "b", "a"]);
  expect(ids({ order: "longest" })).toEqual(["a", "b", "c", "d"]);
  expect(ids({ order: "timeline" })).toEqual(["b", "a", "c", "d"]);
  expect(ids({ order: "original" })).toEqual(["a", "b", "c", "d"]);
  expect(source).toEqual(before);
});
test("ignora tiempos rotos, voz sin audio y eventos fuera de las muestras disponibles", () => {
  const invalid: Clip = {
    ...photo,
    voice: [{ inFrame: 1, outFrame: 2 }],
    transcript: base.transcript,
    laughter: base.laughter,
  };
  const mixed: Catalog = {
    ...catalog,
    clips: [
      invalid,
      {
        ...short,
        voice: [{ inFrame: 2, outFrame: 222 }],
        laughter: [{ inFrame: 30, outFrame: 29 }],
      },
    ],
  };
  const p = {
    catalog: mixed,
    evidence: {
      b: {
        provider: "local" as const,
        sampling: "demo",
        sampleFrames: [20],
        audioOffsetSamples: 0,
      },
    },
  };
  for (const moment of ["voice", "laughter", "gestures", "transcript"] as const)
    expect(searchClips(p, { moment }).hits).toEqual([]);
  expect(searchClips(p, { text: "donde" }).hits).toEqual([]);
});
test("reproduce solo el intervalo elegido y deja contexto para un gesto de una muestra", () => {
  expect(previewRange(base, 12, 38)).toEqual({ inFrame: 12, outFrame: 38 });
  expect(previewRange(base, 60, 61)).toEqual({ inFrame: 45, outFrame: 91 });
  expect(previewRange(photo, 1, 2)).toEqual({ inFrame: 0, outFrame: 32 });
  expect(previewRange({ ...base, frames: 64 }, 60, 61)).toEqual({
    inFrame: 45,
    outFrame: 64,
  });
  expect(previewRange(base, 0)).toEqual({ inFrame: 0, outFrame: 180 });
});

test("laughter search uses timed English and Spanish annotations without exposing the surrounding words", () => {
  const clips: Catalog["clips"] = [
    {
      ...base,
      laughter: [{ inFrame: 12, outFrame: 25 }],
      transcript: [
        { text: "Words (LAUGHS)", inFrame: 12, outFrame: 25 },
        { text: "[ Se ríen ]", inFrame: 125, outFrame: 150 },
      ],
    },
    {
      ...short,
      transcript: [
        { text: "We laugh about that", inFrame: 2, outFrame: 12 },
        { text: "[no laughter]", inFrame: 15, outFrame: 25 },
        { text: "(risas]", inFrame: 28, outFrame: 35 },
        { text: "sub[laughing]title", inFrame: 39, outFrame: 49 },
        { text: "[laughs] Please stop filming", inFrame: 58, outFrame: 68 },
        { text: "[risas]", inFrame: 70, outFrame: 95 },
      ],
    },
    {
      ...last,
      transcript: [{ text: "[laughter]", inFrame: 12, outFrame: 25 }],
      reservedVoice: [{ inFrame: 18, outFrame: 21 }],
    },
    {
      ...photo,
      transcript: [{ text: "[laughter]", inFrame: 12, outFrame: 25 }],
    },
  ];
  expect(
    searchClips({ catalog: { ...catalog, clips } }, { moment: "laughter" })
      .hits,
  ).toEqual([
    {
      clipId: "a",
      kind: "laughter",
      text: base.description,
      inFrame: 12,
      outFrame: 25,
    },
    {
      clipId: "a",
      kind: "laughter",
      text: base.description,
      inFrame: 125,
      outFrame: 150,
    },
  ]);
});

test("la escucha sin transcripción cuenta sólo ventanas reproducibles de archivos sin palabras", () => {
  const first = {
    ...base,
    transcript: null,
    voice: [
      { inFrame: 60, outFrame: 90 },
      { inFrame: 30, outFrame: 45 },
      { inFrame: 255, outFrame: 266 },
    ],
  };
  const second = {
    ...short,
    transcript: [],
    voice: [{ inFrame: 19, outFrame: 29 }],
  };
  const library: { catalog: Catalog } = {
    catalog: {
      ...catalog,
      clips: [
        first,
        photo,
        second,
        last,
        { ...base, clipId: "private" },
        {
          ...first,
          clipId: "withheld",
          reservedVoice: [{ inFrame: 30, outFrame: 45 }],
        },
      ],
    },
  };
  const { rows, hits } = searchClips(library, { moment: "listen" });
  expect(rows.map((c) => c.clipId)).toEqual(["a", "c"]);
  expect(hits.map((h) => [h.kind, h.inFrame, h.outFrame])).toEqual([
    ["listen", 30, 45],
    ["listen", 60, 90],
    ["listen", 19, 29],
  ]);
  expect(
    searchClips(library, { moment: "listen", text: "donde" }).rows,
  ).toEqual([]);
});

test("Clips indica las omisiones en las coincidencias y en las frases de una toma", () => {
  const p: { catalog: Catalog } = {
    catalog: {
      ...catalog,
      clips: [
        {
          ...base,
          transcript: [
            {
              inFrame: 41,
              outFrame: 62,
              text: "te quiero.",
              omissionBefore: true,
            },
          ],
        },
      ],
    },
  };
  for (const query of [{ text: "quiero" }, { moment: "transcript" as const }]) {
    const result = searchClips(p, query);
    expect(result.hits[0]?.text).toBe("… te quiero.");
  }
});

test("subtítulos completos en el reloj del fragmento y sin palabras de un intercambio reservado", () => {
  const source = {
    ...base,
    frames: 400,
    voice: null,
    reservedVoice: [{ inFrame: 260, outFrame: 278 }],
    transcript: [
      { text: "Entrada cortada", inFrame: 30, outFrame: 50 },
      { text: "Aquí", inFrame: 55, outFrame: 65, omissionAfter: true },
      { text: "Salida cortada", inFrame: 70, outFrame: 85 },
      { text: "Palabras del mismo intercambio", inFrame: 245, outFrame: 257 },
    ],
  };
  expect(clipCaptions(source, 45, 75)).toEqual([
    { inFrame: 10, outFrame: 20, text: "Aquí …", cutId: base.clipId },
  ]);
  expect(clipCaptions(source, 0, source.frames).map((c) => c.text)).toEqual([
    "Entrada cortada",
    "Aquí …",
    "Salida cortada",
  ]);
  expect(clipCaptions({ ...source, photo: true }, 0, source.frames)).toEqual(
    [],
  );
  expect(
    clipCaptions({ ...source, hasAudio: false }, 0, source.frames),
  ).toEqual([]);
});

test("el reloj del fragmento conserva los centésimos al pasar del primer minuto", () => {
  expect(previewClock(30, 53)).toBe("1,00 s – 1,77 s");
  expect(previewClock(1799, 1801)).toBe("0:59,97 – 1:00,03");
  expect(previewClock(16706, 16842)).toBe("9:16,87 – 9:21,40");
  expect(previewClock(108000, 108045)).toBe("60:00,00 – 60:01,50");
});

test("desplazar por el reloj no cambia un fotograma al pasar del minuto", () => {
  for (let n = 0; n < 5926; n++) expect(sourceTime(cueTime(n))).toBe(n);
  for (const bad of [
    "",
    "-",
    "4.",
    "1:60",
    "-00:02",
    "1e2",
    "5:09:00",
    "000:01,2223",
    "9007199254740991",
  ])
    expect(sourceTime(bad)).toBeUndefined();
  expect(sourceTime("1:09,40")).toBe(2082);
  expect(sourceTime("69.4")).toBe(2082);
  expect(sourceTime("1.15")).toBe(35);
});

test("el primer montaje sin micrófono lleva al borde del salto sin copiar texto", () => {
  const p = captionProject();
  p.protectVoices = true;
  p.edl = { ...edl, revision: p.revision };
  const line = { inFrame: 60, outFrame: 85, text: "Solo para esta prueba" };
  for (const [edge, at] of [
    ["omissionBefore", 60],
    ["omissionAfter", 85],
  ] as const) {
    p.edl = {
      ...p.edl!,
      acts: [take("a", 0), take(last.clipId, 50), take("a", 15)],
    };
    p.catalog = {
      ...catalog,
      clips: [base, { ...last, transcript: [{ ...line, [edge]: true }] }],
    };
    expect(firstVoiceCue(p)).toEqual({
      clipNumber: 2,
      at,
      inFrame: at - 60,
      outFrame: last.frames,
      evidence: "omission",
    });
  }
  p.catalog = { ...catalog, clips: [photo, base] };
  expect(firstVoiceCue(p)).toEqual({
    clipNumber: 2,
    at: 11,
    inFrame: 0,
    outFrame: 70,
    evidence: "voice",
  });
  p.catalog = { ...catalog, clips: [last] };
  expect(firstVoiceCue(p)?.evidence).toBe("transcript");
  // The notice describes the whole mix. Even a partially audible source or
  // sound from another moment of the recording rules out that description.
  for (const [start, end] of [
    [12, 14],
    [50, 65],
  ]) {
    p.edl = {
      ...p.edl!,
      acts: [
        take("b", 0),
        [
          {
            ...take(last.clipId, start)[0],
            inFrame: start,
            outFrame: end,
            keepOriginalAudio: true,
          },
        ],
        take("b", 15),
      ],
    };
    expect(firstVoiceCue(p)).toBeUndefined();
  }
});

test("una pista sin análisis, un archivo excluido o una simulación no ofrecen voz", () => {
  const p = captionProject();
  p.protectVoices = true;
  p.edl = { ...edl, revision: p.revision };
  for (const clip of [
    photo,
    short,
    { ...short, voice: [] },
    { ...short, transcript: [{ inFrame: 2, outFrame: 9, text: "[risas]" }] },
    { ...short, voice: [{ inFrame: 88, outFrame: 92 }] },
    { ...short, reservedVoice: [{ inFrame: 10, outFrame: 30, bounded: true }] },
  ]) {
    p.catalog = { ...catalog, clips: [clip] };
    expect(firstVoiceCue(p)).toBeUndefined();
  }
  p.catalog = { ...catalog, clips: [base] };
  const simulated = {
    provider: "fixture" as const,
    sampling: "",
    sampleFrames: [],
    audioOffsetSamples: 0,
  };
  expect(firstVoiceCue({ ...p, mode: "fixture" })).toBeUndefined();
  expect(firstVoiceCue({ ...p, protectVoices: false })).toBeUndefined();
  expect(
    firstVoiceCue({ ...p, indexErrors: { a: "pendiente" } }),
  ).toBeUndefined();
  expect(firstVoiceCue({ ...p, evidence: { a: simulated } })).toBeUndefined();
  expect(firstVoiceCue({ ...p, output: undefined })).toBeUndefined();
  expect(firstVoiceCue({ ...p, revision: p.revision + 1 })).toBeUndefined();
  expect(firstVoiceCue({ ...p, history: [p.output!] })).toBeUndefined();
});

test("el aviso prefiere una grabación que sí aparece en la película", () => {
  const p = captionProject();
  p.protectVoices = true;
  p.edl = { ...edl, revision: p.revision };
  p.catalog = {
    ...catalog,
    clips: [
      {
        ...last,
        transcript: [
          {
            inFrame: 48,
            outFrame: 76,
            text: "Otras palabras",
            omissionBefore: true,
          },
        ],
      },
      base,
    ],
  };
  expect(firstVoiceCue(p)?.clipNumber).toBe(2);
  p.catalog = { ...p.catalog!, clips: [p.catalog!.clips[0], short] };
  expect(firstVoiceCue(p)).toMatchObject({ clipNumber: 1, outside: true });
});

test("el comienzo de una voz larga puede estar muy lejos de las palabras que sobrevivieron", () => {
  const gap = {
    clipNumber: 1,
    at: 495,
    inFrame: 435,
    outFrame: 555,
    evidence: "omission" as const,
  };
  const clip = {
    ...base,
    frames: 600,
    voice: [{ inFrame: 200, outFrame: 540 }],
  };
  expect(earlierVoice(clip, gap)).toEqual({ inFrame: 170, outFrame: 435 });
  expect(
    earlierVoice({ ...clip, voice: [{ inFrame: 434, outFrame: 440 }] }, gap),
  ).toBeUndefined();
  expect(
    earlierVoice({ ...clip, voice: [{ inFrame: 445, outFrame: 490 }] }, gap),
  ).toBeUndefined();
});
