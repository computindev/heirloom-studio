import { expect, test, vi } from "vitest";
import type { Catalog } from "../src/schemas/contracts";
import type { YearNote } from "../src/server/editorial/years";
import { finderInput, finderLimits } from "../src/library-finder-contract";
import { findMemories } from "../src/server/editorial/finder";

type Clip = Catalog["clips"][number];
const base: Clip = {
  clipId: "lake",
  sourceHash: "lake-original",
  frames: 180,
  hasAudio: true,
  keyframeIds: ["a", "b", "c"],
  proxyId: "lake.mp4",
  description: "Niñas jugando bajo la lluvia en el lago",
  transcript: [
    {
      inFrame: 12,
      outFrame: 39,
      text: "¿Dónde está el café? Palabras de prueba",
    },
    { inFrame: 64, outFrame: 83, text: "¿Dónde está el café?" },
  ],
  voice: null,
  laughter: [{ inFrame: 90, outFrame: 110 }],
  moments: [{ kind: "abrazo", inFrame: 110, outFrame: 111 }],
  emotionScore: null,
  visualQuality: null,
};
const project = (id: string, ...clips: [Clip, ...Clip[]]) => ({
  id,
  name: `Álbum ${id}`,
  catalog: {
    version: 1,
    projectId: id,
    fps: 30,
    targetFrames: 45,
    clips,
  } as Catalog,
});
const old = project("antiguo", {
  ...base,
  description: "Café del barrio",
  laughter: null,
  transcript: null,
});
const newer = project("reciente", base);
const input = (query: string, includeYearNotes = false) => ({
  query,
  includeYearNotes,
});

test("accented words find saved fragments across projects, with no source text in results", () => {
  const result = findMemories([newer, old], input("Café"));
  expect(
    result.matches.map(({ projectId, inFrame, outFrame, reasons }) => [
      projectId,
      inFrame,
      outFrame,
      reasons,
    ]),
  ).toEqual([
    ["reciente", 12, 39, ["transcript"]],
    ["reciente", 64, 83, ["transcript"]],
    ["antiguo", 0, undefined, ["description"]],
  ]);
  expect(JSON.stringify(result)).not.toMatch(
    /palabras de prueba|dónde|barrio|jugando/i,
  );
  expect(
    findMemories([newer], input("«DONDE ESTA EL CAFE»")).matches,
  ).toHaveLength(2);
  expect(findMemories([newer], input("cafetería")).matches).toEqual([]);
});

test("event cues require a saved interval and match text only in the same clip", () => {
  const other = {
    ...base,
    clipId: "other",
    description: "Estación",
    laughter: null,
  };
  const source = project("reciente", other, base);
  const result = findMemories(
    [old, source],
    input("El vídeo del lago donde alguien se puso a reír"),
  );
  expect(result.matches).toMatchObject([
    {
      projectId: "reciente",
      clipId: "lake",
      inFrame: 90,
      outFrame: 110,
      reasons: ["laughter", "description"],
    },
  ]);
  expect(findMemories([source], input("risas en la estación")).matches).toEqual(
    [],
  );
  expect(findMemories([source], input("risas en el río")).matches).toEqual([]);
  expect(
    findMemories([source], input("abrazo")).matches.map((r) => r.inFrame),
  ).toEqual([110, 110]);
  expect(findMemories([source], input("lago estación")).matches).toEqual([]);
});

