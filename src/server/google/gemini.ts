import { Schema as S } from "effect";
import { generateObject, jsonSchema, type UserContent, APICallError } from "ai";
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
export const Vision = S.Struct({
  description: S.String,
  emotionScore: Score,
  visualQuality: Score,
  moments: S.optionalKey(Moments),
});

// The live check and the editor share the same SDK, contracts and key source.
// The SDK sends the key in its request header. Never relay vendor error bodies.
export function requestObject(
  apiKey: string,
  model: string,
  schema: S.ConstraintDecoder<unknown>,
  content: UserContent,
  abortSignal: AbortSignal,
  maxOutputTokens = 8192,
) {
  const doc = S.toJsonSchemaDocument(schema);
  return generateObject({
    model: createGoogleGenerativeAI({ apiKey })(model),
    schema: jsonSchema({
      ...(doc.schema as object),
      $defs: doc.definitions,
    } as Parameters<typeof jsonSchema>[0]),
    messages: [{ role: "user", content }],
    abortSignal,
    maxRetries: 0,
    maxOutputTokens,
  });
}

export function geminiFailure(error: unknown) {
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
  return "Gemini no devolvió el formato esperado para el montaje. Revisa el modelo configurado.";
}
