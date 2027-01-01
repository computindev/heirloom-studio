import { Schema as S } from "effect";
import {
  generateObject,
  jsonSchema,
  type UserContent,
  APICallError,
  NoObjectGeneratedError,
} from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { Moments, Intent } from "../../schemas/contracts";

const Score = S.Finite.check(S.isBetween({ minimum: 0, maximum: 1 }));
const Range = S.Struct({ inFrame: S.Natural, outFrame: S.Natural });
export const Audio = S.Struct({
  transcript: S.NullOr(
    S.Array(
      S.Struct({
        ...Range.fields,
        text: S.String,
        intent: S.optionalKey(Intent),
      }),
    ),
  ),
  voice: S.NullOr(S.Array(Range)),
  laughter: S.NullOr(S.Array(Range)),
});

export function audioIssue(audio: typeof Audio.Type, frames: number) {
  for (const segments of [audio.transcript, audio.voice, audio.laughter]) {
    let previous = -1;
    for (const segment of segments ?? []) {
      if (
        segment.inFrame < previous ||
        segment.outFrame <= segment.inFrame ||
        segment.outFrame > frames
      )
        return "Tiempos de audio inválidos.";
      previous = segment.inFrame;
    }
  }
  if (audio.transcript?.some((t) => !t.text.trim()))
    return "Transcripción vacía en un intervalo.";
}

export const Vision = S.Struct({
  description: S.String,
  emotionScore: Score,
  visualQuality: Score,
  moments: S.optionalKey(Moments),
});

// The SDK drops minItems/maxItems for responseSchema. Three required fields
// preserve the shape on the wire. Only send short, request-local clip IDs.
export function directorContract(ids: readonly string[]) {
  const refs = ids.map((_, i) => "c" + (i + 1));
  const originals = new Map(refs.map((ref, i) => [ref, ids[i]]));
  const act = S.NonEmptyArray(
    S.Struct({
      clipId: refs.length === 1 ? S.Literal(refs[0]) : S.Literals(refs),
      inFrame: S.Natural,
      outFrame: S.Natural,
      keepOriginalAudio: S.Boolean,
    }),
  );
  const schema = S.Struct({ opening: act, middle: act, closing: act });
  return {
    schema,
    refs,
    draft: ({ opening, middle, closing }: typeof schema.Type) => ({
      acts: [opening, middle, closing].map((shots) =>
        shots.map((s) => ({ ...s, clipId: originals.get(s.clipId)! })),
      ),
    }),
  };
}

// The live check and the editor share the same SDK, contracts and key source.
// The SDK sends the key in its request header. Never relay vendor error bodies.
export function requestObject(
  apiKey: string,
  model: string,
  schema: S.ConstraintDecoder<unknown>,
  content: UserContent,
  abortSignal: AbortSignal,
  purpose: "probe" | "edit" = "edit",
  transport?: typeof fetch,
) {
  const doc = S.toJsonSchemaDocument(schema);
  return generateObject({
    model: createGoogleGenerativeAI({ apiKey, fetch: transport })(model),
    schema: jsonSchema({
      ...(doc.schema as object),
      $defs: doc.definitions,
    } as Parameters<typeof jsonSchema>[0]),
    messages: [{ role: "user", content }],
    abortSignal,
    maxRetries: 0,
    maxOutputTokens: purpose === "probe" ? 2048 : 8192,
    // The tiny connection test has a shared budget for thinking and JSON.
    // 3.8 supports low, but not minimal. Keep default reasoning for editing.
    providerOptions:
      model === "gemini-3.8-flash" && purpose === "probe"
        ? { google: { thinkingConfig: { thinkingLevel: "low" } } }
        : undefined,
  });
}

// A response can contain parseable JSON even after an early stop. Never
// publish partial selections or accept them as a successful connection.
export function finishIssue(reason?: string) {
  if (reason === "length")
    return "Gemini alcanzó el límite de tokens y dejó la respuesta incompleta.";
  if (reason === "content-filter")
    return "Gemini bloqueó la respuesta por sus filtros de contenido.";
  if (reason && reason !== "stop") return "Gemini no terminó la respuesta.";
}

export function geminiFailure(error: unknown) {
  if (NoObjectGeneratedError.isInstance(error))
    return (
      finishIssue(error.finishReason) ??
      "Gemini no devolvió un JSON completo y válido."
    );
  if (S.isSchemaError(error))
    return "La respuesta de Gemini no cumple la estructura solicitada.";
  if (APICallError.isInstance(error)) {
    switch (error.statusCode) {
      case 400:
        return "Gemini rechazó la petición. Comprueba la clave de AI Studio y que el modelo admita esta entrada y salida JSON.";
      case 401:
      case 403:
        return "Gemini denegó el acceso. Revisa la clave, sus restricciones y los permisos del proyecto en AI Studio.";
      case 404:
        return "El modelo no está disponible. Revisa su nombre y el acceso del proyecto en AI Studio.";
      case 429:
        return "Gemini agotó la cuota o el límite de solicitudes. Revisa los límites en AI Studio antes de reintentar.";
    }
    if (error.statusCode && error.statusCode >= 500)
      return "Gemini no está disponible por ahora. Vuelve a intentarlo más tarde.";
    if (!error.statusCode)
      return "No se pudo conectar con Gemini. Revisa la red y vuelve a intentarlo.";
  }
  if (
    error instanceof Error &&
    ["AbortError", "TimeoutError"].includes(error.name)
  )
    return "Se interrumpió la conexión con Gemini. Inténtalo de nuevo.";
  return "No se pudo procesar la respuesta de Gemini.";
}