test("explicitly opted-in notes can narrow a saved cue by documented year or find a topic", () => {
  const note: YearNote = {
    sourceHash: base.sourceHash,
    year: 1998,
    event: "Fiesta de San Juan",
    subject: "Familia",
    place: "Patio del Olmo",
    evidence: "Confirmación de prueba, reservada",
  };
  const load = vi.fn((id: string) =>
    id === "reciente" ? [note] : [{ ...note, exclude: true }],
  );
  expect(findMemories([newer, old], input("1998"), load).matches).toEqual([]);
  expect(load).not.toHaveBeenCalled();
  expect(
    findMemories([newer, old], input("Patio del Olmo"), load).matches,
  ).toEqual([]);
  expect(load).not.toHaveBeenCalled();
  const places = findMemories(
    [newer, old],
    input("Patio del Olmo", true),
    load,
  );
  expect(places.matches).toMatchObject([
    { projectId: "reciente", reasons: ["note"] },
  ]);
  expect(JSON.stringify(places)).not.toContain("Patio del Olmo");

  expect(
    findMemories([newer, old], input("San Juan en 1998 con risas", true), load)
      .matches,
  ).toMatchObject([
    {
      projectId: "reciente",
      inFrame: 90,
      outFrame: 110,
      reasons: ["laughter", "note"],
    },
  ]);
  const result = findMemories([newer, old], input("Familia", true), load);
  expect(result.matches).toMatchObject([
    { projectId: "reciente", inFrame: 0, reasons: ["note"] },
  ]);
  expect(JSON.stringify(result)).not.toMatch(
    /Familia|San Juan|1998|Confirmación/,
  );
  expect(
    findMemories([newer], input("1998", true), () => [
      { ...note, approximate: true },
    ]).matches,
  ).toEqual([]);
  expect(
    findMemories([newer], input("1998", true), () => [
      { ...note, sourceHash: "other-original" },
    ]).matches,
  ).toEqual([]);
  const probable = { ...note, year: { from: 1925, to: 1927 } };
  for (const query of ["1925", "1926", "1927", "2020", "Patio del Olmo"])
    expect(
      findMemories([newer], input(query, true), () => [probable]).matches,
    ).toEqual([]);
  expect(
    findMemories([newer], input("confirmación", true), () => [note]).matches,
  ).toEqual([]);
});

test("words and intervals reserved in a portable copy and synthetic evidence cannot match", () => {
  const archived = project("archivado", {
    ...base,
    reservedVoice: [
      { inFrame: 0, outFrame: 63 },
      { inFrame: 90, outFrame: 112 },
    ],
  });
  const failed = { ...newer, indexErrors: { lake: "Falta el análisis" } };
  const fixture = { ...newer, mode: "fixture" as const };
  const synthetic = {
    ...newer,
    evidence: {
      lake: {
        provider: "fixture" as const,
        sampleFrames: [],
        sampling: "fixture",
        audioOffsetSamples: 0,
      },
    },
  };
  expect(
    findMemories([archived, failed, fixture, synthetic], input("café")).matches,
  ).toMatchObject([{ projectId: "archivado", inFrame: 64, outFrame: 83 }]);
  expect(
    findMemories([archived, failed, fixture, synthetic], input("risas"))
      .matches,
  ).toEqual([]);
});

test("rejects empty and malformed requests, and bounds catalog and response work", () => {
  for (const invalid of [
    undefined,
    {},
    input("… ?"),
    input("   "),
    input("x".repeat(finderLimits.query + 1)),
    { query: "lago", includeYearNotes: "true" },
    ...["", null, undefined, ["antiguo"], "../../antiguo", "x".repeat(129)].map(
      (projectId) => ({ ...input("café"), projectId }),
    ),
    { ...input("café"), album: "antiguo" },
  ])
    expect(finderInput(invalid)).toBeUndefined();
  expect(finderInput(input("  café  "))).toEqual(input("café"));
  expect(finderInput({ ...input("  café  "), projectId: "antiguo" })).toEqual({
    ...input("café"),
    projectId: "antiguo",
  });
  const load = vi.fn(() => []);
  expect(findMemories([newer], input("¿De la…?", true), load).matches).toEqual(
    [],
  );
  expect(load).not.toHaveBeenCalled();
  const many = Array.from({ length: finderLimits.projects + 1 }, (_, i) =>
    project(String(i), base),
  );
  const result = findMemories(many, input("café", true), load);
  expect(result.matches).toHaveLength(finderLimits.results);
  expect(result.resultLimit).toBe(true);
  expect(result.scanLimit).toBe(true);
  expect(load).toHaveBeenCalledTimes(finderLimits.projects);
});

test("a damaged notebook marks the search partial while other local matches remain", () => {
  const result = findMemories([newer, old], input("café", true), (id) => {
    if (id === newer.id) throw Error("private internal detail");
    return [];
  });
  expect(result.notesUnavailable).toBe(true);
  expect(result.matches).toHaveLength(3);
  expect(JSON.stringify(result)).not.toContain("private internal detail");
});

