import { expect, test } from "vitest";
import {
  captionFile,
  captionsFor,
  captionTimestamp,
  searchCaptions,
} from "../src/captions";
import { captionProject } from "./caption-project";

test("remapea el tramo original al MP4 y conserva una frase que cruza dos actos", () => {
  const p = captionProject(
    [
      { inFrame: 80, outFrame: 105, text: "¡Muy bien!" },
      { inFrame: 40, outFrame: 78, text: "¿Cómo estás, mamá?" },
      { inFrame: 40, outFrame: 78, text: "¿Cómo estás, mamá?" },
    ],
    {},
    [{ inFrame: 56, outFrame: 78, text: "Buenos días" }],
  );
  p.qa = {
    revision: 3,
    version: 1,
    engine: "ffmpeg",
    adjusted: false,
    checks: [],
    final: null,
  };
  p.proposal = { ...p.edl!, revision: 4 };
  const before = structuredClone(p);
  expect(captionsFor(p)).toEqual([
    { inFrame: 3, outFrame: 25, cutId: "A", text: "Buenos días" },
    { inFrame: 50, outFrame: 88, cutId: "B", text: "¿Cómo estás, mamá?" },
    { inFrame: 90, outFrame: 115, cutId: "C", text: "¡Muy bien!" },
  ]);
  expect(p).toEqual(before);
});

test("omite conversaciones al silenciar, reordenar o perder un fotograma entre actos", () => {
  const p = captionProject();
  const [a, b, c] = p.edl!.acts;
  const check = (acts: NonNullable<typeof p.edl>["acts"]) => {
    expect(captionsFor({ ...p, edl: { ...p.edl!, acts } })).toEqual([]);
  };
  check([a, [{ ...b[0], keepOriginalAudio: false }], c]);
  check([a, b, [{ ...c[0], keepOriginalAudio: false }]]);
  check([b, a, c]);
  check([a, c, b]);
  check([a, b, [{ ...c[0], inFrame: 76, outFrame: 111 }]]);
});

test("omite frases y conversaciones cortadas, incluso si las palabras caben pero falta voz", () => {
  for (const [inFrame, outFrame] of [
    [34, 60],
    [80, 111],
  ]) {
    const p = captionProject([{ inFrame, outFrame, text: "Un trozo" }]);
    expect(captionsFor(p)).toEqual([]);
    const q = captionProject(undefined, { voice: [{ inFrame, outFrame }] });
    expect(captionsFor(q)).toEqual([]);
  }
  const p = captionProject([{ inFrame: 35, outFrame: 110, text: "Completo" }]);
  expect(captionsFor(p)).toHaveLength(1);
  const receipt = p.output!.receipt!;
  p.output = {
    ...p.output!,
    frames: 119,
    receipt: { ...receipt, final: { ...receipt.final, frames: 119 } },
  };
  expect(captionsFor(p)).toEqual([]);
});

test("una respuesta delicada protege el intercambio completo y deja intactas otras tomas", () => {
  for (const reply of [
    { text: "No me grabes." },
    { text: "No lo compartas" },
    { text: "Lo hablamos luego", intent: "delicate" as const },
  ]) {
    const p = captionProject(
      [
        { inFrame: 40, outFrame: 60, text: "¿Me cuentas?" },
        { inFrame: 80, outFrame: 105, ...reply },
      ],
      {},
      [{ inFrame: 65, outFrame: 90, text: "Hola" }],
    );
    expect(captionsFor(p).map((c) => c.text)).toEqual(["Hola"]);
  }
});

test("respeta la marca delicada en otros idiomas y conserva una frase independiente", () => {
  const p = captionProject([
    { inFrame: 35, outFrame: 40, text: "你好", intent: "delicate" },
    { inFrame: 100, outFrame: 110, text: "Adiós" },
  ]);
  expect(captionsFor(p)).toEqual([
    { inFrame: 110, outFrame: 120, cutId: "C", text: "Adiós" },
  ]);
});

test("sin pista, texto, audio real o análisis definitivo no genera frases", () => {
  expect(captionsFor(captionProject(null))).toEqual([]);
  expect(captionsFor(captionProject([]))).toEqual([]);
  const p = captionProject();
  expect(captionsFor({ ...p, mode: "fixture" })).toEqual([]);
  expect(captionsFor({ ...p, indexErrors: { voice: "pendiente" } })).toEqual(
    [],
  );
  expect(
    captionsFor({
      ...p,
      evidence: {
        voice: {
          provider: "fixture",
          sampleFrames: [],
          sampling: "",
          audioOffsetSamples: 0,
        },
      },
    }),
  ).toEqual([]);
  expect(captionsFor(captionProject(undefined, { photo: true }))).toEqual([]);
  expect(captionsFor(captionProject(undefined, { hasAudio: false }))).toEqual(
    [],
  );
});

test("exige una exportación verificada de la edición actual en el mismo proyecto", () => {
  const p = captionProject();
  const output = p.output!;
  const receipt = output.receipt!;
  for (const diff of [
    { output: undefined },
    { edl: undefined },
    { catalog: undefined },
    { id: "otro" },
    { revision: 4 },
    { edl: { ...p.edl!, revision: 2 } },
    { edl: { ...p.edl!, durationFrames: 121 } },
    { output: { ...output, revision: 2 } },
    { output: { ...output, id: "" } },
    { output: { ...output, receipt: undefined } },
    { output: { ...output, frames: 121 } },
  ])
    expect(captionsFor({ ...p, ...diff })).toEqual([]);
  for (const change of [
    { passed: false },
    { sha256: "" },
    { decoded: false },
    { hasAudio: false },
    { fps: 24 },
    { frames: 122 },
  ]) {
    const final = { ...receipt.final, ...change };
    expect(
      captionsFor({
        ...p,
        output: {
          ...output,
          frames: final.frames,
          receipt: { ...receipt, final },
        },
      }),
    ).toEqual([]);
  }
});

