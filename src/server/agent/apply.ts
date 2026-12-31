import type { Project } from "../../schemas/commands";
import { Finish } from "../../schemas/commands";
import { clean, ideas, lengthOf, move } from "../../arrange";
import { review, roll, slip } from "../../cutting";
import { edit } from "../editorial/bounds";
import { suggestScene } from "../editorial/story";
import {
  plainLook,
  type Plan,
  type AssistantReply,
  type Candidate,
} from "../../agent/types";
import { proposedEdit } from "./proposal";
import { Schema as S } from "effect";

function fail(message: string): never {
  throw Error(message);
}
function choice<T extends string>(input: string, choices: readonly T[]) {
  const selected = choices.find((x) => x === input);
  if (!selected) fail("El acabado pedido no está disponible.");
  return selected;
}

export function report(p: Project) {
  if (!p.edl)
    return p.run.status === "failed"
      ? "La primera edición se interrumpió. En Clips puedes revisar el análisis y las opciones de recuperación."
      : "Aún falta el primer montaje.";
  const cuts = p.edl.acts.flat();
  const seconds = (f: number) => (f / 30).toFixed(1).replace(".", ",");
  const duration = seconds(p.edl.durationFrames);
  const live = seconds(
    cuts.reduce((t, c) => t + (c.keepOriginalAudio ? lengthOf(c) : 0), 0),
  );
  const unscored = seconds(
    cuts.reduce((t, c) => t + (c.muteMusic ? lengthOf(c) : 0), 0),
  );
  return (
    cuts.length +
    " tomas en " +
    duration +
    " s. Hay " +
    live +
    " s de sonido original y " +
    unscored +
    " s sin música."
  );
}