test("keeps unavailable sources out of usable results and reports partial coverage", () => {
  const open = vi.fn((p: { id: string }) => p.id !== "reciente");
  const result = findMemories([newer, old], input("café"), undefined, open);
  expect(result.matches).toMatchObject([{ projectId: "antiguo", inFrame: 0 }]);
  expect(result.mediaUnavailable).toBe(true);
  expect(open).toHaveBeenCalledTimes(2);
  expect(
    findMemories([old], input("sin coincidencias"), undefined, open)
      .mediaUnavailable,
  ).toBe(false);
});

test("catalog checks stop at the clip budget", () => {
  const failing = { ...base, clipId: "pending" };
  const clips: [Clip, ...Clip[]] = [
    failing,
    ...Array<Clip>(finderLimits.clips - 1).fill(failing),
    base,
  ];
  const padded = {
    ...project("padded", ...clips),
    indexErrors: { pending: "Pendiente" },
  };
  const open = vi.fn(() => true);
  const result = findMemories([padded, old], input("café"), undefined, open);
  expect(result.scanLimit).toBe(true);
  expect(result.matches).toEqual([]);
  expect(open).not.toHaveBeenCalled();
});

test("an unquoted remembered sentence can contain a cue name", () => {
  const sentence = "Mi risa se escucha en el pasillo";
  const spoken = {
    inFrame: 30,
    outFrame: 60,
    text: "¡Mi risa se escucha, en el pasillo!",
  };
  const concept = project("evento", {
    ...base,
    description: "Se escucha gente en el pasillo",
    transcript: null,
  });
  for (const laughter of [null, base.laughter]) {
    const recording = project("frase", {
      ...base,
      transcript: [spoken],
      laughter,
    });
    for (const query of [sentence, "«" + sentence + "»"]) {
      expect(
        findMemories([concept, recording], input(query)).matches[0],
      ).toMatchObject({
        projectId: "frase",
        inFrame: 30,
        outFrame: 60,
        reasons: ["transcript"],
      });
    }
  }
  expect(findMemories([concept], input(sentence)).matches).toMatchObject([
    {
      projectId: "evento",
      inFrame: 90,
      outFrame: 110,
      reasons: ["laughter", "description"],
    },
  ]);
});

test("laughter requires timed evidence and respects the original sensitive exchange", () => {
  const annotation = { inFrame: 70, outFrame: 85, text: "[Risas]" };
  const recording = { ...base, transcript: [annotation], laughter: null };
  expect(
    findMemories([project("marker", recording)], input("risas")).matches,
  ).toMatchObject([{ inFrame: 70, outFrame: 85, reasons: ["laughter"] }]);
  for (const clip of [
    {
      ...recording,
      transcript: [{ ...annotation, text: "Hubo muchas risas" }],
    },
    {
      ...recording,
      transcript: [
        { inFrame: 5, outFrame: 40, text: "No me grabes" },
        annotation,
      ],
    },
    {
      ...recording,
      transcript: [
        { inFrame: 5, outFrame: 40, text: "No me grabes" },
        annotation,
      ],
      reservedVoice: [{ inFrame: 0, outFrame: 10 }],
    },
  ])
    expect(
      findMemories([project("silencio", clip)], input("risas")).matches,
    ).toEqual([]);
});

test("first results give matching projects and sources a turn before repeat hits", () => {
  const long = {
    ...base,
    transcript: null,
    voice: Array.from({ length: 13 }, (_, i) => ({
      inFrame: 10 * i,
      outFrame: 10 * i + 8,
    })),
  };
  const sparse = {
    ...long,
    clipId: "short",
    voice: [{ inFrame: 100, outFrame: 135 }],
  };
  const recent = project("nuevo", long, sparse);
  const earlier = project("viejo", { ...sparse, clipId: "earlier" });
  const result = findMemories([recent, earlier], input("voz"));
  expect(result.resultLimit).toBe(true);
  expect(result.matches).toHaveLength(12);
  expect(result.matches.slice(0, 3).map(({ clipId }) => clipId)).toEqual([
    "lake",
    "earlier",
    "short",
  ]);
});

