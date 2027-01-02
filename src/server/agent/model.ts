import { chat, type ChatMiddleware } from "@tanstack/ai";
import type { Project } from "../../schemas/commands";
import { agentModels, type Turn } from "../../agent/types";
import { containsKey, outputSchema, readPlan } from "./contract";
import {
  agentSetting,
  geminiSetting,
  parseAgentKey,
} from "../google/credentials";
import {
  localPlan,
  reviewMovement,
  returnScope,
  windScope,
  photoScope,
} from "./local";
import { proposedEdit } from "./proposal";

const instructions = [
  "Eres el asistente de montaje de Heirloom Studio. Responde en el idioma de la persona. Solo propones, nunca guardas ni exportas.",
  "Traduce la petición actual a un máximo de ocho operaciones en orden. El contexto solo aclara referencias. No repitas órdenes anteriores. No inventes lo que se ve, se dice o se escucha.",
  "Si falta información, la orden es ambigua o no hay operación compatible, devuelve actions vacío y pide una aclaración en reply. Si hay operaciones, deja reply vacío.",
  "Si la misma frase continúa sin nombrar otra toma, mantén el último número de toma indicado y, tras moverla, usa su nueva posición. Un punto o punto y coma restablece el foco.",
  "Cada operación tiene op, shot (toma desde 1, usa focus si se omite), amount (entero, 0 si no aplica) y text (cadena breve, vacía si no aplica). 30 fotogramas por segundo.",
  "status informa duración y mezcla. review revisa la película. fix usa amount 1, 2 o 3 para una sugerencia de la revisión local.",
  "title o credit usan text literal de hasta 44 caracteres, vacío para limpiar. color usa text sun, natural o silver. transition usa text cut, cross o dip.",
  "duck reduce la música durante el sonido original de 0 a 24 dB en amount. shotGain ajusta solo la toma shot en 0, 6 o 9 dB. gain reduce el micrófono de toda la película en 0, 6, 12 o 18 dB en amount.",
  "reduceWind usa amount 1 para «Reduce el viento», «Baja el viento» o «Menos viento» y 0 para «Deja el sonido original sin filtro» o «Quita el filtro de viento». Solo como petición única para la grabación completa. Usa text vacío y shot igual a focus. El estudio comprueba en local si hay una grabación compatible.",
  "ending limita la música al final sin reducir la grabación ni cambiar cortes. Usa amount 1 si pide un final más tranquilo y 0 para recuperar la música del final. Para mantener la música baja al pasar a las fotos del cierre usa amount 1 y text foto. En otros cierres usa text vacío.",
  "musicBridge suaviza la música entre las tomas, solo durante fotos antes de un ambiente audible analizado. Usa amount 1 para activarlo y 0 para recuperar la mezcla habitual.",
  "quietReturn limita cómo vuelve la música tras una toma sin música. Usa amount 1 para suavizar la vuelta y 0 para recuperar la entrada habitual.",
  "grandparents prepara una versión para los abuelos usando solo decisiones locales sobre fotos, mezcla y rótulos existentes. Usa amount 0 y text vacío.",
  "intimate suaviza las transiciones y deja espacio a la grabación, sin reordenar la película. Para pedir más intimidad junto a fotos o voz utiliza intimate, no arrange.",
  "photos añade fotografías del álbum sobre grabaciones conservando el audio original. shot indica la toma preferida. No eliges nombres ni archivos. cutaway muestra una foto en una sola toma con audio original, o la retira si text es quitar. Si se pide conservar la voz de una escena concreta, usa scene con audio para esa toma antes de photos y usa el mismo número en ambas.",
  "Para una foto numerada indica cutaway con text foto y en amount el número de catálogo que la persona indique explícitamente. Nunca inventes el número. Para añadir fotos dentro de una secuencia de fotos usa photos con text serie como última acción.",
  "Para sustituir una foto de una toma por otra foto numerada o terminar con ella, usa solo replacePhoto con shot igual a la toma indicada (total para el cierre), amount igual al número de foto del álbum y text vacío. Si falta un número, pide aclaración.",
  "Si pide conservar la voz original mientras se muestran fotos, usa cutaway con text voz para ilustrar solo la toma indicada, dejando la grabación que ya se oye. No añadas scene.",
  "scene cambia una toma con una orden breve en español en text. Ejemplos válidos son sin música, con música, solo voz, sin voz, solo música, otra toma, abrazo, sonrisa, más movimiento, calma.",
  "passage desplaza la grabación completa. Solo para la orden única «Empieza la grabación en 1:09,40» o «Start the recording at 1:09.40». Usa el inicio indicado en text con formato minutos:ss,cc y amount 0. Nunca para una toma individual.",
  "move desplaza shot a la posición amount desde 1. shorten recorta en fotogramas. slip desplaza el fragmento sin cambiar su duración. roll desplaza el límite con la toma siguiente. slip y roll aceptan amount negativo.",
  "deduplicate quita repeticiones verificables. shorterFilm prepara una versión más breve conservando los momentos importantes. Para estas operaciones usa amount 0 y text vacío. Si pide una versión más corta y menos repetitiva, usa deduplicate seguido de shorterFilm. El editor decide sobre el catálogo privado.",
  "hold alarga una toma sin acortar las demás. amount expresa los fotogramas que se añaden al final, 0 si se pide dejar respirar la escena.",
  "Si pide empezar o terminar con un abrazo, sonrisa, risa o voz, usa arrange con amount 1 y text «empieza con abrazo», «termina con sonrisa» o análogo. Para conservar la voz seleccionada usa scene con text «con audio».",
  "arrange propone un nuevo montaje local. amount 1 cronológico, 2 íntimo, 3 dinámico. text contiene el encargo narrativo en español, sin instrucciones técnicas.",
  "alternate propone una interpretación diferente cambiando el orden de las tomas actuales y conservando grabaciones completas, fotos, mezcla y duración. Usa amount 0 y text vacío.",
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
          mic: c.keepOriginalAudio || !!c.closingSound,
          ...(c.closingSound ? { continuedRecording: true } : {}),
          ...(c.originalReduction
            ? { originalReduction: c.originalReduction }
            : {}),
          music: !c.muteMusic,
          ...(c.musicPause && { musicPause: c.musicPause }),
        },
      ];
    }),
    context: t.context,
    request: t.message,
  };
}
export class ModelProblem extends Error {
  constructor(
    message: string,
    readonly tokens?: number,
  ) {
    super(message);
  }
}
export async function remotePlan(
  p: Project,
  turn: Turn,
  signal: AbortSignal,
  canSend: () => boolean,
) {
  const provider = turn.provider;
  if (
    p.localOnly ||
    p.familyLocal ||
    (provider !== "gemini" && provider !== "openai") ||
    turn.remote !== true ||
    (turn.useAnalysisKey && provider !== "gemini")
  )
    throw new ModelProblem("Autoriza el envío al proveedor que elegiste.");
  if (signal.aborted) throw new ModelProblem("Consulta cancelada.");
  const key = (turn.useAnalysisKey ? geminiSetting() : agentSetting(provider))
    .value;
  if (!key)
    throw new ModelProblem(
      "Falta la clave del asistente. Abre Conexiones en Mis proyectos.",
    );
  try {
    parseAgentKey(key, provider);
  } catch {
    throw new ModelProblem(
      "La clave no corresponde al proveedor elegido. Revisa Conexiones.",
    );
  }
  if (
    [turn.message, ...turn.context].some(
      (text) => containsKey(text) || text.includes(key),
    )
  )
    throw new ModelProblem(
      "Guarda las claves en Conexiones. El chat no envía credenciales.",
    );
  const stop = new AbortController();
  const abort = () => stop.abort();
  const until = AbortSignal.any([signal, AbortSignal.timeout(45000)]);
  until.addEventListener("abort", abort, { once: true });
  let tokens: number | undefined;
  // Some adapters lose the HTTP status when turning a provider error into a
  // stream event. Keep just the number and never replay a billable request.
  let status: number | undefined,
    sent = false;
  const transport: typeof fetch = async (input, init) => {
    until.throwIfAborted();
    if (sent) throw Error("Consulta ya enviada.");
    // Loading the adapter is asynchronous. An older chat must recheck the
    // project at dispatch, before giving the request to either network SDK.
    if (!canSend()) throw Error("El proyecto cambió.");
    sent = true;
    const response = await fetch(input, {
      ...init,
      redirect: "error",
      signal: init?.signal ? AbortSignal.any([until, init.signal]) : until,
    });
    status = response.status;
    return response;
  };
  const usage: ChatMiddleware = {
    name: "heirloom-agent-usage",
    onUsage: (_ctx, u) => {
      if (Number.isSafeInteger(u.totalTokens) && u.totalTokens >= 0)
        tokens = (tokens ?? 0) + u.totalTokens;
    },
  };
  try {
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
    let raw: unknown;
    if (provider === "gemini") {
      const { createGeminiChat } = await import("@tanstack/ai-gemini");
      const adapter = createGeminiChat(agentModels.gemini, key, {
        vertexai: false,
        httpOptions: {
          fetch: transport,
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
        fetch: transport,
        logLevel: "off",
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
    const plan = readPlan(raw);
    const expected = localPlan(
      turn.message,
      turn.shot,
      (turn.previous?.acts ?? p.edl!.acts).flat().length,
    );
    if (
      expected.reply === returnScope ||
      expected.reply === windScope ||
      expected.reply === photoScope
    )
      return { plan: expected, tokens };
    if (plan.actions.length && expected.reply === reviewMovement)
      throw Error("unconfirmed move target");
    // Check the complete request when changing duration or recording levels.
    // A film-wide proposal cannot substitute another edit or target.
    const scopeSensitive = (actions: typeof plan.actions) =>
      actions.some(
        (a) =>
          a.op === "replacePhoto" ||
          a.op === "reduceWind" ||
          a.op === "passage" ||
          a.op === "deduplicate" ||
          a.op === "shorterFilm" ||
          a.op === "grandparents" ||
          (a.op === "ending" && a.text === "foto") ||
          a.op === "musicBridge" ||
          a.op === "quietReturn" ||
          a.op === "shotGain" ||
          a.op === "gain" ||
          (a.op === "cutaway" && a.text === "voz"),
      );
    if (
      plan.actions.length &&
      (scopeSensitive(expected.actions) || scopeSensitive(plan.actions))
    ) {
      const intent = (actions: typeof plan.actions) =>
        actions.map((a) =>
          a.op === "ending" && a.text === "foto"
            ? [a.op, a.amount, a.text]
            : a.op === "gain" ||
                a.op === "duck" ||
                a.op === "quietReturn" ||
                a.op === "musicBridge"
              ? [a.op, a.amount]
              : [a.op, a.shot, a.amount, a.text],
        );
      if (
        JSON.stringify(intent(plan.actions)) !==
        JSON.stringify(intent(expected.actions))
      )
        throw Error("unconfirmed scoped edit");
    }
    // A number can appear in a title, a negation or a different request.
    // Only use numbered assignments we can verify locally, in order.
    if (
      plan.actions.length &&
      (plan.actions.some((a) => a.op === "cutaway" && a.text === "foto") ||
        /\b(?:foto(?:graf[ií]a)?|photo(?:graph)?|picture)\s+(?:#|c)?\d+\b/iu.test(
          turn.message,
        ))
    ) {
      const assignments = (actions: typeof expected.actions) =>
        actions
          .filter((a) => a.op === "cutaway" && a.text === "foto")
          .map((a) => [a.shot, a.amount]);
      if (
        !expected.actions.length ||
        JSON.stringify(assignments(expected.actions)) !==
          JSON.stringify(assignments(plan.actions))
      )
        throw Error("unknown photo");
    }
    return { plan, tokens };
  } catch (e) {
    if (until.aborted)
      throw new ModelProblem(
        signal.aborted
          ? "Consulta cancelada."
          : "La consulta superó los 45 segundos. Puedes continuar en local.",
        tokens,
      );
    // Provider errors may contain request text. Only return fixed messages.
    const reason = e instanceof Error ? e.message : "";
    if (status === 404)
      throw new ModelProblem(
        `El proveedor no encontró el modelo ${agentModels[provider]} para esta cuenta. Revisa su disponibilidad o continúa en local. Tu montaje se conserva.`,
        tokens,
      );
    if (status === 429)
      throw new ModelProblem(
        "El proveedor alcanzó su límite. Puedes continuar en local.",
        tokens,
      );
    if (
      status === 401 ||
      status === 403 ||
      (status === 400 &&
        /invalid.api.key|API_KEY_INVALID|API key not valid/i.test(reason))
    )
      throw new ModelProblem(
        "El proveedor rechazó la clave del asistente. Revisa Conexiones.",
        tokens,
      );
    if (sent && (!status || status >= 500))
      throw new ModelProblem(
        "No se pudo completar la consulta al proveedor. Puedes continuar en local.",
        tokens,
      );
    throw new ModelProblem(
      "No recibí una propuesta válida. La versión y el borrador se conservan. Prueba en local o simplifica la petición.",
      tokens,
    );
  } finally {
    until.removeEventListener("abort", abort);
  }
}
