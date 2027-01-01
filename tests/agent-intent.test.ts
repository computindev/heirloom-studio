import { expect, test } from "vitest";
import {
  changedRanges,
  indexTimeline,
  removedIntervals,
} from "../src/comparison";
import { pictureKey } from "../src/server/render/cache";
import type { Candidate } from "../src/agent/types";
import { keepShot, momentConflict } from "../src/kept-moment";
import type { Catalog } from "../src/schemas/contracts";
import type { Project } from "../src/schemas/commands";
import { compile, hash } from "../src/server/editorial/bounds";
import { applyPlan } from "../src/server/agent/apply";
import { localPlan } from "../src/server/agent/local";
import { readPlan } from "../src/server/agent/contract";
import {
  nextLocalCut,
  rememberOtherCut,
} from "../src/server/editorial/other-cut";
import { proposedEdit } from "../src/server/agent/proposal";
import { cutawayWindow } from "../src/cutaway";
import { clean } from "../src/arrange";
import {
  undoLastEdit,
  remember,
  messageContext,
  undoDepth,
  type Entry,
} from "../src/agent/history";

type Clip = Catalog["clips"][number];
const hug = { kind: "abrazo" as const, inFrame: 21, outFrame: 52 };
const clip = (clipId: string, extra: Partial<Clip> = {}): Clip => ({
  clipId,
  sourceHash: clipId,
  proxyId: clipId,
  frames: 120,
  hasAudio: false,
  keyframeIds: ["a", "b", "c"],
  description: "",
  transcript: null,
  voice: null,
  laughter: null,
  visualQuality: 0.5,
  emotionScore: null,
  ...extra,
});
const shot = (
  clipId: string,
  keepOriginalAudio = false,
  inFrame = 10,
  outFrame = 70,
) => ({ clipId, inFrame, outFrame, keepOriginalAudio });
function project(
  voice: Partial<Clip> = {},
  middle: Partial<Clip> = {},
  extra: Clip[] = [],
): Project {
  const catalog: Catalog = {
    version: 1,
    fps: 30,
    targetFrames: 180,
    projectId: "family",
    clips: [
      clip("talk", {
        hasAudio: true,
        voice: [{ inFrame: 20, outFrame: 55 }],
        ...voice,
      }),
      clip("middle", { moments: [hug], motion: 0.85, ...middle }),
      clip("end", { motion: 0.1 }),
      ...extra,
    ],
  };
  return {
    id: catalog.projectId,
    name: "Prueba",
    folderId: "folder",
    musicId: "music",
    musicFrames: 600,
    run: { id: "test", status: "succeeded", stage: "Listo", progress: 100 },
    targetFrames: 180,
    revision: 7,
    excluded: [],
    updated: 0,
    catalog,
    edl: compile(
      { acts: [[shot("talk")], [shot("middle")], [shot("end")]] },
      catalog,
      7,
    ),
    finish: { title: "Verano", credit: "Elena", color: "sun", dissolve: true },
  };
}
const es = "Conserva su voz, quita la música y termina con el abrazo.";
const en = "Keep her voice, drop the music, and end on the hug.";
function propose(p: Project, text: string, focus = 1, previous?: Candidate) {
  const count = (previous?.acts ?? p.edl!.acts).flat().length;
  return applyPlan(p, readPlan(localPlan(text, focus, count)), previous);
}

test("las preguntas no se comen las pruebas y el contexto remoto sigue limitado", () => {
  const p = project();
  const candidate = propose(p, "Título: El bosque").candidate!;
  let log: Entry[] = [];
  function submit(
    message: string,
    edit: boolean,
    provider: Entry["provider"] = "local",
    session = 1,
    error = false,
  ) {
    log = remember(log, {
      message,
      answer: "",
      changes: [],
      base: "a",
      provider,
      session,
      error,
      ...(edit ? { candidate } : {}),
    });
  }
  submit("antigua", true, "openai");
  for (let i = 0; i < 30; i++) submit("estado", false);
  submit("otro", true, "openai");
  for (let i = 0; i < 30; i++) submit("estado", false);
  log = undoLastEdit(log);
  expect(log).toMatchObject([{ message: "antigua" }]);
  expect(messageContext(log, "openai", 1)).toEqual([]);
  submit("después", false, "openai");
  expect(messageContext(log, "openai", 1)).toEqual(["después"]);
  log = [];
  submit("primer borrador", true, "openai");
  submit("segundo borrador", true, "gemini");
  for (let i = 0; i < 60; i++) submit("¿Cuánto dura?", false);
  expect(log.filter((x) => x.candidate).map((x) => x.message)).toEqual([
    "primer borrador",
    "segundo borrador",
  ]);
  expect(messageContext(log, "openai", 1)).toEqual([]);
  for (const text of ["A", "B", "C", "D"]) submit(text, false, "gemini");
  submit("oculto", false, "gemini", 1, true);
  submit("otro", false, "openai");
  submit("cambio", false, "gemini", 2);
  expect(messageContext(log, "gemini", 1)).toEqual(["B", "C", "D"]);
  expect(messageContext(log, "gemini", 2)).toEqual(["cambio"]);
  for (let i = 1; i <= 40; i++) submit("prueba " + i, true);
  for (let i = 1; i <= 40; i++) submit("status", false);
  expect(log.length).toBeLessThanOrEqual(2 * undoDepth + 1);
  for (let i = 40; i > 40 - undoDepth; i--) {
    const j = log.findLastIndex((e) => e.candidate);
    expect(log[j].message).toBe("prueba " + i);
    expect(log[j].boundary).toBeUndefined();
    log = log.slice(0, j);
  }
  expect(log).toMatchObject([{ message: "prueba 25", boundary: true }]);
  submit("otro intento", true);
  expect(log[0].boundary).toBe(true);
});

test("los siguientes cambios de la misma frase conservan la toma indicada", () => {
  for (const message of [
    "Baja el sonido original de la toma 3 en 9 dB y quita la música",
    "Pon la foto 5 en la toma 3 y quita la música",
    "Deja respirar la última toma y quita la música",
    "Hold shot 3, then keep the original voice",
    "Shorten shot 3 by 5 frames and preserve the original voice",
    "Mueve la toma 2 al final y baja el ruido del público en 9 dB",
  ])
    expect(
      localPlan(message, 1, 3).actions.map((a) => a.shot),
      message,
    ).toEqual([message.startsWith("Mueve") ? 2 : 3, 3]);
  expect(
    localPlan(
      "Deja respirar la última toma; quita la música",
      1,
      3,
    ).actions.map((a) => a.shot),
  ).toEqual([3, 1]);
  expect(
    localPlan(
      "Deja respirar la última toma y quita la música de la toma 2",
      1,
      3,
    ).actions.map((a) => a.shot),
  ).toEqual([3, 2]);
});

test("al cambiar una toma y bajar su audio no se cambia toda la mezcla", () => {
  for (const message of [
    "Hold shot 2 and lower the original sound by 6 dB",
    "Deja respirar la segunda toma y baja el audio original en 6 dB",
  ])
    expect(localPlan(message, 1, 3).actions.at(-1)).toEqual({
      op: "shotGain",
      shot: 2,
      amount: 6,
      text: "",
    });
  expect(
    localPlan(
      "Baja la música 6 dB y baja el audio original 6 dB",
      1,
      3,
    ).actions.at(-1)?.op,
  ).toBe("gain");
  // 12 dB is available for the film, never as an automatic fallback
  // for an edit of one shot.
  const p = project({ hasAudio: true }, { hasAudio: true });
  expect(() => propose(p, "Hold shot 2 and lower the voice by 12 dB")).toThrow(
    /0, 6 o 9 dB/,
  );
  expect(
    localPlan("Hold shot 2; lower the voice by 12 dB", 1, 3).actions.at(-1)?.op,
  ).toBe("gain");
});

test("no uses la antigua posición de una toma movida para editar otra grabación", () => {
  const p = project({ hasAudio: true }, { hasAudio: true });
  for (const text of [
    "Mueve la toma 1 al final y acorta la toma 1 en 3 fotogramas",
    "Move shot 1 to the end and lower the original audio of shot 1 by 6 dB",
    "Mueve la primera toma al final; toma 1 sin música",
  ])
    expect(() => propose(p, text), text).toThrow(/posición anterior/);
  for (const text of [
    "Move shot 1 to the end and lower the original audio of shot 2 by 6 dB",
    "Mueve la toma 3 al inicio y acorta la toma 2 en 3 fotogramas",
  ])
    expect(() => propose(p, text), text).toThrow(/posición anterior/);
  for (const focus of [1, 2, 3]) {
    const ambiguous = localPlan(
      "Move shot 1 to the end; lower the crowd by 9 dB",
      focus,
      3,
    );
    expect(ambiguous.actions).toEqual([]);
    expect(ambiguous.reply).toMatch(/nuevo orden/);
  }
  const r = propose(
    p,
    "Mueve la toma 2 al inicio; alarga la primera toma en 0,5 segundos",
  );
  expect(r.candidate?.acts.flat()[0]).toMatchObject({ clipId: "middle" });
});

test("ambos idiomas conservan el micrófono elegido y el silencio musical al mover un abrazo confirmado", () => {
  const p = project();
  const original = structuredClone(p);
  const result = propose(p, es);
  expect(propose(p, en)).toEqual(result);
  const candidate = result.candidate!;
  expect(candidate.acts.flat()).toEqual([
    { ...shot("talk", true), muteMusic: true },
    shot("end"),
    shot("middle"),
  ]);
  expect(candidate.finish).toEqual(p.finish);
  expect(proposedEdit(p, candidate).durationFrames).toBe(180);
  expect(result.changes).toHaveLength(3);
  expect(p).toEqual(original);
});

test("una voz ya activa no cambia de fuente y la pausa previa viaja con su toma", () => {
  const p = project();
  const draft = propose(
    p,
    "Toma 1 con audio; Toma 2 sin música; título: El mar",
  ).candidate!;
  const before = structuredClone(draft);
  const next = propose(p, en, 1, draft).candidate!;
  expect(next.acts.flat()).toEqual([
    { ...shot("talk", true), muteMusic: true },
    shot("end"),
    { ...shot("middle"), muteMusic: true },
  ]);
  expect(next.finish.title).toBe("El mar");
  expect(draft).toEqual(before);
});

test("informa lo que falta sin inventar el cierre ni perder cambios seguros", () => {
  const p = project({}, { moments: [], description: "abrazo familiar" });
  const result = propose(p, es);
  expect(result.answer).toMatch(/Sin confirmar · abrazo/);
  expect(result.hasUnconfirmedRequests).toBe(true);
  expect(result.candidate?.acts.flat()).toEqual([
    { ...shot("talk", true), muteMusic: true },
    shot("middle"),
    shot("end"),
  ]);
  const noChange = propose(p, "End on the hug");
  expect(noChange.candidate).toBeUndefined();
  expect(noChange.answer).toMatch(/abrazo/);
  expect(
    propose({ ...project(), mode: "fixture" }, "Termina con un abrazo")
      .candidate,
  ).toBeUndefined();
  const tooLong = project(
    {},
    { moments: [{ ...hug, inFrame: 0, outFrame: 91 }] },
  );
  expect(propose(tooLong, "Termina con el abrazo").answer).toMatch(
    /Sin confirmar/,
  );
});

test("un gesto fuera del montaje solo ocupa una toma disponible y no abre su micrófono", () => {
  const p = project({}, { moments: [] }, [
    clip("unused", {
      moments: [{ ...hug, inFrame: 80, outFrame: 104 }],
      hasAudio: true,
      transcript: [
        { inFrame: 62, outFrame: 88, text: "No me grabes", intent: "delicate" },
      ],
    }),
  ]);
  const result = propose(p, es).candidate!;
  expect(result.acts.flat()[0]).toEqual({
    ...shot("talk", true),
    muteMusic: true,
  });
  const last = result.acts.flat().at(-1)!;
  expect(last.clipId).toBe("unused");
  expect(last.inFrame).toBeLessThanOrEqual(80);
  expect(last.outFrame).toBeGreaterThanOrEqual(104);
  expect(last.keepOriginalAudio).toBe(false);
  expect(proposedEdit(p, result).durationFrames).toBe(180);
});

