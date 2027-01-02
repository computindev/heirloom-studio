import { expect, test } from "vitest";
import { firstRecording } from "../src/first-recording";
import { captionProject } from "./caption-project";
import { clean } from "../src/arrange";
import { firstVoiceCue } from "../src/first-voice";
import type { Project } from "../src/schemas/commands";
import type { Catalog } from "../src/schemas/contracts";

type Clip = Catalog["clips"][number];
function muted(patch: Partial<Clip> = {}, end = 420) {
  const p = captionProject(
    [
      {
        inFrame: 531,
        outFrame: 538,
        text: "últimas palabras",
        omissionBefore: true,
      },
    ],
    {
      frames: 540,
      voice: [
        [153, 196],
        [213, 249],
        [295, 344],
        [381, 441],
        [479, 540],
      ].map(([inFrame, outFrame]) => ({ inFrame, outFrame })),
      ...patch,
    },
  );
  const clip = p.catalog!.clips[0];
  p.catalog = { ...p.catalog!, clips: [clip] };
  p.musicId = "walzer-tender";
  p.protectVoices = true;
  p.editingDigests = { voice: "e".repeat(64) };
  p.output!.frames = end;
  p.output!.receipt!.final = {
    ...p.output!.receipt!.final!,
    sha256: "a".repeat(64),
    frames: end,
  };
  p.edl = {
    ...p.edl!,
    durationFrames: end,
    acts: [0, 140, 280].map((inFrame, i) => [
      {
        cutId: String(i),
        locked: false,
        clipId: "voice",
        inFrame,
        outFrame: i === 2 ? end : inFrame + 140,
        keepOriginalAudio: false,
      },
    ]),
  };
  return p;
}

test("un solo gesto recupera el sonido de tres actos sin mover las imágenes", () => {
  const p = muted({
    transcript: null,
    voice: [{ inFrame: 56, outFrame: 401 }],
  });
  const before = structuredClone(p);
  const v = firstRecording(p)!;
  expect(v).toMatchObject({
    first: 0,
    last: 2,
    inFrame: 0,
    outFrame: 420,
    added: 0,
  });
  expect(v.acts).toEqual(
    clean(p.edl!).map((a) =>
      a.map((c) => ({ ...c, keepOriginalAudio: true, muteMusic: true })),
    ),
  );
  expect(p).toEqual(before);
});
test("la pista del final permite oír la llamada anterior y no la corta en el segundo catorce", () => {
  const p = muted();
  expect(firstVoiceCue(p)?.at).toBe(531);
  const v = firstRecording(p)!;
  expect(v).toMatchObject({
    first: 0,
    last: 2,
    inFrame: 0,
    outFrame: 540,
    added: 120,
  });
  expect(
    v.acts
      .flat()
      .map((c) => [c.inFrame, c.outFrame, c.keepOriginalAudio, c.muteMusic]),
  ).toEqual([
    [0, 140, true, true],
    [140, 280, true, true],
    [280, 540, true, true],
  ]);
});
test("no abre un micrófono reservado, una petición de privacidad, ni evidencia ajena al montaje", () => {
  for (const patch of [
    { reservedVoice: [{ inFrame: 520, outFrame: 531, bounded: true }] },
    { reservedVoice: [{ inFrame: 0, outFrame: 12 }] },
    {
      transcript: [
        {
          inFrame: 235,
          outFrame: 310,
          text: "No me grabes",
          intent: "delicate" as const,
        },
      ],
    },
    { voice: [{ inFrame: 465, outFrame: 500 }] },
    { voice: null },
    { voice: [{ inFrame: 23, outFrame: 999 }] },
    { photo: true },
    { hasAudio: false },
  ])
    expect(firstRecording(muted(patch))).toBeUndefined();
});
test("no recorta el intercambio para que quepa ni lo extiende dentro de otra toma", () => {
  const p = muted();
  expect(
    firstRecording({ ...p, musicId: "piano", musicFrames: 539 }),
  ).toBeUndefined();
  expect(
    firstRecording({ ...p, musicId: "piano", musicFrames: 540 })?.added,
  ).toBe(120);
  const multiple = muted();
  const [first] = multiple.edl!.acts[0];
  multiple.edl = {
    ...multiple.edl!,
    acts: [
      [{ ...first, inFrame: 422, outFrame: 532 }],
      ...multiple.edl!.acts.slice(1),
    ],
    durationFrames: 390,
  };
  multiple.output!.frames = 390;
  multiple.output!.receipt!.final = {
    ...multiple.output!.receipt!.final!,
    frames: 390,
  };
  expect(firstRecording(multiple)).toBeUndefined();
});
test("la grabación se propone solo para una primera versión publicada y comprobable", () => {
  const p = muted();
  const variants: Partial<Project>[] = [
    { edl: undefined },
    { output: undefined },
    { revision: 7 },
    { proposalId: "pending" },
    { history: [p.output!] },
    { editingDigests: undefined },
    { mode: "fixture" },
    { protectVoices: false },
    { catalog: { ...p.catalog!, projectId: "old" } },
  ];
  for (const patch of variants)
    expect(firstRecording({ ...p, ...patch })).toBeUndefined();
});

test("la primera escucha conserva una pausa parcial elegida por la familia", () => {
  const p = muted();
  p.edl = {
    ...p.edl!,
    acts: p.edl!.acts.map((act) =>
      act.map((c) => ({ ...c, musicPause: { inFrame: 12, outFrame: 82 } })),
    ),
  };
  expect(firstVoiceCue(p)).toBeDefined();
  expect(firstRecording(p)).toBeUndefined();
});
test("la última palabra transcrita no demuestra dónde termina lo que falta", () => {
  const tail = {
    inFrame: 400,
    outFrame: 456,
    text: "inténtalo",
    omissionAfter: true,
  };
  const head = { inFrame: 0, outFrame: 60, text: "bien", omissionBefore: true };
  expect(
    firstRecording(muted({ transcript: [tail], voice: null })),
  ).toBeUndefined();
  expect(
    firstRecording(muted({ transcript: [head], voice: null })),
  ).toBeUndefined();
  const continuation = muted({
    transcript: [tail],
    voice: [{ inFrame: 445, outFrame: 493 }],
  });
  expect(firstRecording(continuation)?.outFrame).toBe(493);
  const startsEarlier = muted({
    transcript: [{ ...head, inFrame: 13 }],
    voice: [{ inFrame: 0, outFrame: 23 }],
  });
  expect(firstRecording(startsEarlier)?.inFrame).toBe(0);
});
test("una voz anterior no da permiso para elegir otra frase fuera de esa escucha", () => {
  const partial = muted({
    voice: [{ inFrame: 123, outFrame: 220 }],
    transcript: [
      { inFrame: 531, outFrame: 538, text: "última", omissionBefore: true },
    ],
  });
  const trial = firstRecording(partial);
  expect(trial).toMatchObject({
    inFrame: 0,
    outFrame: 420,
    added: 0,
    earlierOnly: true,
  });
  expect(firstRecording(muted())).toMatchObject({
    inFrame: 0,
    outFrame: 540,
    earlierOnly: false,
  });
});
