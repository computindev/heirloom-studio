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