test("reconoce primera y última toma, conserva referencias en una frase y separa órdenes independientes", () => {
  expect(
    localPlan(
      "Shot 1 without music and keep her voice; last shot music off",
      2,
      3,
    ).actions.map((a) => a.shot),
  ).toEqual([1, 1, 3]);
  expect(
    localPlan(
      "Primera toma sin voz y con música; última toma sin música",
      2,
      3,
    ).actions.map((a) => a.shot),
  ).toEqual([1, 1, 3]);
  const moved = propose(
    project(),
    "Mueve la primera toma al final y deja solo su voz",
  ).candidate!;
  expect(moved.acts.flat().at(-1)).toEqual({
    ...shot("talk", true),
    muteMusic: true,
  });
  expect(
    propose(project(), "Start with the hug").candidate!.acts.flat()[0].clipId,
  ).toBe("middle");
});

test("distingue silencio de micrófono, música y atenuaciones globales", () => {
  const p = project();
  const a = propose(
    p,
    "Voice only; baja la música 12 dB; reduce original audio by 6 dB",
  ).candidate!;
  expect(a.finish).toMatchObject({ duckDb: 12, sourceReduction: 6 });
  expect(a.acts.flat()[0]).toEqual({ ...shot("talk", true), muteMusic: true });
  const b = propose(p, "sin voz", 1, a).candidate!;
  expect(b.acts.flat()[0]).toEqual({ ...shot("talk"), muteMusic: true });
  const c = propose(p, "Music only", 1, a).candidate!;
  expect(c.acts.flat()[0]).toEqual({ ...shot("talk"), muteMusic: false });
  expect(propose(p, "solo música", 1, a).candidate).toEqual(c);
  expect(propose(p, "No music", 1, a).candidate).toBeUndefined();
  expect(propose(p, "Duración", 1, a).answer).toMatch(
    /2,0 s de sonido original y 2,0 s sin música/,
  );
});

test("el primer título usa la franja inferior y una corrección conserva el estilo aprobado", () => {
  const p = project();
  expect(propose(p, "Título: La tarde").candidate!.finish).not.toHaveProperty(
    "lowerTitle",
  );
  p.finish = { ...p.finish!, title: "" };
  const next = propose(p, "Título: La tarde").candidate!;
  expect(next.finish).toMatchObject({ title: "La tarde", lowerTitle: true });
  expect(
    propose(p, "Título: Al fin", 1, next).candidate!.finish.lowerTitle,
  ).toBe(true);
  p.finish = { ...p.finish, lowerTitle: false };
  expect(propose(p, "Título: Un día").candidate!.finish.lowerTitle).toBe(false);
});

test("respeta citas, tildes, cifras y puntuación de títulos y créditos", () => {
  const p = project();
  const answer = propose(
    p,
    "Título: «¿Vienes, tú y yo? 2026; ¡Sí!» y créditos: “María, Ana y Luis”.",
  );
  expect(answer.candidate!.finish).toMatchObject({
    title: "¿Vienes, tú y yo? 2026; ¡Sí!",
    credit: "María, Ana y Luis",
  });
  expect(
    propose(p, 'Title "Mom, Dad and I; take 2!" and credits "Léo & Sue"')
      .candidate!.finish,
  ).toMatchObject({ title: "Mom, Dad and I; take 2!", credit: "Léo & Sue" });
  expect(
    propose(p, "Título: Julio, 2025. Tú y yo.").candidate!.finish.title,
  ).toBe("Julio, 2025. Tú y yo.");
  expect(
    propose(p, "Quita el título y borra los créditos").candidate!.finish,
  ).toMatchObject({ title: "", credit: "" });
  expect(
    propose(p, "Black and white and crossfade").candidate!.finish,
  ).toMatchObject({ color: "silver", crossfade: true, dissolve: false });
});

test("convierte segundos con coma o punto, conserva signos de desplazamiento y valida marcos completos", () => {
  const p = project();
  const a = propose(
    p,
    "Recorta la toma 2 0,5 segundos; desplaza la toma 3 -3 f",
  ).candidate!;
  expect(
    propose(p, "Trim shot 2 by 0.5 seconds; slip shot 3 -3 frames").candidate,
  ).toEqual(a);
  expect(a.acts.flat()).toEqual([
    shot("talk"),
    shot("middle", false, 10, 55),
    shot("end", false, 7, 67),
  ]);
  const b = propose(p, "Roll shot #2 +5 frames").candidate!;
  expect(b.acts.flat().slice(1)).toEqual([
    shot("middle", false, 10, 75),
    shot("end", false, 15, 70),
  ]);
  expect(proposedEdit(p, b).durationFrames).toBe(180);
});

test("una cláusula ambigua o negada evita ejecutar solo una parte de la orden", () => {
  for (const text of [
    "No quites la música",
    "Don't mute her voice",
    "No quiero otra toma",
    "Don't end on a hug",
    "No acortes la toma 2 15 f",
    "Sube la música 12 dB",
    "Baja la música 5,5 dB",
    "Acorta la toma 1 2,5 fotogramas",
    "Shorten shot 1 to 1 second",
    "Recorta 0 s",
    "Toma 2 sin música y publica el vídeo",
    "Toma 2 baja la música 3 dB",
    "Título: «Sin cerrar",
    "Color natural; inventa una voz",
    Array(9).fill("warm").join(";"),
  ]) {
    const plan = localPlan(text, 1, 3);
    expect(plan.actions, text).toEqual([]);
    expect(plan.reply, text).toBeTruthy();
  }
});

test("un error final deja intactas la película y la propuesta previa", () => {
  const p = project();
  const draft = propose(p, "Título: Viaje; toma 2 sin música").candidate!;
  const before = structuredClone({ p, draft });
  for (const text of [
    "Título: Otro; recorta la toma 2 46 f",
    "Color natural; mueve la toma 1 a la posición 7",
    "Título: Otro; baja la voz 7 dB",
    "Toma 2 sin música; título: " + "x".repeat(45),
    "Toma 1 con audio; toma 2 con audio",
    "Sin música; toma 2 sin música; toma 3 sin música",
    "Acorta la toma 3 5f; montaje dinámico",
  ])
    expect(() => propose(p, text, 1, draft), text).toThrow();
  expect({ p, draft }).toEqual(before);
});

test("global warmth in plain speech changes only the color and leaves specific or negative requests alone", () => {
  const p = project();
  p.finish = { ...p.finish!, color: "natural" };
  const expected = propose(p, "Tono cálido");
  expect(expected.candidate?.finish.color).toBe("sun");
  for (const text of [
    "Dale calidez a la película",
    "Dale más calidez al montaje.",
    "Hazla más cálida",
    "Haz el vídeo más cálido",
    "Make it warmer.",
    "Make the film warmer",
    "Warm up the colors",
  ])
    expect(propose(p, text), text).toEqual(expected);
  for (const text of [
    "No le des calidez a la película",
    "Dale calidez a la toma 2",
    "Dale más calidez a la voz",
    "Haz que suene más cálida",
    "Make shot 1 warmer",
    "Keep the film warmer at the end",
    "Don't warm up the colors",
    "Make the music warmer",
  ])
    expect(localPlan(text, 1, 3).actions, text).toEqual([]);
  expect(
    propose(p, "Título: Dale calidez a la película").candidate?.finish.color,
  ).toBe("natural");
  expect(
    propose(p, "Dale calidez a la película", 1, expected.candidate).candidate,
  ).toBeUndefined();
});

test("una instrucción repetida no crea un borrador por diferencias de valores predeterminados", () => {
  const p = project();
  expect(
    propose(p, "Con música; baja la música 14 dB; baja la voz 0 dB").candidate,
  ).toBeUndefined();
  expect(propose(p, "Quita la música; con música").candidate).toBeUndefined();
  expect(propose(p, "Color cálido; encadenado suave").changes).toEqual([
    "Encadenado suave",
  ]);
  const draft = propose(
    p,
    "Acorta la toma 1 en 3 fotogramas; mueve la toma 2 a la 3; baja la música 14 dB",
  ).candidate!;
  expect(draft.acts.flat()).toEqual([
    shot("talk", false, 10, 67),
    shot("end"),
    shot("middle"),
  ]);
  expect(draft.finish).toStrictEqual(p.finish);
});

test("una receta no olvida la pausa musical de una toma conservada", () => {
  const p = project();
  const result = propose(p, "Toma 1 sin música y montaje cronológico");
  expect(
    result.candidate!.acts.flat().find((c) => c.clipId === "talk"),
  ).toMatchObject({
    keepOriginalAudio: false,
    muteMusic: true,
  });
});

test("rechaza conversaciones delicadas con o sin etiqueta y palabras recortadas", () => {
  for (const transcript of [
    [
      {
        inFrame: 15,
        outFrame: 45,
        text: "Privado",
        intent: "delicate" as const,
      },
    ],
    [{ inFrame: 15, outFrame: 45, text: "No me grabes." }],
    [{ inFrame: 15, outFrame: 71, text: "Una frase demasiado larga" }],
  ]) {
    const p = project({ transcript });
    expect(() => propose(p, es)).toThrow(/conversación|sonido/);
    expect(p.edl!.acts.flat().some((c) => c.keepOriginalAudio)).toBe(false);
  }
});

test("mover una toma no puede separar las dos mitades audibles de una frase", () => {
  const p = project();
  p.edl = compile(
    {
      acts: [
        [shot("talk", true, 10, 40)],
        [shot("talk", true, 40, 70)],
        [shot("end")],
      ],
    },
    p.catalog!,
    7,
  );
  expect(() => propose(p, "Move shot 1 to the end")).toThrow(/conversación/);
  expect(() => propose(p, "Toma 2 sin voz")).toThrow(/conversación/);
  expect(propose(p, "Toma 2 sin música").candidate).toBeDefined();
});

test("la mezcla final puede cambiar la última pista audible y recuperar una conversación continua", () => {
  const p = project();
  const off = (clipId: string) => ({ ...shot(clipId), muteMusic: true });
  p.edl = compile(
    { acts: [[shot("talk")], [off("middle")], [off("end")]] },
    p.catalog!,
    p.revision,
  );
  const film = propose(
    p,
    "Drop the music, keep her voice, and end on the hug.",
  ).candidate!;
  expect(film.acts.flat()).toEqual([
    { ...off("talk"), keepOriginalAudio: true },
    off("end"),
    off("middle"),
  ]);
  expect(() => propose(p, "Drop the music")).toThrow();
  p.edl = compile(
    {
      acts: [
        [shot("talk", false, 10, 40)],
        [shot("talk", false, 40, 70)],
        [shot("end")],
      ],
    },
    p.catalog!,
    p.revision,
  );
  const restored = propose(
    p,
    "Toma uno con audio; toma dos con audio",
  ).candidate!;
  expect(restored.acts.flat().map((c) => c.keepOriginalAudio)).toEqual([
    true,
    true,
    false,
  ]);
  expect(
    propose(p, "Shot one without music; shot two music off")
      .candidate!.acts.flat()
      .map((c) => !!c.muteMusic),
  ).toEqual([true, true, false]);
});

test("una petición de apertura y otra de cierre se respetan juntas", () => {
  const p = project({
    moments: [{ kind: "sonrisa", inFrame: 15, outFrame: 50 }],
  });
  const draft = propose(p, "Mueve la primera toma al final").candidate!;
  const film = propose(
    p,
    "Empieza con una sonrisa y termina con el abrazo",
    1,
    draft,
  ).candidate!;
  expect(film.acts.flat().map((c) => c.clipId)).toEqual([
    "talk",
    "end",
    "middle",
  ]);
  expect(
    propose(p, "Mueve la toma número 2 a la posición tres").candidate!.acts,
  ).toEqual(film.acts);
  expect(propose(p, "Título: Una tarde juntos").candidate!.finish.title).toBe(
    "Una tarde juntos",
  );
  expect(propose(p, "Revisa el montaje").answer).toBeTruthy();
});

