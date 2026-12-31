import { audioRequest } from "../../arrange";
import type { Action, Operation, Plan } from "../../agent/types";

export const normalize = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
const shots = /\b(?:toma|plano|corte|shot|cut)\s*#?\s*(\d+)\b/;
function actionFor(
  input: string,
  focus: number,
  count: number,
): Action | undefined {
  const s = normalize(input)
    .replace(/[!?¿]+/g, " ")
    .trim();
  const target = shots.exec(s);
  const shot = target
    ? Number(target[1])
    : /\b(ultima|ultimo|cierre|final|last|end)\b/.test(s)
      ? count
      : /\b(primera?|inicio|apertura|first|start)\b/.test(s)
        ? 1
        : focus;
  const a = (op: Operation, text = "", amount = 0): Action => ({
    op,
    shot,
    text,
    amount,
  });
  const caption = input.match(
    /^(?:(?:pon|usa|agrega|escribe|abre con|cierra con|set|add)\s+)?(?:(?:el|un|los|the)\s+)?(t[ií]tulo|cr[eé]ditos?|title|credits?)\s*[:“"«']?\s*(.*?)\s*[”"»']?$/iu,
  );
  if (caption && caption[2])
    return a(/^cr/i.test(caption[1]) ? "credit" : "title", caption[2]);
  if (
    /^(?:quita|borra|sin|remove|clear) (?:el |los |the )?(?:titulo|creditos?|title|credits?)$/.test(
      s,
    )
  )
    return a(/credit/.test(s) ? "credit" : "title");
  if (
    /\b(?:estado|status|duracion|cuanto dura|cuantas tomas|progreso|how long)\b/.test(
      s,
    )
  )
    return a("status");
  if (
    /\b(?:revisa|revisar|analiza|review|sugiere|check|que mejorarias|que me sugieres|sugerencias?)\b/.test(
      s,
    )
  )
    return a("review");
  if (/^(?:mejora|corrige|aplica la sugerencia|fix|apply suggestion)\b/.test(s))
    return a("fix", "", Number(s.match(/\d+/)?.[0] ?? 1));
  if (/\b(?:mueve|move|pasa)\b/.test(s) && target) {
    const indexes = s.match(/\d+/g);
    if (indexes?.length === 2) return a("move", "", Number(indexes[1]));
  }
  const amount = s.match(
    /([+-]?\d+(?:[.,]\d+)?)\s*(s(?:egundos?|econds?)?|f(?:rames?|otogramas?)?)\b/,
  );
  if (
    amount &&
    /\b(acorta|recorta|shorten|trim|desplaza|slip|roll|alarga)\b/.test(s)
  ) {
    const frames = Math.round(
      Number(amount[1].replace(",", ".")) * (amount[2][0] === "s" ? 30 : 1),
    );
    return a(
      /desplaza|slip/.test(s)
        ? "slip"
        : /roll|alarga/.test(s)
          ? "roll"
          : "shorten",
      "",
      frames,
    );
  }
  const db = s.match(/(\d+)\s*db\b/);
  if (db)
    return a(
      /voz|original|micro|voice/.test(s) && !/musica|music\b/.test(s)
        ? "gain"
        : "duck",
      "",
      Number(db[1]),
    );
  if (/\b(?:color calido|calido|calida|warm)\b/.test(s))
    return a("color", "sun");
  if (/\b(?:blanco y negro|monocromo|b&w|black and white)\b/.test(s))
    return a("color", "silver");
  if (/\b(?:color natural|natural)\b/.test(s)) return a("color", "natural");
  if (/\b(?:encadenados?|transicion suave|crossfade|dissolve)\b/.test(s))
    return a("transition", "cross");
  if (/\b(?:fundidos?|negro entre actos|fade to black)\b/.test(s))
    return a("transition", "dip");
  if (/\b(?:cortes? directos?|sin transiciones|hard cuts?)\b/.test(s))
    return a("transition", "cut");
  if (/\b(?:cronologico|cronica|orden original|chronological)\b/.test(s))
    return a("arrange", input, 1);
  if (/\b(?:intimo|intima|cercano|cercana|intimate)\b/.test(s))
    return a("arrange", input, 2);
  if (/\b(?:dinamico|dinamica|festivo|energetic)\b/.test(s))
    return a("arrange", input, 3);
  const text = s
    .replace(
      /\b(?:mute music|music off|no music|without music)\b/g,
      "sin musica",
    )
    .replace(/\b(?:music on|restore music)\b/g, "con musica")
    .replace(/\b(?:voice only|only voice|original sound only)\b/g, "solo voz")
    .replace(/\b(?:mute voice|no original audio)\b/g, "sin voz")
    .replace(/\b(?:another shot|another take)\b/g, "otra toma")
    .replace(/\b(?:more movement|more energy)\b/g, "mas movimiento")
    .replace(/\b(?:hug|smile|laughter)\b/g, (x) =>
      x === "hug" ? "abrazo" : x === "smile" ? "sonrisa" : "risa",
    );
  const mix = audioRequest(text);
  if (
    !target &&
    /\b(?:empieza|termina|abre|cierra)\b/.test(text) &&
    /\b(?:abrazo|sonrisa|risas?|voz|playa|paisaje|atardecer)\b/.test(
      mix.subject,
    )
  )
    return a("arrange", text, 1);
  if (
    mix.mute ||
    mix.sound ||
    mix.muteMusic !== undefined ||
    /\b(?:otra|otro|movimiento|accion|calma|tranquil[a-o]|abrazo|sonrisa|risa)\b/.test(
      text,
    )
  )
    return a("scene", text);
  return undefined;
}
export function localPlan(raw: string, focus: number, count: number): Plan {
  const actions: Action[] = [];
  const lines = raw
    .trim()
    .split(
      /[;\n]+|\s+(?:y|and)\s+(?=(?:pon|quita|activa|cambia|acorta|mueve|agrega|encadenado|fundido|set|add|mute|move|trim)\b)/i,
    )
    .filter(Boolean);
  for (const line of lines) {
    const action = actionFor(line.trim(), focus, count);
    if (!action || actions.length === 8)
      return {
        reply:
          "No pude interpretar toda la petición. Prueba «Revisa el montaje», «Toma 2 sin música» o «Título: La primavera». Puedes separar hasta ocho cambios con punto y coma.",
        actions: [],
      };
    actions.push(action);
  }
  return { reply: "", actions };
}