test("a description from a second source survives a page of repeated phrases", () => {
  const dense = {
    ...base,
    transcript: Array.from({ length: 13 }, (_, i) => ({
      inFrame: i * 10,
      outFrame: i * 10 + 6,
      text: "Luz violeta",
    })),
  };
  const location = {
    ...base,
    transcript: null,
    description: "Luz violeta",
    clipId: "calle",
  };
  const result = findMemories(
    [project("reciente", dense), project("anterior", location)],
    input("Luz violeta"),
  );
  expect(result.matches).toHaveLength(12);
  expect(result.matches).toContainEqual(
    expect.objectContaining({ clipId: "calle", reasons: ["description"] }),
  );
  expect(result.matches[0].reasons).toEqual(["transcript"]);
});

test("a remembered sentence can cross consecutive transcript lines without crossing withheld audio", () => {
  const first = { text: "Recuerdo tu risa", inFrame: 4, outFrame: 29 };
  const second = { text: "en el", inFrame: 28, outFrame: 41 };
  const last = { text: "muelle. ¡Qué día!", inFrame: 51, outFrame: 66 };
  const recording = { ...base, transcript: [last, first, second] };
  const query = "tu risa en el muelle";
  for (const words of [
    query,
    "«" + query + "»",
    "recuerdo tu risa en el muelle que dia",
  ]) {
    const result = findMemories([project("bote", recording)], input(words));
    expect(result.matches).toMatchObject([
      { inFrame: 4, outFrame: 66, reasons: ["transcript"] },
    ]);
    expect(JSON.stringify(result)).not.toContain("muelle");
  }
  const only = [{ inFrame: 51, outFrame: 66, reasons: ["transcript"] }];
  expect(
    findMemories([project("bote", recording)], input("qué día")).matches,
  ).toMatchObject(only);
  for (const clip of [
    { ...recording, reservedVoice: [{ inFrame: 41, outFrame: 51 }] },
    { ...recording, reservedVoice: [{ inFrame: 36, outFrame: 46 }] },
    {
      ...recording,
      transcript: [first, second, { ...last, inFrame: 91, outFrame: 119 }],
    },
    {
      ...recording,
      transcript: [
        first,
        second,
        { text: "no", inFrame: 42, outFrame: 49 },
        last,
      ],
    },
    { ...recording, hasAudio: false },
  ]) {
    expect(
      findMemories([project("bote", clip)], input("«" + query + "»")).matches,
    ).toHaveLength(0);
  }
  const sensitive = {
    ...recording,
    transcript: [first, { ...second, intent: "delicate" as const }, last],
  };
  expect(
    findMemories([project("bote", sensitive)], input(query)).matches,
  ).toMatchObject([{ inFrame: 4, outFrame: 66, reviewAudio: true }]);
});

test("a continuous quote with no event words works even when split in two", () => {
  const recording = project("parque", {
    ...base,
    transcript: [
      { text: "important to the park", inFrame: 11, outFrame: 145 },
      {
        text: "because this is how earthquakes are sensed.",
        inFrame: 144,
        outFrame: 170,
      },
    ],
  });
  expect(
    findMemories([recording], input("the park because this is how")).matches,
  ).toMatchObject([{ inFrame: 11, outFrame: 170, reasons: ["transcript"] }]);
  expect(
    findMemories([recording], input("earthquakes important")).matches,
  ).toEqual([]);
});

test("a remembered phrase made entirely of filler words still finds just the saved speech", () => {
  const words = project("verano", {
    ...base,
    transcript: [
      { text: "Te", inFrame: 21, outFrame: 28 },
      { text: "quiero, mamá", inFrame: 29, outFrame: 60 },
    ],
  });
  const lab = project("texto", {
    ...base,
    description: "Te quiero",
    transcript: null,
  });
  const notes = vi.fn(() => []);
  for (const query of ["Te quiero", "¡TE QUIERO!", "te"]) {
    const result = findMemories(
      [newer, old, lab, words],
      input(query, true),
      notes,
    );
    expect(result.suggestionsNeeded).toBe(false);
    expect(result.matches).toMatchObject([
      {
        projectId: "verano",
        inFrame: 21,
        outFrame: query === "te" ? 28 : 60,
        reasons: ["transcript"],
      },
    ]);
    expect(JSON.stringify(result)).not.toContain("mamá");
  }
  expect(findMemories([old, newer], input("de la")).suggestionsNeeded).toBe(
    true,
  );
  expect(notes).not.toHaveBeenCalled();
});