test("los planes estructurados reciben los mismos límites y no confunden un mandato sobre voz con otra toma", () => {
  const p = project();
  const ask = (text: string) =>
    applyPlan(
      p,
      readPlan({
        reply: "",
        actions: [{ op: "scene", shot: 1, text, amount: 0 }],
      }),
    );
  expect(ask("conserva su voz").candidate!.acts.flat()[0]).toEqual(
    shot("talk", true),
  );
  expect(() => ask("no quiero otra toma")).toThrow();
  expect(() => ask("toma 2 sin música")).toThrow();
  expect(() => ask("con audio y otra toma")).toThrow();
  expect(() => ask("con audio\x00")).toThrow();
});

test("con gente hablando al fondo, la pausa automática deja sitio a una respuesta cercana", () => {
  function scene(levels?: string) {
    const p = project({
      frames: 400,
      voice: [
        { inFrame: 30, outFrame: 133 },
        { inFrame: 141, outFrame: 159 },
        { inFrame: 265, outFrame: 364 },
      ],
    });
    p.edl = compile(
      { acts: [[shot("talk", true, 0, 217)], [shot("middle")], [shot("end")]] },
      p.catalog!,
      p.revision,
    );
    if (levels)
      p.evidence = {
        talk: {
          levels,
          sampleFrames: [],
          sampling: "local",
          audioOffsetSamples: 0,
          provider: "local",
        },
      };
    return p;
  }
  const crowd = scene("5".repeat(72) + "5666665577655" + "4".repeat(48));
  const result = propose(crowd, "Let this scene breathe.");
  expect(result.candidate?.acts[0][0].outFrame).toBe(226);
  expect(result.answer).toMatch(/respuesta/);
  expect(
    propose(crowd, "Alarga la toma 1 en 24 fotogramas").candidate?.acts[0][0]
      .outFrame,
  ).toBe(241);
  for (const p of [scene(), scene("1".repeat(134))])
    expect(
      propose(p, "Deja respirar esta escena.").candidate?.acts[0][0].outFrame,
    ).toBe(241);
});

test("dar aire conserva las otras tomas y termina antes de otra voz o de un gesto parcial", () => {
  const p = project();
  const longer = propose(p, "Deja respirar la última toma");
  expect(longer.candidate!.acts.flat()).toEqual([
    shot("talk"),
    shot("middle"),
    shot("end", false, 10, 100),
  ]);
  expect(propose(p, "Let the last shot breathe")).toEqual(longer);
  expect(
    propose(p, "Alarga la toma 2 en 0,5 segundos").candidate!.acts.flat()[1]
      .outFrame,
  ).toBe(85);
  const another = project({ voice: [{ inFrame: 80, outFrame: 105 }] });
  expect(
    propose(another, "Dale aire a la toma 1").candidate!.acts[0][0].outFrame,
  ).toBe(80);
  const late = project({
    moments: [{ kind: "sonrisa", inFrame: 78, outFrame: 101 }],
  });
  expect(
    propose(late, "Deja respirar esta escena").candidate!.acts[0][0].outFrame,
  ).toBe(78);
  expect(() => propose(late, "Extend shot 1 by 0.6 seconds")).toThrow(/margen/);
  const fixed = { ...p, musicFrames: 180 };
  expect(() => propose(fixed, "Deja respirar la última toma")).toThrow(
    /margen/,
  );
  const generated = { ...fixed, musicId: "walzer-tender" };
  expect(
    propose(generated, "Alarga la última toma 10 fotogramas").candidate!
      .acts[2][0].outFrame,
  ).toBe(80);
  expect(p.edl!.durationFrames).toBe(180);
});

test("la misma petición familiar en ambos idiomas conserva los intercambios breves y permite ilustrar una toma elegida", () => {
  const p = project(
    {},
    { hasAudio: true, moments: [], voice: [{ inFrame: 18, outFrame: 59 }] },
    [clip("photo", { photo: true }), clip("photo-b", { photo: true })],
  );
  const edl = compile(
    {
      acts: [
        [shot("talk", true)],
        [{ ...shot("middle", true), muteMusic: true }],
        [shot("end")],
      ],
    },
    p.catalog!,
    7,
  );
  p.edl = edl;
  const before = structuredClone(p);
  const original =
    "Make it more intimate, include more photographs and keep the original voice in the second scene.";
  const answer = propose(p, original);
  expect(answer.candidate).toBeDefined();
  expect(
    propose(
      p,
      "Hazla más íntima, incluye más fotos y conserva la voz original en la segunda escena.",
    ),
  ).toEqual(answer);
  const result = answer.candidate!;
  const after = proposedEdit(p, result);
  expect(result.acts.flat().every((c) => !c.cutawayPhotoId)).toBe(true);
  expect(answer.hasUnconfirmedRequests).toBe(true);
  expect(after.durationFrames).toBe(edl.durationFrames);
  expect(after.acts[1][0]).toMatchObject({
    ...shot("middle", true),
    muteMusic: true,
  });
  expect(result.finish).toMatchObject({
    crossfade: true,
    dissolve: false,
    duckDb: 18,
    softenAmbience: true,
    title: "Verano",
  });
  expect(p).toEqual(before);
  const chosen = propose(p, "Show photo 4 in shot 2", 2, result).candidate!;
  expect(chosen.acts[1][0].cutawayPhotoId).toBe("photo");
  const next = propose(p, "Título: Este verano", 2, chosen).candidate!;
  expect(next.acts).toEqual(chosen.acts);
  const removed = propose(
    p,
    "Quita la foto de la segunda escena",
    2,
    next,
  ).candidate!;
  expect(removed.acts[1][0].cutawayPhotoId).toBeUndefined();
  expect(removed.acts[1][0].keepOriginalAudio).toBe(true);
  expect(removed.acts[0]).toEqual(next.acts[0]);
  expect(() => propose(p, "Silencia la segunda toma", 2, next)).toThrow(
    /Quita la foto/,
  );
  expect(() => propose(p, "Otra toma", 2, next)).toThrow(/Quita la foto/);
  expect(() => propose(p, "Cronológico", 2, next)).toThrow(
    /ajustes anteriores/,
  );
  expect(
    propose(p, "Silencia la segunda toma", 2, removed).candidate?.acts[1][0]
      .keepOriginalAudio,
  ).toBe(false);
});
test("general photographs join a pair of stills and keep the highlighted reaction visible", () => {
  const still = (id: string, level: number) =>
    clip(id, {
      photo: true,
      signature: level.toString(16).padStart(2, "0").repeat(108),
    });
  const p = project(
    { frames: 300, voice: [{ inFrame: 110, outFrame: 150 }] },
    { moments: [], hasAudio: true },
    [
      still("left", 8),
      still("dark", 1),
      clip("same-view", { photo: true, signature: "0809".repeat(54) }),
      still("detail", 9),
      still("right", 10),
    ],
  );
  p.musicFrames = 1000;
  const reaction = { ...shot("talk", true, 30, 270), muteMusic: true };
  const brief = shot("middle", true, 0, 73);
  const pair = [shot("left", false, 0, 120), shot("right", false, 0, 120)];
  p.edl = compile(
    { acts: [[brief, reaction], pair, [shot("end")]] },
    p.catalog!,
    7,
  );
  const text =
    "Make it more intimate, include more photographs and keep the original voice in the second scene.";
  const trial = propose(p, text).candidate!;
  expect(trial.acts[0]).toEqual([brief, reaction]);
  expect(trial.acts[1].map((c) => c.clipId)).toEqual([
    "left",
    "detail",
    "right",
  ]);
  expect(trial.acts[1].every((c) => c.inFrame === 0 && c.outFrame >= 72)).toBe(
    true,
  );
  expect(trial.acts[1].reduce((sum, c) => sum + c.outFrame, 0)).toBe(240);
  expect(trial.acts[2]).toEqual([shot("end")]);
});

test("general photographs preserve opening and closing still holds and respect act boundaries", () => {
  const photos = Array.from({ length: 6 }, (_, i) =>
    clip("p" + i, { photo: true }),
  );
  const p = project({}, {}, photos);
  const full = (id: string) => shot(id, false, 0, 120);
  p.musicFrames = 1000;
  p.edl = compile(
    {
      acts: [
        [full("p0"), full("p2")],
        [shot("middle")],
        [full("p3"), full("p5")],
      ],
    },
    p.catalog!,
    7,
  );
  expect(propose(p, "More photographs")).toMatchObject({
    changes: [],
    hasUnconfirmedRequests: true,
  });
});

test("a general photo request leaves a short take and a featured exchange uncovered", () => {
  const p = project(
    { frames: 300, voice: [{ inFrame: 110, outFrame: 150 }] },
    { moments: [], hasAudio: true },
    [clip("still", { photo: true })],
  );
  const brief = shot("middle", true, 0, 73);
  const exchange = { ...shot("talk", true, 30, 270), muteMusic: true };
  p.edl = compile(
    { acts: [[brief], [exchange], [shot("end")]] },
    p.catalog!,
    7,
  );
  const automatic = propose(p, "More photographs");
  expect(automatic.candidate).toBeUndefined();
  expect(automatic.hasUnconfirmedRequests).toBe(true);
  const specific = propose(p, "Show photo 4 in the first scene");
  expect(specific.candidate?.acts[0][0]).toEqual({
    ...brief,
    cutawayPhotoId: "still",
  });
  expect(
    propose(p, "Keep the original voice while showing the photographs.", 2)
      .candidate?.acts[1][0],
  ).toEqual({ ...exchange, cutawayPhotoId: "still" });
});

test("automatic illustration skips an abrupt jump and respects an explicitly featured recording without voice labels", () => {
  const p = project(
    { frames: 180, voice: null, signature: "01".repeat(108) },
    { frames: 180, hasAudio: true, moments: [], signature: "09".repeat(108) },
    [clip("detail", { photo: true, signature: "0a".repeat(108) })],
  );
  const opening = shot("talk", true, 10, 160);
  const later = shot("middle", true, 10, 160);
  p.edl = compile({ acts: [[opening], [later], [shot("end")]] }, p.catalog!, 7);
  const trial = propose(p, "More photographs").candidate!;
  expect(trial.acts[0][0]).toEqual(opening);
  expect(trial.acts[1][0]).toEqual({ ...later, cutawayPhotoId: "detail" });
  const featured = propose(
    p,
    "Make it more intimate, include more photographs and keep the original voice in the second scene.",
  );
  expect(featured.hasUnconfirmedRequests).toBe(true);
  expect(featured.candidate?.acts).toEqual([[opening], [later], [shot("end")]]);
});

test.each([
  [
    "Keep the original voice in the second scene, shorten shot 2 by 6 frames",
    0,
    174,
  ],
  [
    "Lower the original sound in shot 2 by 6 dB, extend shot 2 by 6 frames",
    0,
    186,
  ],
  [
    "Keep the original voice in the second scene, slip shot 2 by 6 frames",
    6,
    186,
  ],
  [
    "Keep the original voice in the second scene, slip shot 2 by 180 frames",
    180,
    360,
  ],
  [
    "Keep the original voice in the second scene, roll shot 1 by 6 frames",
    6,
    180,
  ],
])(
  "retiming a featured recording keeps the reaction visible · %s",
  (request, start, end) => {
    const p = project(
      { frames: 240, voice: [] },
      { frames: 420, hasAudio: true, moments: [], voice: [] },
      [clip("still", { photo: true })],
    );
    p.edl = compile(
      {
        acts: [
          [shot("talk", false, 0, 100)],
          [shot("middle", true, 0, 180)],
          [shot("end")],
        ],
      },
      p.catalog!,
      7,
    );
    const before = structuredClone(p);
    expect(
      propose(p, "More photographs").candidate?.acts[1][0].cutawayPhotoId,
    ).toBe("still");
    const result = propose(p, request + ", and include more photographs.");
    expect(result.candidate?.acts[1][0]).toMatchObject({
      clipId: "middle",
      inFrame: start,
      outFrame: end,
      keepOriginalAudio: true,
    });
    expect(result.candidate?.acts[1][0].cutawayPhotoId).toBeUndefined();
    expect(result.hasUnconfirmedRequests).toBe(true);
    expect(p).toEqual(before);
  },
);

