import { EditRequestError } from "../../edit-request-error";
import { Schema as S } from "effect";
import { Draft } from "../../schemas/contracts";
import { Finish } from "../../schemas/commands";
import { operations, providers, type Plan, type Turn } from "../../agent/types";

const message = S.NonEmptyString.check(S.isMaxLength(600));
const shot = S.Natural.check(S.isLessThanOrEqualTo(1200));
const turn = S.Struct({
  projectId: S.NonEmptyString.check(S.isMaxLength(100)),
  expectedRevision: S.Natural,
  expectedCatalogHash: S.String.check(S.isMaxLength(100)),
  provider: S.Literals(providers),
  message,
  shot,
  previous: S.optionalKey(
    S.Struct({
      acts: Draft.fields.acts,
      expectedEditHash: S.optionalKey(
        S.String.check(S.isPattern(/^[0-9a-f]{64}$/)),
      ),
      finish: Finish,
      uncovered: S.optionalKey(
        S.Array(
          S.Struct({
            clipId: S.NonEmptyString.check(S.isMaxLength(100)),
            inFrame: S.Natural,
            outFrame: S.Natural,
          }),
        ).check(S.isMaxLength(1200)),
      ),
    }),
  ),
  context: S.Array(message).check(S.isMaxLength(3)),
  remote: S.Boolean,
  useAnalysisKey: S.Boolean,
});
const plan = S.Struct({
  reply: S.String.check(S.isMaxLength(500)),
  actions: S.Array(
    S.Struct({
      op: S.Literals(operations),
      shot,
      amount: S.Int.check(S.isBetween({ minimum: -18000, maximum: 18000 })),
      text: S.String.check(S.isMaxLength(240)),
    }),
  ).check(S.isMaxLength(8)),
});
export function containsKey(text: string) {
  return /(?:sk-[\w.-]{16,}|AIza[\w-]{16,}|GOCSPX-[\w-]{16,})/.test(text);
}
// Decoder errors can include the whole input, including private draft data.
const decodeTurn = S.decodeUnknownOption(turn, { onExcessProperty: "error" });
const decodePlan = S.decodeUnknownOption(plan, { onExcessProperty: "error" });
export function readTurn(raw: unknown): Turn {
  const decoded = decodeTurn(raw);
  if (decoded._tag === "None") throw Error("Mensaje no válido.");
  const t = decoded.value;
  const previous = t.previous
    ? { ...t.previous, acts: t.previous.acts.map((a) => [...a]) }
    : undefined;
  return { ...t, previous, context: [...t.context] };
}
export function readPlan(raw: unknown): Plan {
  const decoded = decodePlan(raw);
  if (decoded._tag === "None")
    throw new EditRequestError(
      "Propuesta no válida.",
      "revise_request",
      "Usa hasta 8 cambios, tomas del 1 al 1200, cantidades de hasta 18000 y textos de hasta 240 caracteres.",
    );
  const p = decoded.value;
  if (containsKey(p.reply) || p.actions.some((a) => containsKey(a.text)))
    throw Error("Propuesta no válida.");
  return { reply: p.reply, actions: [...p.actions] };
}
// A flat tool language keeps the JSON schema within the common subset of
// both provider APIs. All arguments are checked again by Effect and the editor.
export const outputSchema = {
  type: "object" as const,
  additionalProperties: false,
  required: ["reply", "actions"],
  properties: {
    reply: { type: "string" as const },
    actions: {
      type: "array" as const,
      items: {
        type: "object" as const,
        additionalProperties: false,
        required: ["op", "shot", "amount", "text"],
        properties: {
          op: { type: "string" as const, enum: [...operations] },
          shot: { type: "integer" as const },
          amount: { type: "integer" as const },
          text: { type: "string" as const },
        },
      },
    },
  },
};