import { alignTranscript } from "../src/server/media/transcribe";
test("a discarded phrase breaks a literal quote without silencing the recording", () => {
  const clip = {
    ...base,
    voice: [{ inFrame: 0, outFrame: 160 }],
    transcript: null,
  };
  const { lines, reservedVoice } = alignTranscript(
    {
      transcription: [
        { offsets: { from: 0, to: 1000 }, text: "We went" },
        {
          offsets: { from: 1000, to: 1400 },
          text: "briefly east",
          tokens: [{ text: " briefly", p: 0.05 }],
        },
        { offsets: { from: 1400, to: 3500 }, text: "home together" },
      ],
    },
    clip,
  );
  expect(lines.map((l) => l.text)).toEqual(["We went", "home together"]);
  expect(reservedVoice).toBeUndefined();
  const movie = project("east", { ...clip, transcript: lines });
  expect(
    findMemories([movie], input("«We went home together»")).matches,
  ).toHaveLength(0);
  expect(findMemories([movie], input("«home together»")).matches).toHaveLength(
    1,
  );
});

test("a trailing omission ends a literal match even without a subsequent leading marker", () => {
  const film = project("summer", {
    ...base,
    transcript: [
      { inFrame: 0, outFrame: 20, text: "We went", omissionAfter: true },
      { inFrame: 21, outFrame: 40, text: "home together" },
    ],
  });
  expect(findMemories([film], input("«we went home»")).matches).toHaveLength(0);
  expect(findMemories([film], input("«we went»")).matches).toHaveLength(1);
});

const compare = {
  query: "¡Te quiero!",
  includeYearNotes: false,
  compareYears: true as const,
};
const datedRecording = (id: string, changes: Partial<Clip> = {}) =>
  project(id, {
    ...base,
    clipId: "original-" + id,
    sourceHash: "original-" + id,
    description: "Te quiero · descripción privada",
    transcript: [
      { text: "Te", inFrame: 6, outFrame: 14 },
      { text: "quiero, mamá", inFrame: 16, outFrame: 33 },
    ],
    ...changes,
  });
const datedNote = (id: string, year: YearNote["year"]): YearNote => ({
  sourceHash: "original-" + id,
  year,
  subject: "Te quiero",
  evidence: "Carta privada",
});

test("hear the years reveals only confirmed years for distinct exact spoken recordings", () => {
  const albums = [
    datedRecording("new"),
    datedRecording("old"),
    datedRecording("other"),
    datedRecording("same"),
  ];
  const load = (id: string) => [datedNote(id, id === "old" ? 1982 : 2020)];
  const result = findMemories(albums, compare, load);
  expect(result.matches).toMatchObject([
    { documentedYear: 1982, projectId: "old", inFrame: 6, outFrame: 33 },
    { documentedYear: 2020, projectId: "new", inFrame: 6, outFrame: 33 },
  ]);
  expect(JSON.stringify(result)).not.toMatch(
    /original-|Carta|privada|quiero|mamá|clipId/,
  );
  expect(findMemories(albums.slice(2), compare, load).matches).toEqual([]);
  expect(
    findMemories(albums, input("te quiero", true), load).matches,
  ).not.toHaveLength(0);
  expect(
    JSON.stringify(findMemories(albums, input("te quiero", true), load)),
  ).not.toContain("documentedYear");
  for (const compareYears of [false, null, 1, "true"])
    expect(finderInput({ ...compare, compareYears })).toBeUndefined();
  expect(finderInput({ ...compare, includeYearNotes: true })).toBeUndefined();
});