test("una sugerencia de fotos no abre otro micrófono ni esconde un abrazo", () => {
  const p = project({}, { hasAudio: true }, [clip("photo", { photo: true })]);
  expect(propose(p, "More photos").candidate).toBeUndefined();
  const result = propose(p, "Conserva su voz y muestra una foto", 1);
  expect(result.candidate?.acts[0][0]).toMatchObject({
    cutawayPhotoId: "photo",
    keepOriginalAudio: true,
  });
  expect(result.candidate?.acts[1][0]).toEqual(shot("middle"));
  expect(
    propose(p, "More photos", 1, result.candidate).candidate,
  ).toBeUndefined();
});

test("añadir fotos a la película no selecciona el micrófono de la toma enfocada", () => {
  const p = project({}, { hasAudio: true, moments: [], frames: 180 }, [
    clip("photo", { photo: true }),
  ]);
  const acts = clean(p.edl!);
  acts[0][0] = shot("talk", true);
  acts[1][0] = shot("middle", true, 10, 160);
  p.edl = compile({ acts }, p.catalog!, 7);
  for (const request of [
    "Include more photographs and lower the original sound by 6 dB",
    "Añade más fotos y baja el sonido original en 12 dB",
  ]) {
    const amount = request.includes("12") ? 12 : 6;
    expect(localPlan(request, 2, 3).actions.map((a) => a.op)).toEqual([
      "gain",
      "photos",
    ]);
    const v = propose(p, request, 2).candidate!;
    expect(v.finish.sourceReduction).toBe(amount);
    expect(v.acts.flat().some((c) => c.cutawayPhotoId)).toBe(true);
    expect(v.acts.flat().some((c) => c.originalReduction)).toBe(false);
  }
  expect(
    localPlan(
      "Add photos to the sequence and lower music by 14 dB and lower original sound by 12 dB",
      1,
      3,
    ).actions.map((a) => a.op),
  ).toEqual(["duck", "gain", "photos"]);
  expect(
    localPlan(
      "Keep the voice in shot 2, add more photos and lower the original sound by 6 dB",
      1,
      3,
    ).actions,
  ).toContainEqual({ op: "shotGain", shot: 2, amount: 6, text: "" });
});

test("letting this scene breathe extends the focused shot in both languages", () => {
  const p = project();
  const result = propose(p, "Let this scene breathe.", 3);
  expect(propose(p, "Extiende la toma 3 en 1 segundo", 1).candidate).toEqual(
    result.candidate,
  );
  expect(result).toEqual(propose(p, "Deja respirar esta escena.", 3));
  expect(result.candidate?.acts).toEqual([
    [shot("talk")],
    [shot("middle")],
    [shot("end", false, 10, 100)],
  ]);
  expect(result.candidate?.finish).toEqual(p.finish);
  expect(p.edl?.durationFrames).toBe(180);
  expect(proposedEdit(p, result.candidate!).durationFrames).toBe(210);
});

test("one timed photograph overlaps locally indexed voice and preserves its source and mix", () => {
  const p = project({ voice: [{ inFrame: 26, outFrame: 29 }] }, {}, [
    clip("photo", { photo: true }),
    clip("photo-b", { photo: true }),
  ]);
  const original = {
    ...shot("talk", true, 0, 90),
    muteMusic: true,
    originalReduction: 6 as const,
  };
  p.edl = compile(
    { acts: [[original], [shot("middle")], [shot("end")]] },
    p.catalog!,
    7,
  );
  const phrase = "Keep the original voice while showing the photographs.";
  const result = propose(p, phrase);
  expect(result).toEqual(
    propose(p, "Conserva la voz original mientras muestras las fotos."),
  );
  expect(result).toEqual(
    propose(
      p,
      "Keep the original voice in the first scene while showing the photographs.",
      3,
    ),
  );
  expect(result.candidate?.acts).toEqual([
    [{ ...original, cutawayPhotoId: "photo" }],
    [shot("middle")],
    [shot("end")],
  ]);
  const trial = proposedEdit(p, result.candidate!);
  expect(cutawayWindow(trial.acts[0][0])).toEqual({ start: 22, end: 67 });
  expect(trial.durationFrames).toBe(p.edl.durationFrames);
  expect(result.candidate?.finish).toEqual(p.finish);
  expect(propose(p, phrase, 1, result.candidate)).toMatchObject({
    answer: expect.stringMatching(/ya muestra una foto/),
    changes: [],
  });
  expect(clean(p.edl)[0][0]).toEqual(original);
});

test("voice illustration refuses muted, missing, sensitive, hidden or protected source ranges", () => {
  const phrase = "Keep the original voice while showing the photographs.";
  const scenarios = [
    { voice: [{ inFrame: 26, outFrame: 29 }], mic: false },
    { voice: [], mic: true },
    { voice: [{ inFrame: 1, outFrame: 10 }], mic: true },
    { voice: [{ inFrame: 28, outFrame: 38 }], mic: true, protected: true },
    {
      voice: [{ inFrame: 28, outFrame: 38 }],
      moments: [{ ...hug, inFrame: 25, outFrame: 40 }],
      mic: true,
    },
    {
      voice: [{ inFrame: 28, outFrame: 38 }],
      reservedVoice: [{ inFrame: 28, outFrame: 38 }],
      mic: true,
    },
  ];
  for (const { mic, protected: marked, ...evidence } of scenarios) {
    const p = project(evidence, {}, [clip("photo", { photo: true })]);
    p.edl = compile(
      { acts: [[shot("talk", mic, 0, 90)], [shot("middle")], [shot("end")]] },
      p.catalog!,
      7,
    );
    if (marked)
      p.edl = { ...p.edl, keptMoment: keepShot(p.edl.acts[0][0], p.catalog!) };
    expect(propose(p, phrase)).toMatchObject({
      hasUnconfirmedRequests: true,
      changes: [],
    });
    expect(propose(p, phrase).candidate).toBeUndefined();
  }
});

test("an alternate reorders whole passages and carries staged and saved sound and picture decisions", () => {
  const p = project(
    { voice: [{ inFrame: 45, outFrame: 80 }] },
    { hasAudio: true },
    [clip("photo", { photo: true }), clip("other")],
  );
  const talk = { ...shot("talk", true, 0, 60), cutawayPhotoId: "photo" };
  const continued = {
    ...shot("talk", true, 60, 110),
    muteMusic: true,
    originalReduction: 9 as const,
  };
  p.edl = compile(
    {
      acts: [
        [talk],
        [continued, shot("middle", true)],
        [shot("end"), shot("other")],
      ],
    },
    p.catalog!,
    7,
  );
  p.edl = { ...p.edl, keptMoment: keepShot(continued, p.catalog!) };
  const phrase = "Give me a completely different interpretation.";
  const result = propose(p, phrase);
  expect(result).toEqual(
    propose(p, "Dame una interpretación completamente diferente."),
  );
  const alternate = result.candidate!;
  const order = alternate.acts.flat();
  expect(order[0].clipId).not.toBe("talk");
  expect(order.at(-1)?.clipId).not.toBe("other");
  expect(order).toHaveLength(5);
  expect(order).toEqual(expect.arrayContaining(clean(p.edl).flat()));
  const act = alternate.acts.find((pieces) =>
    pieces.some((c) => c.clipId === "talk"),
  )!;
  expect(act.filter((piece) => piece.clipId === "talk")).toEqual([
    talk,
    continued,
  ]);
  const trial = proposedEdit(p, alternate);
  expect(trial.keptMoment).toEqual(p.edl.keptMoment);
  expect(trial.durationFrames).toBe(p.edl.durationFrames);

  const staged = propose(
    p,
    "Toma 3 sin música; título: Una historia nueva",
  ).candidate!;
  const next = propose(p, phrase, 3, staged).candidate!;
  expect(next.finish).toEqual(staged.finish);
  expect(next.acts.flat()).toEqual(expect.arrayContaining(staged.acts.flat()));
  expect(staged.acts.flat().at(2)?.muteMusic).toBe(true);
  expect(p.edl.acts.flat().at(2)?.muteMusic).toBeUndefined();
  expect(propose(p, phrase, 1, next).candidate?.acts[0][0].clipId).not.toBe(
    "talk",
  );
});

test("the local proposal keeps the illustrated exchange, locks and mix when the saved length has changed", () => {
  const p = project({ voice: [{ inFrame: 45, outFrame: 83 }] }, {}, [
    clip("photo", { photo: true }),
    clip("last"),
  ]);
  const covered = { ...shot("talk", true, 0, 60), cutawayPhotoId: "photo" };
  const reply = {
    ...shot("talk", true, 60, 109),
    muteMusic: true,
    originalReduction: 9 as const,
  };
  p.edl = compile(
    { acts: [[covered], [reply, shot("middle")], [shot("last")]] },
    p.catalog!,
    p.revision,
  );
  p.edl = { ...p.edl, keptMoment: keepShot(reply, p.catalog!) };
  const before = structuredClone(p);
  const next = nextLocalCut(p)!;
  const order = clean(next).flat();
  const start = order.findIndex((c) => c.clipId === "talk");
  expect(order.slice(start, start + 2)).toEqual([covered, reply]);
  expect(order).toEqual(expect.arrayContaining(clean(before.edl!).flat()));
  expect(next.keptMoment).toEqual(before.edl!.keptMoment);
  expect(next.acts.flat().every((c) => c.locked)).toBe(true);
  expect(next.durationFrames).toBe(229);
  expect(next.durationFrames).not.toBe(p.targetFrames);
  expect(p.edl).toEqual(before.edl);
  expect(p.finish).toEqual(before.finish);
});

test("the director ignores a new revision, act boundaries or technical splits of the same source sequence", () => {
  const p = project();
  p.edl = compile(
    {
      acts: [
        [shot("talk", true, 0, 20)],
        [shot("talk", true, 20, 70)],
        [shot("end")],
      ],
    },
    p.catalog!,
    p.revision,
  );
  const same = compile(
    {
      acts: [
        [shot("talk", true, 0, 40)],
        [shot("talk", true, 40, 70)],
        [shot("end")],
      ],
    },
    p.catalog!,
    p.revision + 1,
  );
  expect(rememberOtherCut(p, same)).toBe(false);
  expect(p.otherCuts).toBeUndefined();
});

test("an alternate reports why a single continuous passage cannot be reordered", () => {
  const p = project();
  p.edl = compile(
    {
      acts: [
        [shot("talk", true, 0, 40)],
        [shot("talk", true, 40, 80)],
        [shot("talk", true, 80, 120)],
      ],
    },
    p.catalog!,
    7,
  );
  const result = propose(p, "Give me a completely different interpretation.");
  expect(result.candidate).toBeUndefined();
  expect(result.hasUnconfirmedRequests).toBe(true);
  expect(result.answer).toMatch(/pasaje continuo/);
});

test("a numbered image replaces only the requested picture with no mic or gesture override", () => {
  const p = project({}, { hasAudio: true }, [
    clip("view", { photo: true }),
    clip("hands", { photo: true }),
  ]);
  p.edl = compile(
    { acts: [[shot("talk", true)], [shot("middle", true)], [shot("end")]] },
    p.catalog!,
    7,
  );
  const original = structuredClone(p);
  const add = propose(p, "Show photo 4 in the first scene");
  expect(add.candidate?.acts[0][0]).toEqual({
    ...shot("talk", true),
    cutawayPhotoId: "view",
  });
  const replacement = propose(
    p,
    "Pon la foto 5 en la toma 1",
    1,
    add.candidate,
  );
  expect(replacement.candidate?.acts[0][0]).toEqual({
    ...shot("talk", true),
    cutawayPhotoId: "hands",
  });
  expect(replacement.changes[0]).toMatch(/Foto 5/);
  expect(() => propose(p, "Muestra la foto 5 en la toma 2")).toThrow(/gesto/);
  expect(() => propose(p, "Muestra la foto 4 en la toma 3")).toThrow(
    /sonido original/,
  );
  for (const ix of [0, 1, 50])
    expect(() => propose(p, "Show photo " + ix + " in shot 1")).toThrow(
      /foto/i,
    );
  expect(p).toEqual(original);
});