test("busca con y sin tildes, respeta la ñ, los signos y el texto original", () => {
  const cues = captionsFor(
    captionProject([
      { inFrame: 40, outFrame: 70, text: "¡Qué año, mamá! ¿Sí?" },
    ]),
  );
  expect(searchCaptions(cues, "QUE AÑO Mama SI")).toEqual(cues);
  expect(searchCaptions(cues, "ano")).toEqual([]);
  expect(searchCaptions(cues, "mama\u0301")[0].text).toBe(
    "¡Qué año, mamá! ¿Sí?",
  );
  expect(searchCaptions(cues, "")).toEqual(cues);
});

test("redondea cada marca a milisegundos sin acumular deriva en minutos y horas", () => {
  expect(captionTimestamp(1)).toBe("00:00:00.033");
  expect(captionTimestamp(2, "srt")).toBe("00:00:00,067");
  expect(captionTimestamp(1799)).toBe("00:00:59.967");
  expect(captionTimestamp(1800)).toBe("00:01:00.000");
  expect(captionTimestamp(108001)).toBe("01:00:00.033");
});

test("genera WebVTT y SRT numerado, sin marcas ni saltos introducidos por el texto", () => {
  const cues = [
    {
      inFrame: 1,
      outFrame: 30,
      cutId: "B",
      text: "Mari\u0301a <3 &\n\n --> fin",
    },
    { inFrame: 32, outFrame: 33, cutId: "C", text: "  " },
    { inFrame: 33, outFrame: 33, cutId: "C", text: "Inválido" },
    { inFrame: 35, outFrame: 60, cutId: "C", text: "¡Sí!" },
  ];
  const first = "María &lt;3 &amp; --&gt; fin";
  expect(captionFile(cues, "vtt")).toBe(
    "WEBVTT\n\n00:00:00.033 --> 00:00:01.000\n" +
      first +
      "\n\n00:00:01.167 --> 00:00:02.000\n¡Sí!\n\n",
  );
  expect(captionFile(cues, "srt")).toBe(
    "1\r\n00:00:00,033 --> 00:00:01,000\r\n" +
      first +
      "\r\n\r\n2\r\n00:00:01,167 --> 00:00:02,000\r\n¡Sí!\r\n\r\n",
  );
});

test("la última sílaba no parpadea antes de una risa y las frases no comparten un fotograma redondeado", () => {
  const p = captionProject([
    { inFrame: 38, outFrame: 57, text: "Hoy..." },
    { inFrame: 56, outFrame: 74, text: "...salimos." },
    { inFrame: 80, outFrame: 83, text: "Ah." },
    { inFrame: 83, outFrame: 104, text: "(risas)" },
  ]);
  const original = structuredClone(p);
  const cues = captionsFor(p);
  expect(cues).toEqual([
    { cutId: "B", inFrame: 48, outFrame: 66, text: "Hoy..." },
    { cutId: "B", inFrame: 66, outFrame: 84, text: "...salimos." },
    { cutId: "C", inFrame: 90, outFrame: 114, text: "Ah. (risas)" },
  ]);
  expect(captionFile(cues, "srt")).toContain("00:00:03,000 --> 00:00:03,800");
  expect(searchCaptions(cues, "risas")).toEqual([cues[2]]);
  expect(p).toEqual(original);
});

test("el ajuste de lectura no atribuye palabras a otro corte ni alarga un silencio", () => {
  const p = captionProject([
    { inFrame: 70, outFrame: 75, text: "Ya." },
    { inFrame: 75, outFrame: 80, text: "Sí." },
    { inFrame: 86, outFrame: 103, text: "Ahora." },
  ]);
  expect(captionsFor(p).map((c) => [c.cutId, c.text])).toEqual([
    ["B", "Ya."],
    ["C", "Sí."],
    ["C", "Ahora."],
  ]);
});

test("los subtítulos no unen respuestas al omitir una palabra incierta", () => {
  const p = captionProject([
    { inFrame: 42, outFrame: 51, text: "I think" },
    { inFrame: 53, outFrame: 64, text: "so", omissionBefore: true },
  ]);
  expect(captionsFor(p).map((c) => c.text)).toEqual(["I think", "… so"]);
});

test("una omisión al empezar se ve en la cita, los subtítulos y los dos archivos", () => {
  const p = captionProject([
    {
      inFrame: 52,
      outFrame: 97,
      text: "te quiero.",
      omissionBefore: true,
      intent: "unknown",
    },
  ]);
  const cues = captionsFor(p);
  expect(cues.map((c) => c.text)).toEqual(["… te quiero."]);
  for (const format of ["vtt", "srt"] as const)
    expect(captionFile(cues, format)).toContain("… te quiero.");
});

test("el final omitido de una frase sigue separado incluso en un archivo de subtítulos", () => {
  const p = captionProject([
    { inFrame: 41, outFrame: 52, text: "Lo logramos", omissionAfter: true },
    { inFrame: 52, outFrame: 60, text: "¿Sí?" },
  ]);
  const cues = captionsFor(p);
  expect(cues.map((c) => c.text)).toEqual(["Lo logramos …", "¿Sí?"]);
  for (const format of ["vtt", "srt"] as const)
    expect(captionFile(cues, format)).toMatch(/Lo logramos …\r?\n/);
});