test("hear the years never pairs an uncertain date, repeated original, or protected and unspoken text", () => {
  const a = datedRecording("a");
  const b = datedRecording("b");
  const notes = (id: string) => [datedNote(id, id === "a" ? 1990 : 2000)];
  for (const bad of [
    { year: { from: 1990, to: 1992 } },
    { approximate: true },
    { exclude: true },
    { sourceHash: "orphan" },
  ])
    expect(
      findMemories([a, b], compare, (id) =>
        id === "a" ? [{ ...notes(id)[0], ...bad }] : notes(id),
      ).matches,
    ).toEqual([]);
  for (const change of [
    { hasAudio: false },
    { photo: true },
    { transcript: null },
    {
      transcript: [
        { text: "Te extraño, quiero volver", inFrame: 5, outFrame: 30 },
      ],
    },
    { transcript: [{ text: "[Te quiero]", inFrame: 5, outFrame: 30 }] },
    {
      transcript: [
        { text: "Te", inFrame: 5, outFrame: 15, omissionAfter: true },
        { text: "quiero", inFrame: 16, outFrame: 30 },
      ],
    },
    { reservedVoice: [{ inFrame: 14, outFrame: 16 }] },
    {
      transcript: [
        ...a.catalog.clips[0].transcript!,
        { text: "No me grabes", inFrame: 34, outFrame: 48 },
      ],
    },
  ])
    expect(
      findMemories([datedRecording("a", change), b], compare, notes).matches,
    ).toEqual([]);
  const copy = datedRecording("copy", {
    sourceHash: "original-a",
    transcript: null,
  });
  expect(findMemories([a, b, copy], compare, notes).matches).toEqual([]);
  expect(
    findMemories([a, b], compare, notes, (p) => p.id === "a"),
  ).toMatchObject({ matches: [], mediaUnavailable: true });
});

test("hear the years applies scan and result budgets before exposing dates", () => {
  const projects = Array.from({ length: finderLimits.projects + 1 }, (_, i) =>
    datedRecording(String(i)),
  );
  const notes = vi.fn((id: string) => [datedNote(id, 1970 + Number(id))]);
  const result = findMemories(projects, compare, notes);
  expect(result).toMatchObject({ scanLimit: true, resultLimit: true });
  expect(result.matches).toHaveLength(finderLimits.results);
  expect(notes).toHaveBeenCalledTimes(finderLimits.projects);
});

test("only the owner comparison can find a privately marked phrase and it respects the reviewed interval", () => {
  const a = datedRecording("a", { transcript: null });
  const b = datedRecording("b");
  const notes = (id: string) => [
    {
      ...datedNote(id, id === "a" ? 1970 : 1990),
      voiceMark: {
        sourceHash: "original-" + id,
        words: "Te quiero mucho, abuelo",
        inFrame: 41,
        outFrame: 122,
      },
    },
  ];
  const got = findMemories([a, b], compare, notes);
  // When the page is limited to one recording per year, a deliberate owner
  // mark takes priority over a transcript-only hit from the same year.
  const auto = datedRecording("other");
  const ordered = findMemories([auto, a, b], compare, (id) =>
    id === "other" ? [datedNote(id, 1990)] : notes(id),
  );
  expect(ordered.matches.map((m) => m.projectId)).toEqual(["a", "b"]);
  const pinned = { ...b, editingDigests: { "original-b": "private-digest" } };
  const verified = findMemories([auto, a, pinned], compare, notes);
  expect(verified.matches).toMatchObject([
    { projectId: "a" },
    { projectId: "b", canJoinMovie: true },
  ]);
  expect(verified.matches[0]).not.toHaveProperty("canJoinMovie");
  expect(JSON.stringify(verified)).not.toContain("private-digest");
  expect(got.matches).toMatchObject(
    [1970, 1990].map((documentedYear) => ({
      documentedYear,
      reasons: ["ownerVoice"],
      inFrame: 41,
      outFrame: 122,
    })),
  );
  expect(JSON.stringify(got)).not.toMatch(
    /abuelo|quiero|original-|Carta|privada/i,
  );
  for (const include of [true, false])
    expect(
      findMemories([a, b], input("abuelo", include), notes).matches,
    ).toEqual([]);
  expect(
    findMemories([a, b], { ...compare, query: "te quier" }, notes).matches,
  ).toEqual([]);
  expect(
    findMemories([a, b], { ...compare, query: "mucho abuelo" }, notes).matches,
  ).toHaveLength(2);
  for (const change of [
    { hasAudio: false },
    { photo: true },
    { frames: 110 },
    { reservedVoice: [{ inFrame: 0, outFrame: 10 }] },
    {
      transcript: [
        { text: "Mira", inFrame: 90, outFrame: 125 },
        { text: "No me grabes", inFrame: 127, outFrame: 157 },
      ],
    },
  ])
    expect(
      findMemories(
        [datedRecording("a", { transcript: null, ...change }), b],
        compare,
        notes,
      ).matches,
    ).toEqual([]);
  expect(
    findMemories([a, b], compare, (id) =>
      id === "a" ? notes(id) : [datedNote(id, 1990)],
    ).matches,
  ).toMatchObject([{ reasons: ["ownerVoice"] }, { reasons: ["transcript"] }]);
});