test("more pictures within a still sequence vary the rhythm, keep live cues on the same frames and protect the ending", () => {
  const photos = Array.from({ length: 16 }, (_, i) =>
    clip("p" + i, { photo: true }),
  );
  const p = project({}, { moments: [], hasAudio: true }, [
    ...photos,
    clip("sunset", { hasAudio: true }),
    clip("laugh", {
      hasAudio: true,
      laughter: [{ inFrame: 24, outFrame: 40 }],
    }),
  ]);
  const sequence = photos
    .filter((_, i) => i % 2 === 0)
    .map((x) => shot(x.clipId, false, 0, 120));
  p.musicFrames = 2000;
  p.edl = compile(
    {
      acts: [
        [shot("talk", true)],
        sequence,
        [
          shot("middle", true),
          shot("laugh", true),
          shot("sunset", true),
          shot("end"),
        ],
      ],
    },
    p.catalog!,
    7,
  );
  const before = structuredClone(p);
  const brief =
    "Make it more intimate, include more photographs and keep the original voice in the first scene.";
  const reply = propose(p, brief);
  const updated = reply.candidate!;
  expect(updated.acts[1].length).toBe(10);
  expect(reply.changes.join(" ")).toMatch(/ritmo/);
  const frames = updated.acts[1].map((c) => c.outFrame - c.inFrame);
  expect(Math.min(...frames)).toBeGreaterThanOrEqual(72);
  expect(Math.max(...frames)).toBeLessThanOrEqual(120);
  expect(new Set(frames).size).toBeGreaterThan(3);
  expect(frames.reduce((a, b) => a + b, 0)).toBe(960);
  expect(
    updated.acts[1]
      .map((x) => x.clipId)
      .filter((x) => sequence.some((y) => y.clipId === x)),
  ).toEqual(sequence.map((x) => x.clipId));
  expect(new Set(updated.acts[1].map((x) => x.clipId)).size).toBe(10);
  expect(updated.acts[2].slice(-3)).toEqual([
    shot("laugh", true),
    shot("sunset", true),
    shot("end"),
  ]);
  expect(proposedEdit(p, updated).durationFrames).toBe(p.edl.durationFrames);
  expect(propose(p, "Dale más ritmo a las fotos").candidate).toBeUndefined();
  expect(propose(p, "Añade fotos al ritmo del álbum")).toEqual(
    propose(p, "Add photos to the sequence"),
  );
  expect(
    propose(p, "Añade fotos al ritmo del álbum").candidate?.acts[1],
  ).toEqual(updated.acts[1]);
  expect(p).toEqual(before);
});

test("no cubre una risa transcrita sin marcas de vídeo", () => {
  const p = project(
    { transcript: [{ inFrame: 20, outFrame: 39, text: "(laughs)" }] },
    {},
    [clip("family", { photo: true })],
  );
  p.edl = compile(
    { acts: [[shot("talk", true)], [shot("middle")], [shot("end")]] },
    p.catalog!,
    7,
  );
  expect(propose(p, "Más fotos").candidate).toBeUndefined();
  expect(() => propose(p, "Pon la foto 4 en la toma 1")).toThrow(/risa/);
});

test("una serie no cambia una foto ajustada ni un silencio, incluso si hay imágenes libres", () => {
  const photos = Array.from({ length: 16 }, (_, i) =>
    clip("still" + i, { photo: true }),
  );
  const p = project({}, {}, photos);
  const row = photos
    .filter((_, i) => i % 2 === 0)
    .map((x) => shot(x.clipId, false, 0, 120));
  p.musicFrames = 2000;
  p.edl = compile(
    {
      acts: [
        [shot("talk")],
        row.map((c, i) =>
          i === 3
            ? { ...c, outFrame: 115 }
            : i === 6
              ? { ...c, muteMusic: true }
              : c,
        ),
        [shot("end")],
      ],
    },
    p.catalog!,
    7,
  );
  expect(propose(p, "Add photos to the sequence")).toMatchObject({
    changes: [],
    hasUnconfirmedRequests: true,
  });
});

test("un cierre discreto afecta solo la música, es reversible y no cambia ninguna toma", () => {
  const p = project();
  const q = propose(p, "Un final más tranquilo");
  expect(q.candidate?.finish).toMatchObject({ quietEnding: true });
  expect(q).toEqual(propose(p, "Make the ending quieter"));
  expect(
    propose(p, "Un final más tranquilo", 1, q.candidate).candidate,
  ).toBeUndefined();
  const restored = propose(p, "Recupera la música del final", 1, q.candidate);
  expect(restored.candidate?.finish.quietEnding).toBe(false);
  expect(restored.candidate?.acts).toEqual(q.candidate?.acts);
});

test("un final de voces sin pista hace bajar el último pasaje musical antes de la pausa", () => {
  const p = project({}, { hasAudio: true });
  const end = { ...shot("talk", true), muteMusic: true };
  const middle = { ...shot("middle", true), muteMusic: true };
  p.edl = compile(
    {
      acts: [
        [shot("end", false, 0, 120)],
        [{ ...middle, outFrame: 30 }],
        [end],
      ],
    },
    p.catalog!,
    7,
  );
  const result = propose(p, "Un final más tranquilo");
  expect(result.candidate?.finish.quietEnding).toBe(true);
  expect(result.candidate?.acts.flat().at(-1)).toMatchObject(end);
  expect(result.changes.join(" ")).toMatch(/último tramo con música/i);
  p.edl = compile(
    { acts: [[{ ...shot("end"), muteMusic: true }], [middle], [end]] },
    p.catalog!,
    7,
  );
  const silent = propose(p, "Un final más tranquilo");
  expect(silent.candidate).toBeUndefined();
  expect(silent.answer).toMatch(/sin música/);
});

test("una decisión de dejar visible al hablante sobrevive a más fotos, incluso en el siguiente mensaje", () => {
  const p = project(
    { frames: 180, voice: null },
    { hasAudio: true, moments: [], frames: 180 },
    [clip("first", { photo: true }), clip("other", { photo: true })],
  );
  p.edl = compile(
    {
      acts: [
        [{ ...shot("talk", true, 10, 160), cutawayPhotoId: "first" }],
        [shot("middle", true, 10, 160)],
        [shot("end")],
      ],
    },
    p.catalog!,
    7,
  );
  const request = "Quita la foto de la toma 1";
  expect(propose(p, "Remove the photo from shot 1")).toEqual(
    propose(p, request),
  );
  const cleared = propose(p, request).candidate;
  expect(cleared).toBeDefined();
  for (const reply of [
    propose(p, request + "; incluye más fotos"),
    propose(p, "Más fotos", 1, cleared),
  ]) {
    expect(reply.candidate?.acts[0][0]).toEqual(shot("talk", true, 10, 160));
    expect(reply.candidate?.acts[1][0].cutawayPhotoId).toBeDefined();
  }
  const explicit = propose(p, "Pon la foto 5 en la toma 1", 1, cleared);
  expect(explicit.candidate?.acts[0][0].cutawayPhotoId).toBe("other");
});

test("un final sin partitura no promete una bajada de música que no se puede oír", () => {
  const p = project({}, { hasAudio: true });
  p.edl = compile(
    {
      acts: [
        [shot("talk", false, 0, 40)],
        [shot("end", false, 0, 40)],
        [{ ...shot("middle", true, 0, 120), muteMusic: true }],
      ],
    },
    p.catalog!,
    7,
  );
  const quiet = propose(p, "Un final más tranquilo");
  expect(quiet.candidate).toBeUndefined();
  expect(quiet.answer).toMatch(/sin música/);
});

test.each([
  [
    "(laughs)",
    "End with a laugh",
    "Find a laugh",
    "Keep the original laughter.",
  ],
  [
    "[se ríe]",
    "Termina con una risa",
    "Busca una risa",
    "Conserva la risa original.",
  ],
])(
  "uses the full recorded reaction %s for selection and scoped audio",
  (tag, end, find, keep) => {
    const reaction = { inFrame: 30, outFrame: 51, text: tag };
    const p = project({ transcript: [reaction] });
    const before = structuredClone(p);
    const kept = propose(p, keep).candidate!;
    expect(kept.acts.flat()).toEqual([
      shot("talk", true),
      shot("middle"),
      shot("end"),
    ]);
    expect(kept.finish).toEqual(p.finish);
    expect(propose(p, keep, 1, kept)).toMatchObject({
      answer: expect.stringMatching(/risa.*sonido original/i),
      changes: [],
    });
    expect(propose(p, end).candidate?.acts.flat()).toEqual([
      shot("middle"),
      shot("end"),
      shot("talk", true),
    ]);
    const unused = project({}, {}, [
      clip("reaction", { hasAudio: true, transcript: [reaction] }),
    ]);
    expect(propose(unused, find, 2).candidate?.acts[1][0]).toMatchObject({
      clipId: "reaction",
      keepOriginalAudio: true,
      inFrame: expect.any(Number),
      outFrame: expect.any(Number),
    });
    expect(propose(p, find, 2, kept)).toMatchObject({
      answer: expect.stringMatching(/risa.*toma 1/i),
      changes: [],
    });
    expect(p).toEqual(before);
  },
);

test("keeping laughter never enables a mic for missing, partial, withheld or delicate evidence", () => {
  for (const voice of [
    { transcript: [{ inFrame: 30, outFrame: 51, text: "We laugh about it." }] },
    { transcript: [{ inFrame: 55, outFrame: 73, text: "(laughs)" }] },
    {
      transcript: [{ inFrame: 30, outFrame: 51, text: "(laughs)" }],
      reservedVoice: [{ inFrame: 43, outFrame: 44 }],
    },
    {
      transcript: [
        { inFrame: 30, outFrame: 51, text: "(laughs) Please stop filming." },
      ],
    },
  ]) {
    const p = project(voice, {
      hasAudio: true,
      transcript: [{ inFrame: 29, outFrame: 53, text: "(laughs)" }],
    });
    const r = propose(p, "Keep the original laughter.", 1);
    expect(r).toMatchObject({
      changes: [],
      hasUnconfirmedRequests: true,
      answer: expect.stringMatching(/toma 1.*risa|risa.*toma 1/i),
    });
    expect(r.candidate).toBeUndefined();
  }
});

test("a laugh can close the film without changing its protected recording and mix", () => {
  const p = project({
    transcript: [{ inFrame: 30, outFrame: 51, text: "[risas]" }],
  });
  for (const mic of [true, false]) {
    p.edl = compile(
      {
        acts: [
          [{ ...shot("talk", mic), muteMusic: true }],
          [shot("middle")],
          [shot("end")],
        ],
      },
      p.catalog!,
      7,
    );
    const mark = keepShot(p.edl.acts[0][0], p.catalog!);
    p.edl = { ...p.edl, keptMoment: mark };
    const result = propose(p, "End with a laugh");
    if (mic) {
      expect(result.candidate?.acts[2][0]).toEqual({
        ...shot("talk", true),
        muteMusic: true,
      });
      expect(proposedEdit(p, result.candidate!).keptMoment).toEqual(mark);
    } else {
      expect(result).toMatchObject({
        changes: [],
        hasUnconfirmedRequests: true,
      });
      expect(() => propose(p, "Keep the original laughter")).toThrow(
        expect.objectContaining({ reason: momentConflict }),
      );
    }
  }
});