// Transform an isolated draft. No mutation reaches SQLite from here, even if
// the last operation fails after several earlier steps succeeded.
export function applyPlan(
  p: Project,
  plan: Plan,
  previous?: Candidate,
): AssistantReply {
  if (!p.edl || !p.catalog) return { answer: report(p), changes: [] };
  const catalog = p.catalog;
  let edl = previous ? proposedEdit(p, previous) : p.edl;
  let acts = clean(edl),
    finish = { ...(previous?.finish ?? p.finish ?? plainLook) };
  const original = JSON.stringify({ acts, finish });
  const changes: string[] = [];
  const notices: string[] = [];
  for (const a of plan.actions) {
    const { op, text, amount, shot } = a;
    const i = shot - 1;
    const cuts = acts.flat(),
      cut = cuts[i];
    if (["scene", "move", "shorten", "slip", "roll"].includes(op) && !cut)
      fail(
        "No encuentro la toma " +
          shot +
          ". Este montaje tiene " +
          cuts.length +
          ".",
      );
    if (/[\x00-\x08\x0b\x0c\x0e-\x1F]/.test(text))
      fail("Hay caracteres no válidos en la petición.");
    const working: Project = { ...p, edl, finish };
    switch (op) {
      case "status":
        notices.push(report(working));
        continue;
      case "review": {
        const notes = review(working, acts).slice(0, 3);
        notices.push(
          notes.length
            ? notes
                .map((n, k) => k + 1 + ". " + n.title + ". " + n.detail)
                .join("\n")
            : "No encontré ajustes prioritarios en los cortes. Revisa las voces y el cierre en la prueba local.",
        );
        continue;
      }
      case "title":
      case "credit": {
        const line = text.replace(/\s+/gu, " ").trim();
        if (line.length > 44)
          fail("Los títulos y créditos admiten hasta 44 caracteres.");
        finish = { ...finish, [op]: line };
        changes.push(
          (op === "title" ? "Título" : "Crédito") +
            (line ? " · " + line : " eliminado"),
        );
        break;
      }
      case "transition": {
        const key = choice(text, ["cut", "dip", "cross"] as const);
        finish = {
          ...finish,
          crossfade: key === "cross",
          dissolve: key === "dip",
        };
        changes.push(
          {
            dip: "Fundido a negro",
            cross: "Encadenado suave",
            cut: "Corte directo",
          }[key],
        );
        break;
      }
      case "color": {
        const color = choice(text, ["natural", "silver", "sun"] as const);
        finish = { ...finish, color };
        changes.push(
          {
            natural: "Color natural",
            silver: "Blanco y negro",
            sun: "Color cálido",
          }[color],
        );
        break;
      }
      case "duck":
        if (amount < 0 || amount > 24)
          fail("Elige una reducción de música entre 0 y 24 dB.");
        finish = { ...finish, duckDb: amount };
        changes.push("Música bajo el sonido original · −" + amount + " dB");
        break;
      case "gain":
        if (amount !== 0 && amount !== 6 && amount !== 12 && amount !== 18)
          fail("Elige una reducción de sonido original de 0, 6, 12 o 18 dB.");
        finish = { ...finish, sourceReduction: amount };
        changes.push("Sonido original · −" + amount + " dB");
        break;
      case "fix": {
        const suggestion = review(working, acts)[amount - 1];
        if (!suggestion)
          fail(
            "No encuentro esa sugerencia. Pide primero una revisión del montaje.",
          );
        acts = suggestion.acts;
        changes.push(suggestion.title);
        break;
      }
      case "arrange": {
        const idea = ideas(working, text)[amount - 1];
        if (!idea)
          fail("No hay otra selección compatible con los clips disponibles.");
        acts = idea.acts;
        changes.push(idea.name + " · " + idea.detail);
        if (idea.missing.length)
          notices.push("Sin confirmar · " + idea.missing.join(", "));
        break;
      }
      case "move": {
        const next = move(acts, i, amount - 1);
        if (acts === next)
          fail("Usa dos posiciones diferentes dentro del montaje.");
        acts = next;
        changes.push("Toma " + shot + " a la posición " + amount);
        break;
      }
      case "scene": {
        if (!text.trim()) fail("Indica el cambio que quieres en la toma.");
        const next = suggestScene(edl, catalog, edl.acts.flat()[i].cutId, text);
        acts = clean(next);
        const result = acts.flat()[i];
        changes.push(
          "Toma " +
            shot +
            " · " +
            (result.clipId !== cut.clipId || result.inFrame !== cut.inFrame
              ? "otro fragmento · "
              : "") +
            (result.keepOriginalAudio
              ? "sonido original"
              : "sin sonido original") +
            (result.muteMusic ? " · sin música" : " · con música"),
        );
        break;
      }
      case "shorten": {
        if (amount <= 0 || lengthOf(cut) - amount < 15)
          fail(
            "Cada toma necesita al menos medio segundo. Prueba un recorte menor.",
          );
        const next = edit(edl, catalog, {
          action: "edit",
          change: { op: "shorten", frames: amount },
          cutId: edl.acts.flat()[i].cutId,
          projectId: p.id,
          expectedRevision: p.revision,
          commandId: "preview",
        });
        acts = clean(next);
        changes.push(
          "Toma " + shot + " · recorte de " + amount + " fotogramas",
        );
        break;
      }
      case "roll":
      case "slip": {
        const source = catalog.clips.find((c) => c.clipId === cut.clipId)!;
        const next = (op === "roll" ? roll : slip)(
          acts,
          i,
          amount,
          source.frames,
        );
        if (next === acts || (op === "slip" && source.photo))
          fail(
            "No queda margen para mover ese fragmento. Prueba menos fotogramas u otra toma.",
          );
        acts = next;
        changes.push(
          "Toma " +
            shot +
            " · " +
            (op === "roll" ? "punto de corte" : "fragmento") +
            " " +
            (amount > 0 ? "+" : "") +
            amount +
            " f",
        );
        break;
      }
    }
    edl = proposedEdit(p, { acts });
  }
  if (!changes.length)
    return {
      answer:
        notices.join("\n") ||
        plan.reply ||
        "¿Qué quieres cambiar en la película?",
      changes: [],
    };
  if (original === JSON.stringify({ acts, finish }))
    return { answer: "El montaje ya tiene esos ajustes.", changes: [] };
  const candidate = {
    acts,
    finish: S.decodeUnknownSync(Finish, { onExcessProperty: "error" })(finish),
  };
  return {
    answer: [
      "Preparé una prueba local. Tu versión guardada sigue intacta.",
      ...notices,
    ].join("\n"),
    changes,
    candidate,
  };
}
