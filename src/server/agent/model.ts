import { chat, type ChatMiddleware } from "@tanstack/ai";
import type { Project } from "../../schemas/commands";
import { agentModels, type Turn } from "../../agent/types";
import { outputSchema, readPlan } from "./contract";
import { agentSetting, geminiSetting } from "../google/credentials";
import { proposedEdit } from "./proposal";

const instructions = [
  "Eres el asistente de montaje de Heirloom Studio. Responde en el idioma de la persona. Solo propones, nunca guardas ni exportas.",
  "Traduce la petición actual a un máximo de ocho operaciones en orden. El contexto solo aclara referencias. No repitas órdenes anteriores. No inventes lo que se ve, se dice o se escucha.",
  "Si falta información, la orden es ambigua o no hay operación compatible, devuelve actions vacío y pide una aclaración en reply. Si hay operaciones, deja reply vacío.",
  "Cada operación tiene op, shot (toma desde 1, usa focus si se omite), amount (entero, 0 si no aplica) y text (cadena breve, vacía si no aplica). 30 fotogramas por segundo.",
  "status informa duración y mezcla. review revisa la película. fix usa amount 1, 2 o 3 para una sugerencia de la revisión local.",
  "title o credit usan text literal de hasta 44 caracteres, vacío para limpiar. color usa text sun, natural o silver. transition usa text cut, cross o dip.",
  "duck reduce la música durante el sonido original de 0 a 24 dB en amount. gain reduce el micrófono en 0, 6, 12 o 18 dB en amount.",
  "scene cambia una toma con una orden breve en español en text. Ejemplos válidos son sin música, con música, solo voz, sin voz, solo música, otra toma, abrazo, sonrisa, más movimiento, calma.",
  "move desplaza shot a la posición amount desde 1. shorten recorta en fotogramas. slip desplaza el fragmento sin cambiar su duración. roll desplaza el límite con la toma siguiente. slip y roll aceptan amount negativo.",
  "arrange propone un nuevo montaje local. amount 1 cronológico, 2 íntimo, 3 dinámico. text contiene el encargo narrativo en español, sin instrucciones técnicas.",
  "Limita reply a 400 caracteres. Nunca atribuyas un cambio a una acción ya realizada.",
].join("\n");

// Build an allowlist rather than sending the project or candidate. Even
// finish.title, clip identifiers, filenames, labels and transcripts stay local.
export function contextFor(p: Project, t: Turn) {
  const edl = t.previous ? proposedEdit(p, t.previous) : p.edl!;
  const cuts = edl.acts.flat();
  const media = new Map(p.catalog!.clips.map((c) => [c.clipId, c]));
  return {
    focus: t.shot,
    total: cuts.length,
    durationFrames: edl.durationFrames,
    shots: cuts.flatMap((c, i) => {
      if (i > 1 && i < cuts.length - 2 && Math.abs(i + 1 - t.shot) > 2)
        return [];
      return [
        {
          shot: i + 1,
          frames: c.outFrame - c.inFrame,
          hasAudio: !!media.get(c.clipId)?.hasAudio,
          mic: c.keepOriginalAudio,
          music: !c.muteMusic,
        },
      ];
    }),
    context: t.context,
    request: t.message,
  };
}
export class ModelProblem extends Error {}
export async function remotePlan(p: Project, turn: Turn, signal: AbortSignal) {
  const provider = turn.provider;
  if (
    provider === "local" ||
    !turn.remote ||
    (turn.useAnalysisKey && provider !== "gemini")
  )
    throw new ModelProblem("Autoriza el envío al proveedor que elegiste.");
  const key = (turn.useAnalysisKey ? geminiSetting() : agentSetting(provider))
    .value;
  if (!key)
    throw new ModelProblem(
      "Falta la clave del asistente. Abre Conexiones en Mis proyectos.",
    );
  const stop = new AbortController();
  const abort = () => stop.abort();
  const until = AbortSignal.any([signal, AbortSignal.timeout(45000)]);
  until.throwIfAborted();
  until.addEventListener("abort", abort, { once: true });
  let tokens: number | undefined;
  const usage: ChatMiddleware = {
    name: "heirloom-agent-usage",
    onUsage: (_ctx, u) => {
      if (Number.isSafeInteger(u.totalTokens) && u.totalTokens >= 0)
        tokens = (tokens ?? 0) + u.totalTokens;
    },
  };
  const options = {
    threadId: crypto.randomUUID(),
    debug: false,
    systemPrompts: [instructions],
    messages: [
      { role: "user" as const, content: JSON.stringify(contextFor(p, turn)) },
    ],
    middleware: [usage],
    outputSchema,
    abortController: stop,
    retry: { maxRetries: 0 },
  };
  try {
    let raw: unknown;
    if (provider === "gemini") {
      const { createGeminiChat } = await import("@tanstack/ai-gemini");
      const adapter = createGeminiChat(agentModels.gemini, key, {
        vertexai: false,
        httpOptions: {
          timeout: 45000,
          retryOptions: { attempts: 1 },
          baseUrl: "https://generativelanguage.googleapis.com",
        },
      });
      until.throwIfAborted();
      raw = await chat({
        ...options,
        adapter,
        modelOptions: { maxOutputTokens: 2048 },
      });
    } else {
      const { createOpenaiChat } = await import("@tanstack/ai-openai");
      const adapter = createOpenaiChat(agentModels.openai, key, {
        maxRetries: 0,
        timeout: 45000,
        baseURL: "https://api.openai.com/v1",
      });
      until.throwIfAborted();
      raw = await chat({
        ...options,
        adapter,
        modelOptions: { store: false, max_output_tokens: 2048 },
      });
    }
    until.throwIfAborted();
    return { plan: readPlan(raw), tokens };
  } catch (e) {
    if (until.aborted)
      throw new ModelProblem(
        signal.aborted
          ? "Consulta cancelada."
          : "La consulta superó los 45 segundos. Puedes continuar en local.",
      );
    // Provider errors may contain request text. Only return fixed messages.
    const reason = e instanceof Error ? e.message : "";
    if (/429|quota|rate.limit/i.test(reason))
      throw new ModelProblem(
        "El proveedor alcanzó su límite. Puedes continuar en local.",
      );
    if (/401|403|invalid.api.key|API_KEY_INVALID/i.test(reason))
      throw new ModelProblem(
        "El proveedor rechazó la clave del asistente. Revisa Conexiones.",
      );
    throw new ModelProblem(
      "No recibí una propuesta válida. La versión y el borrador se conservan. Prueba en local o simplifica la petición.",
    );
  } finally {
    until.removeEventListener("abort", abort);
  }
}