test("selected recording reduction preserves the full shot and restores its exact mix", () => {
  const p = project();
  const cut = p.edl!.acts[0][0];
  Object.assign(cut, { keepOriginalAudio: true });
  const es = propose(p, "Baja el sonido original de la toma 1 en 9 dB");
  expect(propose(p, "Lower the original sound of shot 1 by 9 dB")).toEqual(es);
  expect(es.candidate?.acts.flat()[0]).toEqual({
    ...shot("talk", true),
    originalReduction: 9,
  });
  expect(es.changes.join(" ")).toContain("9 dB");
  for (const request of [
    "Baja el sonido original de la toma 1 en −9 dB",
    "Bájale 9 dB al ruido del público en la toma 1",
    "Baja 9 dB el sonido original de la toma 1",
    "Lower the crowd in shot 1 by -9 dB",
  ])
    expect(propose(p, request)).toEqual(es);
  expect(localPlan("Baja el sonido original en 6 dB", 1, 3).actions[0].op).toBe(
    "gain",
  );
  expect(
    localPlan("Sube el sonido original de la toma 1 en 6 dB", 1, 3).actions,
  ).toEqual([]);
  expect(
    localPlan("Baja el sonido original de la toma 1 en 6,9 dB", 1, 3).actions,
  ).toEqual([]);
  expect(propose(p, "Lower original sound of this shot by 9 dB")).toEqual(es);
  const edited = proposedEdit(p, es.candidate!);
  expect(edited.durationFrames).toBe(180);
  expect(pictureKey(edited, p.finish)).toBe(pictureKey(p.edl!, p.finish));
  expect(
    changedRanges(
      indexTimeline(p.edl!.acts.flat()),
      indexTimeline(edited.acts.flat()),
    ),
  ).toEqual([0]);
  expect(edited.acts.slice(1)).toEqual(p.edl!.acts.slice(1));
  expect(es.candidate!.finish).toEqual(p.finish);
  expect(() => propose(p, "Lower original sound of shot 1 by 3 dB")).toThrow();
  expect(() => propose(p, "Lower original sound of shot 2 by 6 dB")).toThrow();
  const restored = propose(p, "Restore original level", 1, es.candidate);
  expect(restored.candidate?.acts.flat()[0]).toEqual(shot("talk", true));
  p.edl = { ...p.edl!, keptMoment: keepShot(cut, p.catalog!) };
  expect(() => propose(p, "Lower original sound of shot 1 by 6 dB")).toThrow(
    expect.objectContaining({ reason: momentConflict }),
  );
});

test("a new ordering requires choosing a shot again before gain or voice illustration", () => {
  const p = project({}, { hasAudio: true, moments: [] }, [
    clip("photo", { photo: true }),
  ]);
  for (const instruction of [
    "baja el sonido original de la toma 2 en 9 dB",
    "conserva la voz original en la toma 2 mientras muestras las fotos",
  ]) {
    expect(() =>
      propose(
        p,
        "Dame una interpretación completamente diferente y " + instruction,
        3,
      ),
    ).toThrow(/Después elige la toma/);
  }
  expect(p.edl!.acts[1][0].originalReduction).toBeUndefined();
  expect(p.edl!.acts[1][0].cutawayPhotoId).toBeUndefined();
});

test("general photographs skip a protected preferred shot and try other eligible shots", () => {
  const p = project(
    { frames: 180, voice: null },
    { hasAudio: true, moments: [], frames: 180 },
    [clip("photo", { photo: true })],
  );
  p.edl = compile(
    {
      acts: [
        [shot("talk", true, 10, 160)],
        [shot("middle", true, 10, 160)],
        [shot("end")],
      ],
    },
    p.catalog!,
    p.revision,
  );
  const protectedShot = keepShot(p.edl.acts[0][0], p.catalog!);
  p.edl = { ...p.edl, keptMoment: protectedShot };
  const result = propose(
    p,
    "Make it more intimate and include more photographs.",
  );
  expect(result.candidate!.acts[0][0].cutawayPhotoId).toBeUndefined();
  expect(result.candidate!.acts[1][0].cutawayPhotoId).toBe("photo");
  expect(proposedEdit(p, result.candidate!).keptMoment).toEqual(protectedShot);
});

test("speech overlays skip pauses and reject timing changes that move the photo off the voice", () => {
  const photo = clip("photo", { photo: true });
  const phrase = "Keep the original voice while showing the photographs.";
  const make = (voice: NonNullable<Clip["voice"]>, outFrame: number) => {
    const p = project({ frames: 330, voice }, {}, [photo]);
    p.edl = compile(
      {
        acts: [
          [shot("talk", true, 0, outFrame)],
          [shot("middle")],
          [shot("end")],
        ],
      },
      p.catalog!,
      p.revision,
    );
    return p;
  };
  const pause = make(
    [
      { inFrame: 3, outFrame: 20 },
      { inFrame: 68, outFrame: 88 },
    ],
    90,
  );
  expect(propose(pause, phrase)).toMatchObject({
    changes: [],
    hasUnconfirmedRequests: true,
  });
  expect(propose(pause, phrase).candidate).toBeUndefined();
  const two = make(
    [
      { inFrame: 50, outFrame: 65 },
      { inFrame: 183, outFrame: 190 },
    ],
    240,
  );
  const original = propose(two, phrase).candidate!;
  expect(() => propose(two, "Let this scene breathe.", 1, original)).toThrow(
    /foto fuera de la voz/,
  );
  const left = make([{ inFrame: 42, outFrame: 72 }], 240);
  const beforeHold = propose(left, phrase).candidate!;
  expect(beforeHold.acts[0][0].cutawayPhotoId).toBe("photo");
  expect(() => propose(left, "Let this scene breathe.", 1, beforeHold)).toThrow(
    /foto fuera de la voz/,
  );
  const right = make([{ inFrame: 177, outFrame: 179 }], 240);
  const beforeTrim = propose(right, phrase).candidate!;
  expect(beforeTrim.acts[0][0].cutawayPhotoId).toBe("photo");
  expect(() =>
    propose(right, "Shorten shot 1 by 8 frames.", 1, beforeTrim),
  ).toThrow(/foto fuera de la voz/);
});

test("an alternate can move two intact passages when rotation would reverse an audible source", () => {
  const p = project({ frames: 330 }, { hasAudio: true });
  const first = shot("talk", true, 0, 90);
  const last = shot("talk", true, 160, 250);
  p.edl = compile(
    { acts: [[first], [shot("middle", true), shot("end")], [last]] },
    p.catalog!,
    p.revision,
  );
  const result = propose(p, "Give me a completely different interpretation.");
  expect(result.candidate!.acts.flat()).toEqual([
    shot("middle", true),
    first,
    last,
    shot("end"),
  ]);
});

function familyAlbum() {
  const signature = "0a".repeat(108);
  const photoRgb = Buffer.alloc(1728, 48).toString("base64");
  const images = [
    clip("one", { photo: true, photoRgb, signature }),
    clip("again", {
      photo: true,
      photoRgb,
      signature: "0b" + signature.slice(2),
    }),
    clip("essential", { photo: true, photoRgb, signature }),
    clip("unique", { photo: true }),
  ];
  const p = project({}, {}, images);
  const photo = (id: string) => shot(id, false, 0, 120);
  p.edl = compile(
    {
      acts: [
        [shot("talk", true)],
        [shot("middle"), ...images.map((c) => photo(c.clipId)), shot("end")],
        [shot("talk", false, 71, 100)],
      ],
    },
    p.catalog!,
    7,
  );
  p.edl = { ...p.edl, keptMoment: keepShot(photo("essential"), p.catalog!) };
  p.musicFrames = 1200;
  return p;
}

test("remove repetitive shots names the original shot and its surviving visual match", () => {
  const p = familyAlbum();
  const next = propose(p, "Remove the repetitive shots.");
  expect(next.candidate?.acts.flat().map((c) => c.clipId)).toEqual([
    "talk",
    "middle",
    "one",
    "essential",
    "unique",
    "end",
    "talk",
  ]);
  expect(next.changes.join(" ")).toMatch(/Toma 4.*120.*toma 3/i);
  expect(proposedEdit(p, next.candidate!).durationFrames).toBe(
    p.edl!.durationFrames - 120,
  );
  expect(propose(p, "Quita las tomas repetitivas.").candidate).toEqual(
    next.candidate,
  );
});
test("a shorter version keeps every picture, the protected hold and both recordings", () => {
  const p = familyAlbum();
  const before = clean(p.edl!).flat();
  const next = propose(
    p,
    "Make a shorter version without losing the important moments.",
  );
  const after = next.candidate?.acts.flat();
  expect(after?.map((c) => c.clipId)).toEqual(before.map((c) => c.clipId));
  expect(after?.map((c) => c.outFrame)).toEqual([
    70, 70, 105, 105, 120, 105, 70, 100,
  ]);
  expect(
    propose(p, "Haz una versión más corta sin perder los momentos importantes.")
      .candidate,
  ).toEqual(next.candidate);
});

test("source intervals with matching originals can repeat, an asset signature cannot identify a video passage", () => {
  const p = familyAlbum();
  const acts = clean(p.edl!);
  const originals = p.catalog!.clips.map((c) =>
    ["one", "again"].includes(c.clipId)
      ? {
          ...c,
          photo: false,
          signature: "02".repeat(108),
          sourceHash: hash(c.clipId),
        }
      : c,
  );
  function update(clips: typeof originals) {
    p.catalog = { ...p.catalog!, clips: [clips[0], ...clips.slice(1)] };
    p.edl = compile({ acts }, p.catalog, 7);
  }
  update(originals);
  expect(propose(p, "Remove the repetitive shots.").candidate).toBeUndefined();
  update(
    originals.map((c) =>
      c.clipId === "again" ? { ...c, sourceHash: hash("one") } : c,
    ),
  );
  const next = propose(p, "Remove the repetitive shots.");
  expect(next.changes).toHaveLength(1);
  expect(next.changes[0]).toMatch(/Toma 4.*120.*mismo original/);
  acts[1][2] = { ...acts[1][2], inFrame: 4 };
  acts[1][1] = { ...acts[1][1], outFrame: 118 };
  p.edl = compile({ acts }, p.catalog!, 7);
  expect(propose(p, "Remove the repetitive shots.").candidate).toBeUndefined();
});

test("timing edits skip deliberate pauses, draft holds and transcript-only passages, including withheld text", () => {
  const p = familyAlbum();
  const acts = clean(p.edl!);
  const protectedShot = p.edl!.keptMoment;
  const clips = p.catalog!.clips.map((c) =>
    c.clipId === "again"
      ? {
          ...c,
          transcript: [{ inFrame: 117, outFrame: 119, text: "private words" }],
        }
      : c.clipId === "unique"
        ? { ...c, reservedVoice: [{ inFrame: 72, outFrame: 73 }] }
        : c,
  );
  p.catalog = { ...p.catalog!, clips: [clips[0], ...clips.slice(1)] };
  acts[1][1] = { ...acts[1][1], muteMusic: true };
  p.edl = { ...compile({ acts }, p.catalog, 7), keptMoment: protectedShot };
  for (const m of [
    "Remove the repetitive shots.",
    "Make a shorter version without losing the important moments.",
  ]) {
    const attempt = propose(p, "Color cálido; " + m);
    expect(attempt.candidate).toBeUndefined();
    expect(attempt.changes).toEqual([]);
    expect(JSON.stringify(attempt)).not.toContain("private words");
    expect(() =>
      propose(p, m.replace(/\.$/, "") + "; Acorta la toma 3 en 3 fotogramas"),
    ).toThrow(/primero/);
  }
  const album = familyAlbum();
  const prior = clean(album.edl!);
  prior[1][1] = { ...prior[1][1], inFrame: 5 };
  const result = propose(album, "Make a shorter version", 1, {
    acts: prior,
    finish: album.finish!,
  });
  expect(result.candidate?.acts[1][1]).toEqual(prior[1][1]);
});

test("a removed pair keeps its original numbering and surviving witness across the join", () => {
  const p = familyAlbum();
  const acts = clean(p.edl!);
  p.edl = compile({ acts }, p.catalog!, 7);
  const next = propose(p, "Elimina los planos repetidos.");
  expect(next.changes).toHaveLength(2);
  expect(next.changes[1]).toMatch(/Toma 5.*toma 3/);
  const before = indexTimeline(acts.flat()),
    after = indexTimeline(next.candidate!.acts.flat());
  expect(removedIntervals(before, after)).toEqual([
    { shot: 4, start: 240, end: 360, join: 240 },
    { shot: 5, start: 360, end: 480, join: 240 },
  ]);
  expect(
    propose(p, "Remove the repetitive shots.", 1, next.candidate).candidate,
  ).toBeUndefined();
  const tighter = propose(p, "Make a shorter version");
  const trims = removedIntervals(
    before,
    indexTimeline(tighter.candidate!.acts.flat()),
  );
  expect(trims[1]).toEqual({ shot: 4, start: 345, end: 360, join: 330 });
});

