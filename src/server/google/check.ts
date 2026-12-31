import { Schema as S } from "effect";
import { geminiModels, geminiSetting, SetupError } from "./credentials";
import {
  Audio,
  audioIssue,
  Vision,
  directorContract,
  finishIssue,
  geminiFailure,
  requestObject,
} from "./gemini";

// Synthetic red PNG (64 × 64) and one second of mono PCM silence (16 kHz).
// No filesystem access, project, media IDs, model-provided prompts or caching.
const sample =
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAcElEQVR4nO3PAQkAAAyEwO/febAYIggXQHebGl/QgBxf0IAcX9CAHF/QgBxf0IAcX9CAHF/QgBxf0IAcX9CAHF/QgBxf0IAcX9CAHF/QgBxf0IAcX9CAHF/QgBxf0IAcX9CAHF/QgBxf0IAcX9CA3ANcoNDiu2vTdwAAAABJRU5ErkJggg==";
function silence() {
  const pcm = Buffer.alloc(32044);
  pcm.write("RIFF");
  pcm.writeUInt32LE(pcm.length - 8, 4);
  pcm.write("WAVEfmt ", 8);
  pcm.writeUInt32LE(16, 16);
  pcm.writeUInt16LE(1, 20);
  pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(16000, 24);
  pcm.writeUInt32LE(32000, 28);
  pcm.writeUInt16LE(2, 32);
  pcm.writeUInt16LE(16, 34);
  pcm.write("data", 36);
  pcm.writeUInt32LE(pcm.length - 44, 40);
  return pcm;
}

export async function checkGemini(signal: AbortSignal) {
  const key = geminiSetting().value;
  if (!key)
    throw new SetupError("Configura una clave de Gemini antes de probar.");
  const models = geminiModels();
  let stage = "Imagen";
  async function probe<T extends S.ConstraintDecoder<unknown>>(
    model: string,
    schema: T,
    content: Parameters<typeof requestObject>[3],
  ) {
    signal.throwIfAborted();
    const { object, finishReason } = await requestObject(
      key!,
      model,
      schema,
      content,
      AbortSignal.any([signal, AbortSignal.timeout(45000)]),
      "probe",
    );
    const issue = finishIssue(finishReason);
    if (issue) throw new SetupError(issue);
    return S.decodeUnknownSync(schema, { onExcessProperty: "error" })(
      object,
    ) as T["Type"];
  }
  try {
    const vision = await probe(models.vision, Vision, [
      {
        type: "text",
        text: "Describe el color de la imagen en una frase. Intensidad emocional y calidad visual de 0 a 1. Omite moments.",
      },
      {
        type: "image",
        image: Buffer.from(sample, "base64"),
        mediaType: "image/png",
      },
    ]);
    if (!vision.description.trim())
      throw new SetupError("La descripción llegó vacía.");
    if (vision.moments?.length)
      throw new SetupError(
        "El modelo indicó gestos en una imagen de color uniforme.",
      );
    stage = "Audio";
    const audio = await probe(models.audio, Audio, [
      {
        type: "text",
        text: "Detecta voz y risas en este segundo de audio a 30 fps. Si hay silencio devuelve tres listas vacías en transcript, voice y laughter.",
      },
      { type: "file", mediaType: "audio/wav", data: silence() },
    ]);
    const issue = audioIssue(audio, 30);
    if (issue) throw new SetupError(issue);
    if (
      [audio.transcript, audio.voice, audio.laughter].some(
        (list) => list?.length !== 0,
      )
    )
      throw new SetupError(
        "El modelo no confirmó el silencio del audio de prueba.",
      );
    stage = "Montaje";
    const plan = directorContract(["demo"]);
    const draft = plan.draft(
      await probe(models.director, plan.schema, [
        {
          type: "text",
          text: 'Crea tres actos de un corte cada uno. El único clip se llama "c1". Usa los intervalos de frames [0,30) en opening, [30,60) en middle y [60,90) en closing. Sin audio original.',
        },
      ]),
    );
    if (
      draft.acts.some(
        (act, i) =>
          act.length !== 1 ||
          act[0].clipId !== "demo" ||
          act[0].inFrame !== i * 30 ||
          act[0].outFrame !== (i + 1) * 30 ||
          act[0].keepOriginalAudio,
      )
    )
      throw new SetupError("El modelo no respetó los tres cortes de prueba.");
    return "Gemini respondió a las tres pruebas de imagen, audio y montaje.";
  } catch (error) {
    throw new SetupError(
      stage +
        " · " +
        (error instanceof SetupError ? error.message : geminiFailure(error)),
    );
  }
}
