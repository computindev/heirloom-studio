import { familyLocalNotice } from "../../family-contribution";
import { Effect } from "effect";
import type { Turn, AssistantReply, Plan } from "../../agent/types";
import {
  placeHistoryLanguage,
  placeHistoryReply,
} from "../../agent/place-history";
import { containsKey, readPlan, readTurn } from "./contract";
import { get, pending } from "../jobs/db";
import { applyPlan, report } from "./apply";
import { localPlan } from "./local";
import { local } from "../functions/local.server";
import { agentSetting } from "../google/credentials";
import { EdlValidationError } from "../effect/services";
import { checkedPhotoEditHash, proposedEdit } from "./proposal";

export function agentConnections(req: Request) {
  local(req);
  return {
    gemini: agentSetting("gemini").source,
    openai: agentSetting("openai").source,
  };
}
const failure = (answer: string): AssistantReply => ({
  answer,
  error: true,
  changes: [],
});
const changed =
  "Cambió la edición. Actualiza el proyecto antes de volver a proponer.";
function snapshot(turn: Turn) {
  const p = get(turn.projectId);
  return p.revision === turn.expectedRevision &&
    (p.edl?.catalogHash ?? "") === turn.expectedCatalogHash
    ? p
    : undefined;
}

export async function askStudio(
  req: Request,
  raw: unknown,
): Promise<AssistantReply> {
  local(req);
  if (req.method !== "POST" || !req.headers.get("origin"))
    throw Error("Abre el estudio local.");
  if (req.signal.aborted) return failure("Consulta cancelada.");
  let turn: Turn;
  try {
    turn = readTurn(raw);
  } catch {
    return failure("Revisa los datos del mensaje.");
  }
  if (!turn.message.trim()) return failure("Escribe una petición.");
  if ([turn.message, ...turn.context].some(containsKey))
    return failure(
      "Guarda las claves en Conexiones. El chat no envía credenciales.",
    );
  const task = Effect.gen(function* () {
    const p = yield* Effect.try({
      try: () => snapshot(turn),
      catch: () => failure("Proyecto no disponible."),
    });
    if (!p) return failure(changed);
    const placeLanguage = placeHistoryLanguage(turn.message);
    if (placeLanguage)
      return p.catalog
        ? placeHistoryReply(p.id, placeLanguage)
        : failure("El cuaderno estará disponible cuando se indexen los clips.");
    if (p.familyLocal && turn.provider !== "local")
      return failure(familyLocalNotice);
    if (p.localOnly && turn.provider !== "local")
      return failure("El chat de este proyecto solo funciona en local.");
    if (p.proposal)
      return failure(
        "Acepta o descarta la propuesta pendiente antes de pedir otro cambio.",
      );
    if (!p.edl || !p.catalog || pending(p))
      return {
        answer: pending(p)
          ? "El montaje sigue en proceso. Espera a que termine antes de ajustarlo."
          : report(p),
        changes: [],
      };
    const current = yield* Effect.try({
      try: () => (turn.previous ? proposedEdit(p, turn.previous!) : p.edl!),
      catch: () =>
        failure(
          "Ese borrador ya no es compatible. Vuelve a la versión guardada.",
        ),
    });
    const count = current.acts.flat().length;
    if (turn.shot < 1 || turn.shot > count)
      return failure("Selecciona una toma del montaje.");
    let plan: Plan, tokens: number | undefined;
    if (turn.provider === "local") {
      plan = yield* Effect.try({
        try: () => readPlan(localPlan(turn.message, turn.shot, count)),
        catch: () => failure("Divide la petición en instrucciones más breves."),
      });
    } else {
      const { remotePlan, ModelProblem } = yield* Effect.promise(
        () => import("./model"),
      );
      const remote = yield* Effect.tryPromise({
        try: (s) =>
          remotePlan(p, turn, AbortSignal.any([s, req.signal]), () => {
            const current = snapshot(turn);
            return (
              !!current &&
              !current.localOnly &&
              !current.familyLocal &&
              !pending(current) &&
              !current.proposal &&
              current.run.id === p.run.id
            );
          }),
        catch: (e) =>
          e instanceof ModelProblem
            ? { ...failure(e.message), tokens: e.tokens }
            : failure("No se pudo consultar al asistente."),
      });
      plan = remote.plan;
      tokens = remote.tokens;
    }
    const latest = yield* Effect.try({
      try: () => snapshot(turn),
      catch: () => ({ ...failure(changed), tokens }),
    });
    if (req.signal.aborted)
      return { ...failure("Consulta cancelada."), tokens };
    if (
      !latest ||
      latest.proposal ||
      pending(latest) ||
      latest.run.id !== p.run.id
    )
      return { ...failure(changed), tokens };
    const result = yield* Effect.try({
      try: () => {
        const reply = applyPlan(p, plan, turn.previous);
        if (reply.candidate?.expectedEditHash)
          checkedPhotoEditHash(latest, reply.candidate.expectedEditHash);
        return reply;
      },
      catch: (e) => {
        const reason =
          e instanceof EdlValidationError
            ? e.reason
            : e instanceof Error
              ? e.message
              : "";
        const safe =
          !/[\\/\r\n]/.test(reason) &&
          !containsKey(reason) &&
          reason.length > 0 &&
          reason.length < 175;
        return {
          ...failure(
            safe
              ? reason
              : "La propuesta no cabe en el montaje. Revisa las tomas.",
          ),
          tokens,
        };
      },
    });
    return { ...result, tokens };
  });
  // The provider receives req.signal directly. Interrupting the outer effect
  // too would throw a FiberFailure before its safe reply could reach the UI.
  return Effect.runPromise(
    task.pipe(Effect.catch((reply) => Effect.succeed(reply))),
  );
}