test.each([
  "open mic with overlay",
  "marked laughter",
  "muted voice",
  "music pause",
  "joining two pauses",
  "joining two microphones",
] as const)(
  "a matching video stays when removing it would disturb %s",
  (reason) => {
    const p = familyAlbum();
    const acts = clean(p.edl!);
    const clips = p.catalog!.clips.map((c) =>
      ["one", "again", "essential"].includes(c.clipId)
        ? {
            ...c,
            photo: false,
            hasAudio: true,
            sourceHash: hash(c.clipId === "again" ? "one" : c.clipId),
            ...(c.clipId === "again" && reason === "muted voice"
              ? { voice: [{ inFrame: 5, outFrame: 10 }] }
              : {}),
            ...(c.clipId === "again" && reason === "marked laughter"
              ? { laughter: [{ inFrame: 5, outFrame: 10 }] }
              : {}),
          }
        : c,
    );
    if (reason === "open mic with overlay")
      acts[1][2] = {
        ...acts[1][2],
        keepOriginalAudio: true,
        cutawayPhotoId: "unique",
      };
    if (reason === "music pause")
      acts[1][2] = { ...acts[1][2], muteMusic: true };
    for (const i of [1, 3]) {
      if (reason === "joining two pauses")
        acts[1][i] = { ...acts[1][i], muteMusic: true };
      if (reason === "joining two microphones")
        acts[1][i] = { ...acts[1][i], keepOriginalAudio: true };
    }
    p.catalog = { ...p.catalog!, clips: [clips[0], ...clips.slice(1)] };
    p.edl = compile({ acts }, p.catalog, 7);
    expect(
      propose(p, "Remove the repetitive shots.").candidate,
    ).toBeUndefined();
  },
);

test("extended stills keep their deliberate hold while shorter eligible photos can change", () => {
  const p = familyAlbum();
  const acts = clean(p.edl!);
  const clips = p.catalog!.clips.map((c) =>
    c.clipId === "again" ? { ...c, proxyId: "again-6.mp4" } : c,
  );
  p.catalog = { ...p.catalog!, clips: [clips[0], ...clips.slice(1)] };
  acts[1][2] = { ...acts[1][2], outFrame: 150 };
  p.edl = compile({ acts }, p.catalog, 7);
  for (const message of [
    "Remove the repetitive shots.",
    "Make a shorter version",
  ]) {
    const next = propose(p, message);
    expect(next.candidate?.acts.flat()).toContainEqual(acts[1][2]);
  }
});

test("a shorter, less repetitive version lists each original position once and declines an unverified repetition", () => {
  const p = familyAlbum();
  const next = propose(p, "Make a shorter, less repetitive version.");
  expect(next.changes.map((line) => line.match(/^Toma (\d+)/)?.[1])).toEqual([
    "3",
    "4",
    "6",
  ]);
  expect(
    next.candidate?.acts.flat().map((c) => [c.clipId, c.outFrame]),
  ).toEqual([
    ["talk", 70],
    ["middle", 70],
    ["one", 105],
    ["essential", 120],
    ["unique", 105],
    ["end", 70],
    ["talk", 100],
  ]);
  expect(
    propose(p, "Quita las tomas repetidas y haz una versión más corta")
      .candidate,
  ).toEqual(next.candidate);
  expect(
    propose(p, "Haz una versión más breve y menos repetitiva").candidate,
  ).toEqual(next.candidate);
  const again = propose(
    p,
    "Make a shorter, less repetitive version.",
    1,
    next.candidate,
  );
  expect(again.candidate).toBeUndefined();
});

test("legacy brightness, equal-brightness colors and locally different details cannot authorize a removal", () => {
  for (const variant of ["legacy", "color", "detail"]) {
    const p = familyAlbum();
    const clips = p.catalog!.clips.map((c) => {
      const pixels = Buffer.alloc(1728);
      for (let i = 0; i < pixels.length; i += 3)
        pixels[i + (variant === "color" && c.clipId === "again" ? 1 : 0)] = 255;
      if (variant === "detail" && c.clipId === "again") pixels[0] = 0;
      return {
        ...c,
        photoRgb: variant === "legacy" ? undefined : pixels.toString("base64"),
      };
    });
    p.catalog = { ...p.catalog!, clips: [clips[0], ...clips.slice(1)] };
    p.edl = {
      ...compile({ acts: clean(p.edl!) }, p.catalog, 7),
      keptMoment: p.edl!.keptMoment,
    };
    for (const message of [
      "Remove the repetitive shots.",
      "Quita las tomas repetidas.",
    ])
      expect(propose(p, message).candidate).toBeUndefined();
  }
});
test("removed frames map through an independent extension and mix adjustment but decline a reorder", () => {
  const before = [shot("a"), shot("b"), shot("c")];
  const after = [
    { ...before[0], outFrame: 75, muteMusic: true },
    { ...before[1], outFrame: 55 },
    before[2],
  ];
  expect(removedIntervals(indexTimeline(before), indexTimeline(after))).toEqual(
    [{ shot: 2, start: 105, end: 120, join: 110 }],
  );
  expect(
    removedIntervals(
      indexTimeline(before),
      indexTimeline([after[1], after[0], after[2]]),
    ),
  ).toEqual([]);
});

test("grandparents version fits existing cards and lets short photographs settle", () => {
  const p = project({}, { photo: true });
  const original = JSON.stringify(p);
  const result = propose(p, "Make a version for the grandparents.");
  const next = result.candidate!;
  expect(next.acts[1][0].outFrame).toBe(115);
  expect(next.finish).toMatchObject({
    title: "Verano",
    credit: "Elena",
    largeCards: true,
  });
  expect(next.finish.duckDb).toBeUndefined();
  expect(result.changes.join(" ")).toContain("Toma 2");
  expect(
    propose(p, "Haz una versión para los abuelos", 1, next).candidate,
  ).toBeUndefined();
  expect(pictureKey(p.edl!, p.finish)).not.toBe(
    pictureKey(p.edl!, next.finish),
  );
  expect(JSON.stringify(p)).toBe(original);
});

test("grandparents version respects protected pictures, active trims and a full-length soundtrack", () => {
  const p = project({}, { photo: true });
  const saved = p.edl!;
  p.edl = { ...saved, keptMoment: keepShot(saved.acts[1][0], p.catalog!) };
  expect(
    propose(p, "Haz una versión para los abuelos").candidate!.acts,
  ).toEqual(clean(p.edl!));
  p.edl = saved;
  // The prior draft deliberately ends the photograph earlier.
  const acts = clean(p.edl!);
  acts[1][0] = { ...acts[1][0], outFrame: 64 };
  const trimmed = { acts, finish: p.finish! };
  expect(
    propose(p, "Haz una versión para los abuelos", 1, trimmed).candidate!.acts,
  ).toEqual(trimmed.acts);
  p.musicFrames = p.edl!.durationFrames;
  expect(
    propose(p, "Haz una versión para los abuelos").candidate!.acts,
  ).toEqual(clean(p.edl!));
});

test("grandparents music choice keeps recording levels, score pauses and deliberate mix decisions", () => {
  const p = project();
  const acts = clean(p.edl!);
  acts[0][0] = { ...acts[0][0], keepOriginalAudio: true, originalReduction: 6 };
  acts[2][0] = { ...acts[2][0], muteMusic: true };
  p.edl = compile({ acts }, p.catalog!, 7);
  p.finish = {
    ...p.finish!,
    sourceReduction: 12,
    title: "",
    credit: "",
    quietEnding: true,
  };
  const before = JSON.stringify(p);
  const candidate = propose(p, "Haz una versión para los abuelos").candidate!;
  expect(candidate.finish).toEqual({ ...p.finish, duckDb: 20 });
  expect(candidate.acts).toEqual(acts);
  expect(JSON.stringify(p)).toBe(before);
  expect(
    propose(p, "Haz una versión para los abuelos", 1, {
      acts,
      finish: { ...p.finish, duckDb: 7 },
    }).candidate,
  ).toBeUndefined();
  p.edl = { ...p.edl, keptMoment: keepShot(acts[0][0], p.catalog!) };
  expect(
    propose(p, "Haz una versión para los abuelos").candidate,
  ).toBeUndefined();
});

test("el ajuste para los abuelos respeta una cifra explícita incluso si coincide con la guardada", () => {
  const p = project();
  const acts = clean(p.edl!);
  acts[0][0] = { ...acts[0][0], keepOriginalAudio: true };
  p.edl = compile({ acts }, p.catalog!, 7);
  p.finish = { ...p.finish!, duckDb: 18 };
  for (const request of [
    "Baja la música 18 dB; Haz una versión para los abuelos",
    "Make a version for the grandparents; lower music by 18 dB",
  ]) {
    const r = propose(p, request);
    expect(r.candidate?.finish.duckDb).toBe(18);
    expect(r.changes.join(" ")).not.toContain("20 dB");
    expect(r.candidate?.finish.largeCards).toBe(true);
  }
});

test("explica el límite de lectura si el crédito ya ocupa todo el ancho", () => {
  const p = project();
  p.format = "portrait";
  p.finish = {
    ...p.finish!,
    title: "",
    credit: "ALEJANDRO MONTENEGRO Y MAGDALENA FERNÁNDEZ",
  };
  const r = propose(p, "Haz una versión para los abuelos");
  expect(r.candidate).toBeUndefined();
  expect(r.answer).toMatch(/no cabe|tamaño|abrevia/i);
  expect(r.changes).toEqual([]);
});

test("avisa si la imagen final deja poco tiempo para leer el crédito", () => {
  const p = project();
  const acts = clean(p.edl!);
  const tail = acts[2][0];
  acts[2][0] = { ...tail, outFrame: tail.inFrame + 15 };
  p.edl = compile({ acts }, p.catalog!, 7);
  p.finish = { ...p.finish!, title: "", credit: "Gracias por todo" };
  const r = propose(p, "Make a version for the grandparents");
  expect(r.candidate?.acts).toEqual(acts);
  expect(r.answer).toMatch(/imagen final|última imagen/);
});

test("quiet return is an explicit reversible finish and keeps a protected laugh intact", () => {
  const p = project();
  const acts = clean(p.edl!);
  acts[0][0] = { ...acts[0][0], keepOriginalAudio: true, muteMusic: true };
  const edl = compile({ acts }, p.catalog!, 7);
  p.edl = { ...edl, keptMoment: keepShot(acts[0][0], p.catalog!) };
  p.finish = { ...p.finish!, quietEnding: true };
  const before = JSON.stringify(p);
  const request = "Suaviza la vuelta de la música";
  const on = propose(p, request).candidate;
  expect(on?.finish).toEqual({ ...p.finish, quietReturn: true });
  expect(on?.acts).toEqual(acts);
  for (const message of [
    "Ease the music back in",
    "Suavizar la vuelta de la música",
    "Que el piano vuelva poco a poco",
    "Let the piano come back gently",
  ])
    expect(propose(p, message).candidate).toEqual(on);
  expect(
    propose(p, "Ease the music back in only on shot 2").candidate,
  ).toBeUndefined();
  expect(propose(p, request, 1, on).candidate).toBeUndefined();
  const off = propose(p, "Recupera la entrada habitual de la música", 1, on);
  expect(off.candidate?.finish).toMatchObject({
    quietReturn: false,
    quietEnding: true,
  });
  expect(propose(p, "Restore the usual music return", 1, on)).toEqual(off);
  expect(JSON.stringify(p)).toBe(before);
  for (const lastMuted of [true, false]) {
    const dry = clean(p.edl!);
    dry[0][0] = { ...dry[0][0], muteMusic: false };
    dry[2][0] = { ...dry[2][0], muteMusic: lastMuted };
    const noReturn = propose(
      { ...p, edl: compile({ acts: dry }, p.catalog!, 7) },
      request,
    );
    expect(noReturn.candidate).toBeUndefined();
    expect(noReturn.answer).toMatch(/pausa/i);
  }
});