test("an explicit marked-phrase search finds a single missed recording at its exact interval", () => {
  const album = datedRecording("a", { transcript: null });
  const note = {
    ...datedNote("a", 1982),
    voiceMark: {
      sourceHash: "original-a",
      words: "¡Mira el colibrí, mamá!",
      inFrame: 34,
      outFrame: 79,
    },
  };
  const clue = { ...input("el colibri"), markedPhrases: true as const };
  expect(finderInput(clue)).toEqual(clue);
  const marks = vi.fn(() => [note]);
  expect(findMemories([album], input(clue.query), marks).matches).toEqual([]);
  expect(marks).not.toHaveBeenCalled();
  const single = findMemories([album], clue, marks);
  expect(single.matches).toMatchObject([
    {
      projectId: "a",
      clipNumber: 1,
      inFrame: 34,
      outFrame: 79,
      reasons: ["ownerVoice"],
      markedWords: note.voiceMark.words,
    },
  ]);
  expect(JSON.stringify(single)).not.toMatch(
    /original-a|Carta privada|clipId|canJoinMovie/,
  );
  for (const options of [
    { includeYearNotes: true },
    { compareYears: true },
    { markedPhrases: false },
  ])
    expect(finderInput({ ...clue, ...options })).toBeUndefined();
  for (const query of ["colibr", "mira mamá", "carta privada", "te quiero"])
    expect(findMemories([album], { ...clue, query }, marks).matches).toEqual(
      [],
    );
  expect(
    findMemories([album], clue, () => [{ ...note, exclude: true }]).matches,
  ).toEqual([]);
  expect(findMemories([album], clue, marks, () => false).matches).toEqual([]);
  expect(
    findMemories(
      [datedRecording("a", { reservedVoice: [{ inFrame: 35, outFrame: 45 }] })],
      clue,
      marks,
    ).matches,
  ).toEqual([]);
  expect(
    findMemories([album, { ...album, name: "Copia" }], clue, marks).matches,
  ).toEqual([]);
  for (const options of [
    input(clue.query, true),
    { ...compare, query: clue.query },
  ])
    expect(JSON.stringify(findMemories([album], options, marks))).not.toContain(
      note.voiceMark.words,
    );
});

test("locates just one complete audible mark in movie time across cuts and a photo", async () => {
  const { markedMovieFrame } = await import("../src/server/editorial/finder");
  const cut = (
    from: number,
    to: number,
    clipId = "voice",
    keepOriginalAudio = true,
  ) => ({ clipId, inFrame: from, outFrame: to, keepOriginalAudio });
  const first = cut(12, 50),
    last = { ...cut(50, 115), cutawayPhotoId: "photo" };
  const frame = (cuts: (typeof first)[]) =>
    markedMovieFrame(cuts, "voice", 24, 91);
  expect(frame([cut(22, 53, "other"), first, last])).toBe(43);
  expect(frame([cut(24, 91)])).toBe(0);
  expect(frame([cut(24, 40), cut(0, 20, "other"), cut(24, 91)])).toBe(36);
  for (const cuts of [
    [first],
    [last],
    [first, cut(50, 90)],
    [first, cut(51, 115)],
    [first, cut(49, 115)],
    [first, cut(50, 115, "other")],
    [first, cut(50, 115, "voice", false)],
    [cut(12, 50, "voice", false), last],
    [first, cut(0, 15, "other"), last],
    [first, last, cut(24, 100)],
  ])
    expect(frame(cuts)).toBeUndefined();
});