test("quiet return resolves against completed cuts and explains requests about a specific laugh", () => {
  const p = project();
  const start = "Toma 1 sin música",
    finish = "Suaviza la vuelta de la música";
  const first = propose(p, finish + "; " + start);
  const last = propose(p, start + "; " + finish);
  expect(first.candidate?.finish.quietReturn).toBe(true);
  expect(first.candidate).toEqual(last.candidate);
  const missing = propose(p, finish + "; color cálido");
  expect(missing.hasUnconfirmedRequests).toBe(true);
  expect(missing.answer).toMatch(/pausa/);
  const undone = propose(p, start + "; " + finish + "; toma 1 con música");
  expect(undone.candidate?.finish.quietReturn).toBeFalsy();
  for (const message of [
    "Que el piano vuelva poco a poco después de la risa",
    "Let the piano come back gently after the laugh",
  ]) {
    const result = propose(p, message, 1, last.candidate);
    expect(result.candidate).toBeUndefined();
    expect(result.answer).toMatch(/todas las pausas/);
  }
});

import { alignTranscript } from "../src/server/media/transcribe";
test("un agente no puede abrir el intervalo de una petición privada entre dos detecciones", () => {
  const voice = [
    { inFrame: 15, outFrame: 45 },
    { inFrame: 110, outFrame: 140 },
  ];
  const p = project({ frames: 190, voice });
  const source = p.catalog!.clips[0];
  const text = "Por favor no me grabes, Mateo.";
  const result = alignTranscript(
    {
      transcription: [
        {
          offsets: { from: 500, to: 4600 },
          text,
          tokens: text.split(" ").map((text) => ({ text, p: 0.98 })),
        },
      ],
    },
    source,
    true,
  );
  Object.assign(source, {
    transcript: result.lines,
    reservedVoice: result.reservedVoice,
  });
  p.edl = compile(
    {
      acts: [
        [shot("talk", false, 51, 109)],
        [shot("middle", false, 5, 67)],
        [shot("end")],
      ],
    },
    p.catalog!,
    7,
  );
  expect(result.lines).toEqual([]);
  expect(() => propose(p, "Toma 1 con audio")).toThrow(
    /delicada|reservada|incompleta/,
  );
  const draft = clean(p.edl);
  draft[0][0] = { ...draft[0][0], keepOriginalAudio: true };
  expect(() => proposedEdit(p, { acts: draft })).toThrow(
    /delicada|privada|reservada|conversación/,
  );
});

test("music bridge is a reversible film-wide finish for scored photos before scanned ambience", () => {
  const p = project(
    { voice: [], transcript: null },
    { photo: true, hasAudio: false },
  );
  const cuts = clean(p.edl!);
  cuts[0][0] = { ...cuts[0][0], keepOriginalAudio: true };
  cuts[2][0] = { ...cuts[0][0], inFrame: 72, outFrame: 115 };
  p.edl = compile({ acts: cuts }, p.catalog!, 7);
  const result = propose(p, "Suaviza la música entre las tomas");
  expect(result.candidate?.finish.musicBridge).toBe(true);
  expect(result.candidate?.acts).toEqual(cuts);
  cuts[2][0] = { ...cuts[2][0], keepOriginalAudio: false };
  p.edl = compile({ acts: cuts }, p.catalog!, 7);
  expect(
    propose(p, "Suaviza la música entre las tomas").candidate,
  ).toBeUndefined();
  p.finish = { ...result.candidate!.finish };
  expect(
    propose(p, "Recupera la música habitual entre las tomas").candidate?.finish
      .musicBridge,
  ).toBe(false);
  expect(
    propose(p, "Restore the usual music between shots", 1, result.candidate)
      .candidate?.finish.musicBridge,
  ).toBe(false);
});

test("mover la grabación completa acepta una hora explícita, sin tocar las tomas aisladas", () => {
  const p = project();
  const catalog: Catalog = {
    ...p.catalog!,
    clips: [clip("cinta", { frames: 36000 })],
  };
  p.catalog = catalog;
  p.edl = compile(
    {
      acts: [0, 60, 120].map((start) => [
        shot("cinta", false, start, start + 60),
      ]),
    },
    catalog,
    7,
  );
  const before = structuredClone(p);
  for (const [text, frame] of [
    ["Empieza la grabación en 1:09,40.", 2082],
    ["Start the recording at 69.4 seconds", 2082],
    ["Empieza la grabación en 19:54", 35820],
  ] as const) {
    const out = propose(p, text, 2);
    expect(out.candidate?.acts.flat().map((c) => c.inFrame)).toEqual([
      frame,
      frame + 60,
      frame + 120,
    ]);
    expect(out.candidate?.finish).toEqual(p.finish);
    expect(
      propose(p, "Empieza la grabación en 0:00", 1, out.candidate).candidate
        ?.acts,
    ).toEqual(clean(p.edl));
  }
  for (const text of [
    "No empieces la grabación en 1:09",
    "Toma 2, empieza la grabación en 1:09",
    "Empieza la grabación en 1:09 y borra el resto",
    "¿Empieza la grabación en 1:09?",
    "Empieza la grabación en 10",
    "Empieza la grabación en -1:00",
    "Start the recording at 0:60",
    "Start the recording at 2 minutes",
    "Título: Empieza la grabación en 1:09",
  ]) {
    expect(
      localPlan(text, 1, 3).actions.some((a) => a.op === "passage"),
      text,
    ).toBe(false);
  }
  expect(() => propose(p, "Empieza la grabación en 19:54,04")).toThrow(
    /margen|inicio/i,
  );
  expect(p).toEqual(before);
  const pinned = {
    ...p,
    edl: { ...p.edl, keptMoment: keepShot(clean(p.edl)[1][0], catalog) },
  };
  expect(() => propose(pinned, "Empieza la grabación en 1:09")).toThrow(
    /protegi/,
  );
  p.catalog = { ...catalog, clips: [{ ...catalog.clips[0], hasAudio: true }] };
  expect(() => propose(p, "Empieza la grabación en 1:09")).toThrow(/sonido/);
});

test("pido un cierre sobre fotos, comparo una edición anterior y vuelvo a mezclar sin tocar el micrófono", async () => {
  const { reviewVersion, finishChanges, reviewStops } =
    await import("../src/proposal-review");
  const p = project({}, { hasAudio: true, voice: [] }, [
    clip("photo", { photo: true }),
  ]);
  p.edl = compile(
    { acts: [[shot("talk")], [shot("middle", true)], [shot("photo")]] },
    p.catalog!,
    7,
  );
  p.finish = { ...p.finish!, quietEnding: true, duckDb: 18 };
  const saved = reviewVersion(clean(p.edl), p.catalog!, p.finish);
  const q = propose(p, "Un final más tranquilo");
  expect(q.candidate).toBeDefined();
  const candidate = q.candidate!;
  expect(candidate.finish).toMatchObject({
    quietEnding: true,
    photoEnding: true,
  });
  expect(candidate.acts).toEqual(clean(p.edl));
  expect(propose(p, "Mantener la música baja al pasar a las fotos")).toEqual(q);
  expect(propose(p, "Keep the piano low over the last photo")).toEqual(q);
  expect(
    propose(project(), "Keep the music quiet on the final photo"),
  ).toMatchObject({ changes: [], hasUnconfirmedRequests: true });
  expect(
    propose(p, "No dejes el piano bajo en la última foto").candidate,
  ).toBeUndefined();
  const proposed = reviewVersion(candidate.acts, p.catalog!, candidate.finish);
  expect(reviewStops(saved, proposed)).toContainEqual({
    kind: "ending",
    side: "proposal",
    label: "Música del cierre",
    frame: 75,
  });
  expect(finishChanges(saved, proposed)).toEqual([
    {
      label: "Cierre tranquilo",
      saved: "Sí",
      proposal: "Sí, también al pasar a las fotos",
    },
  ]);
  expect(propose(p, "Make the ending quieter")).toEqual(q);
  expect(
    propose(p, "Un final más tranquilo", 1, candidate).candidate,
  ).toBeUndefined();
  const again = propose(
    p,
    "Recupera la música del final",
    1,
    candidate,
  ).candidate!;
  expect(again.finish.quietEnding).toBe(false);
  expect(again.finish.photoEnding).toBeUndefined();
  expect(again.acts).toEqual(candidate.acts);
  p.edl = compile(
    {
      acts: [
        [shot("talk")],
        [shot("middle", true)],
        [shot("photo", false, 0, 30)],
      ],
    },
    p.catalog!,
    7,
  );
  for (const instruction of [
    "Un final más tranquilo; Baja la música en 20 dB",
    "Baja la música en 20 dB; Un final más tranquilo",
  ]) {
    expect(propose(p, instruction).candidate?.finish).toMatchObject({
      duckDb: 20,
      quietEnding: true,
      photoEnding: true,
    });
  }
});

test("Director compares the same approved field recording in both languages", () => {
  const p = project();
  const mic = clip("field", { hasAudio: true, frames: 180, voice: [] });
  p.catalog = { ...p.catalog!, clips: [mic] };
  p.mode = "manual";
  p.chosenStory = "ambience";
  p.evidence = {
    field: {
      provider: "local",
      sampling: "local",
      sampleFrames: [],
      audioOffsetSamples: 0,
    },
  };
  p.fieldRecording = hash("checked pair");
  p.protectVoices = true;
  p.edl = compile(
    {
      acts: [0, 60, 120].map((start) => [
        { ...shot("field", true, start, start + 60), muteMusic: true },
      ]),
    },
    p.catalog,
    p.revision,
    false,
  );
  const before = structuredClone(p);
  for (const message of [
    "Reduce el viento.",
    "Reduce the wind noise.",
    "Baja el viento",
    "Menos viento",
  ]) {
    const filtered = propose(p, message, 2);
    expect(filtered.candidate?.finish).toEqual({
      ...p.finish,
      reduceWind: true,
    });
    expect(filtered.candidate?.acts).toEqual(clean(p.edl));
    expect(
      propose(p, message, 3, filtered.candidate).candidate,
    ).toBeUndefined();
    for (const reset of [
      "Deja el sonido original sin filtro",
      "Quita el filtro de viento",
      "Leave the original sound unfiltered",
    ]) {
      const original = propose(p, reset, 1, filtered.candidate);
      expect(original.candidate).toBeUndefined();
      expect(original.answer).toContain("versión guardada");
      const titled = propose(p, "Título: Mar", 1, filtered.candidate);
      const stillTitled = propose(p, reset, 1, titled.candidate);
      expect(stillTitled.candidate?.finish).toEqual({
        ...p.finish,
        title: "Mar",
      });
      expect(stillTitled.candidate?.acts).toEqual(clean(p.edl));
    }
  }
  for (const reject of [
    { chosenStory: "sequence" as const },
    { fieldRecording: undefined },
    { musicId: "heirloom-archival-silence" },
    { mode: "fixture" as const },
    { run: { ...p.run, status: "cancelled" as const } },
    {
      catalog: {
        ...p.catalog,
        clips: [{ ...mic, voice: [{ inFrame: 5, outFrame: 10 }] }],
      },
    },
  ] satisfies Partial<Project>[])
    expect(() => propose({ ...p, ...reject }, "Reduce el viento")).toThrow();
  expect(() =>
    propose(p, "Reduce el viento", 1, {
      acts: clean(p.edl!).toReversed(),
      finish: p.finish!,
    }),
  ).toThrow();
  expect(p).toEqual(before);
});

test("wind requests need a standalone, unambiguous whole-recording command", () => {
  for (const message of [
    "Reduce el viento y quita la música",
    "Título: Playa; reduce el viento",
    "Reduce el viento en la toma 2",
    "Menos viento solo en la toma 2",
    "Quita el filtro de viento y baja la música",
    "¿Reduce el viento?",
    "No reduzcas el viento",
    "Keep the original sound unfiltered after the voice",
    "Reduce el viento; haz algo más",
  ])
    expect(localPlan(message, 1, 3).actions).toEqual([]);
  expect(localPlan('Título: "Reduce el viento"', 1, 3).actions[0].op).toBe(
    "title",
  );
});
