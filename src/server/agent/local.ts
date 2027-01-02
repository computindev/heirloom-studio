import { cueTime, sourceTime } from "../../clip-search";
import type { Action, Operation, Plan } from "../../agent/types";
import { keepLaughterRequest } from "../../arrange";

export const normalize = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();

const caption =
  /^(?:(?:pon|usa|agrega|escribe|abre con|cierra con|set|add)\s+)?(?:(?:el|un|los|the)\s+)?(t[ií]tulo|cr[eé]ditos?|title|credits?)\b\s*:?\s*(.*)$/iu;
const quoted = /^(?:"([^"]+)"|“([^”]+)”|«([^»]+)»|'([^']+)')\s*[.?!]?$/u;

// Quotes protect punctuation and command words in titles. An unquoted title
// is literal through the end of the line or the next semicolon.
function clauses(raw: string) {
  const parts: { input: string; reset: boolean }[] = [];
  let from = 0,
    reset = true;
  const separators =
    /"[^"]*"|“[^”]*”|«[^»]*»|(?<!\w)'[^']*'|blanco y negro|black and white|[;\n]|[,.!?](?=\s|$)|\s+(?:y|and|then|luego)\s+/giu;
  for (const m of raw.matchAll(separators)) {
    if (/^["“«']|^(?:blanco|black) /i.test(m[0])) continue;
    const input = raw.slice(from, m.index).trim();
    const line = /[;\n]/.test(m[0]);
    const title = caption.exec(input);
    if (!line && title && !quoted.test(title[2])) continue;
    if (input) parts.push({ input, reset });
    from = m.index + m[0].length;
    if (line || /[.!?]/.test(m[0])) reset = true;
    else if (input) reset = false;
  }
  const input = raw.slice(from).trim();
  if (input) parts.push({ input, reset });
  return parts;
}

const events: Record<string, string> = {
  hug: "abrazo",
  abrazo: "abrazo",
  smile: "sonrisa",
  sonrisa: "sonrisa",
  laugh: "risa",
  laughter: "risa",
  risa: "risa",
  risas: "risa",
  voice: "voz",
  voz: "voz",
  beach: "playa",
  playa: "playa",
  landscape: "paisaje",
  paisaje: "paisaje",
  sunset: "atardecer",
  atardecer: "atardecer",
};

export function edgeRequest(input: string) {
  const match = normalize(input).match(
    /^(empieza|comienza|abre|apertura|inicio|termina|acaba|cierra|cierre|final|end|finish|close|start|open|begin)\s+(?:(?:con|en|with|on)\s+)?(?:(?:el|la|las|un|una|the|a|an)\s+)?([a-z]+)[.!?]?$/,
  );
  if (!match || !Object.hasOwn(events, match[2])) return;
  return {
    first: /^(empieza|comienza|abre|apertura|inicio|start|open|begin)$/.test(
      match[1],
    ),
    kind: events[match[2]],
  };
}

// Keeping the selected voice is a mix change. Searching for a different
// recording that happens to contain speech is a separate editorial request.
const scenes: [RegExp, string][] = [
  [
    /^(?:sin voz ni musica|sin musica ni voz|mute (?:the )?shot)$/,
    "sin voz ni musica",
  ],
  [
    /^(?:sin|quita|apaga|retira|silencia|mute|remove|drop|no|without|turn off) (?:la |the )?(?:musica|music)$/,
    "sin musica",
  ],
  [/^music off$/, "sin musica"],
  [
    /^(?:(?:con|activa|pon|recupera|devuelve|restore|keep|unmute|turn on) (?:la |the )?(?:musica|music)|music on)$/,
    "con musica",
  ],
  [
    /^(?:(?:sin|quita|apaga|retira|silencia|mute|remove|drop|no|without) (?:(?:el|la|las|su|the|her|his|their) )?(?:voz|voces|dialogo|audio(?: original)?|sonido(?: original)?|voice|(?:original )?(?:audio|sound))|silencia)$/,
    "sin voz",
  ],
  [
    /^(?:con|conserva|manten|deja|activa|recupera|keep|preserve|restore|unmute|turn on) (?:(?:el|la|las|su|sus|the|her|his|their) )?(?:voz|voces|audio(?: original)?|sonido(?: original)?|dialogo|voice|(?:original )?(?:audio|sound))$/,
    "con audio",
  ],
  [
    /^(?:(?:solo|solo deja|deja solo|only) (?:la |su |her |the )?(?:voz|voice|audio original|sonido original|original sound)|(?:voice|original sound) only)$/,
    "solo voz",
  ],
  [
    /^(?:(?:solo|deja solo|only) (?:la |the )?(?:musica|music)|music only)$/,
    "solo musica",
  ],
  [
    /^(?:(?:busca )?(?:otra(?: toma)?|otro plano)|cambia (?:la )?(?:toma|escena)|(?:find )?another (?:shot|take))$/,
    "otra toma",
  ],
  [
    /^(?:(?:otra toma con )?(?:mas )?(?:movimiento|accion|energia)|more (?:movement|energy))$/,
    "mas movimiento",
  ],
  [/^(?:(?:mas )?(?:calma|tranquil[ao])|calmer|more calm)$/, "mas calma"],
];

const shotRef =
  /\b(?:(?:en|de|para|on|in|for|of) )?(?:(?:la|el|the) )?(?:(?:toma|plano|corte|escena|shot|cut|scene)\s*(?:numero |number |#\s*)?(\d+|uno|dos|tres|one|two|three)\b(?![.,]\d)|(primer[ao]?|segund[ao]|tercer[ao]?|ultim[ao]|first|second|third|last) (?:toma|plano|corte|escena|shot|cut|scene)\b)/;

function position(word: string, count: number) {
  if (/^(?:ultim[ao]|last|final|end)$/.test(word)) return count;
  if (/^(?:primer[ao]?|uno|one|first|inicio|principio|start)$/.test(word))
    return 1;
  if (/^(?:segund[ao]|dos|two|second)$/.test(word)) return 2;
  if (/^(?:tercer[ao]?|tres|three|third)$/.test(word)) return 3;
  return Number(word.replace("#", ""));
}

function actionFor(
  input: string,
  focus: number,
  count: number,
): Action | undefined {
  let shot = focus;
  const a = (op: Operation, text = "", amount = 0): Action => ({
    op,
    shot,
    text,
    amount,
  });
  const title = caption.exec(input);
  if (title) {
    const literal = title[2].trim();
    const match = quoted.exec(literal);
    const text = match ? match.slice(1).find(Boolean) : literal;
    if (!text?.trim() || (!match && /^["“«']/.test(literal))) return;
    return a(/^cr/i.test(title[1]) ? "credit" : "title", text);
  }
  const s = normalize(input).replace(/[¿¡]/g, "").replace(/\s+/g, " ").trim();
  if (
    /^(?:(?:make |prepare )?a version for (?:the|my|our) grandparents|(?:haz |prepara )?una version para (?:los|mis|nuestros) abuelos)$/.test(
      s,
    )
  )
    return a("grandparents");
  if (
    /^(?:quita|borra|elimina|sin|remove|clear) (?:el |los |the )?(?:titulo|creditos?|title|credits?)$/.test(
      s,
    )
  )
    return a(/credit/.test(s) ? "credit" : "title");
  if (
    /^(?:estado|status|duracion|cuanto dura|cuantas tomas|progreso|how long|duration)(?: (?:el montaje|la pelicula|is it|is the film))?$/.test(
      s,
    )
  )
    return a("status");
  if (
    /^(?:revisa|revisar|analiza|review|sugiere|check|que mejorarias|que me sugieres|sugerencias?)(?: (?:el montaje|la pelicula|mis cortes|the cut|the edit|the film|el video))?$/.test(
      s,
    )
  )
    return a("review");
  if (
    /^(?:(?:un |haz (?:el |un )?|quiero un )?(?:final|cierre) mas (?:tranquilo|suave|discreto)|(?:make (?:the )?ending quieter|(?:a )?quieter ending|quiet ending))$/.test(
      s,
    )
  )
    return a("ending", "", 1);
  if (
    /^(?:manten|mantener|deja) (?:la musica baja|el piano bajo) (?:al pasar a las fotos|en la (?:ultima foto|foto final))$/.test(
      s,
    ) ||
    /^keep (?:the )?(?:music|piano) (?:low|quiet) (?:on|over|for|during) (?:the )?(?:last|final) photos?$/.test(
      s,
    )
  )
    return a("ending", "foto", 1);
  if (
    /^(?:(?:recupera|restaura) la musica del final|restore (?:the )?ending music)$/.test(
      s,
    )
  )
    return a("ending", "", 0);
  if (
    /^(?:suavizar? la vuelta de la musica|(?:deja )?que (?:el piano|la musica) vuelva poco a poco(?: despues de cada pausa)?)$/.test(
      s,
    ) ||
    /^(?:ease the (?:music|piano) back in|let the (?:music|piano) come back gently)(?: after each pause)?$/.test(
      s,
    )
  )
    return a("quietReturn", "", 1);
  if (
    /^(?:recupera la entrada habitual de la musica|restore the usual music return)$/.test(
      s,
    )
  )
    return a("quietReturn", "", 0);
  if (
    /^(?:suavizar? la musica entre las tomas|smooth the music between shots)$/.test(
      s,
    )
  )
    return a("musicBridge", "", 1);
  if (
    /^(?:recupera la musica habitual entre las tomas|restore the usual music between shots)$/.test(
      s,
    )
  )
    return a("musicBridge", "", 0);
  if (
    /^(?:remove (?:the )?(?:repetitive|repeated|duplicate) shots|(?:quita|elimina|retira) (?:las (?:tomas|escenas)|los planos) (?:repetitiv[ao]s|repetid[ao]s|duplicad[ao]s|que se repiten))$/.test(
      s,
    )
  )
    return a("deduplicate");
  if (
    /^(?:make (?:a shorter version|the film shorter)|(?:haz|crea|prepara) una version mas (?:corta|breve)|hazla mas (?:corta|breve)|acorta (?:la pelicula|el montaje))(?: without losing (?:the )?important moments| sin perder (?:los )?momentos importantes)?$/.test(
      s,
    )
  )
    return a("shorterFilm");
  const fix = s.match(
    /^(?:mejora|corrige|aplica (?:la )?sugerencia|fix|apply suggestion)(?: #?(\d+))?$/,
  );
  if (fix) return a("fix", "", Number(fix[1] ?? 1));

  const target = shotRef.exec(s);
  if (target) shot = position(target[1] ?? target[2], count);
  const text = s
    .replace(shotRef, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^:\s*/, "");
  if (
    /^(?:(?:keep|preserve) the original voice while showing (?:the )?(?:photos|photographs)|(?:conserva|manten) la voz original mientras (?:muestras|se muestran|se ven) (?:las )?(?:fotos|fotografias))$/.test(
      text,
    )
  )
    return a("cutaway", "voz");
  const selected =
    /(?:\b(?:de |en )?(?:esta|la) toma seleccionada|\bde esta toma|\b(?:of |in )?(?:the selected shot|this shot))\b/;
  const levelText = text.replace(selected, "").replace(/\s+/g, " ").trim();
  const level =
    levelText.match(
      /^(?:baja(?:le)?|reduce|atenua|lower|soften) (?:el |la |the )?(?:sonido original|audio original|reaccion|multitud|ruido del publico|crowd|reaction|original audio|original sound) (?:en |by )?[-−]?(\d+)\s*db$/,
    ) ??
    levelText.match(
      /^(?:baja(?:le)?|reduce|atenua) [-−]?(\d+)\s*db (?:el |al |a la |la )?(?:sonido original|audio original|ruido del publico|reaccion|multitud)$/,
    );
  // Keep unscoped microphone commands compatible with the film-wide control.
  if (
    level &&
    (target ||
      selected.test(text) ||
      /crowd|reaction|reaccion|multitud|ruido del publico/.test(text))
  )
    return a("shotGain", "", Number(level[1]));
  if (
    /^(?:restore (?:the )?original level|restaura (?:el )?nivel original)$/.test(
      levelText,
    )
  )
    return a("shotGain");
  if (keepLaughterRequest(text)) return a("scene", "conserva la risa original");
  if (
    /^(?:(?:conserva|manten|guarda|keep|preserve) )?(?:(?:la|su|the|their|her|his) )?(?:voz original|original voice)$/.test(
      text,
    )
  )
    return a("scene", "con audio");
  if (
    /^(?:muestra|pon|agrega|anade|incluye|show|add|include) (?:(?:una|a) )?(?:foto(?:grafia)?|photo(?:graph)?)(?: (?:sobre (?:la |su )?voz|over (?:the |her |his )?voice))?$/.test(
      text,
    )
  )
    return a("cutaway");
  if (
    /^(?:retira|quita|elimina|remove) (?:(?:la|the) )?(?:foto(?:grafia)?|photo(?:graph)?)$/.test(
      target ? text.replace(/ from$/, "") : text,
    )
  )
    return a("cutaway", "quitar");
  if (
    !target &&
    /^(?:(?:incluye|incluye algunas|pon|agrega|anade|usa|include|add|use) )?(?:mas (?:fotos|fotografias)|more (?:photos|photographs|pictures))$/.test(
      s,
    )
  )
    return a("photos");
  if (
    !target &&
    /^(?:(?:hazl[ao]|haz (?:que sea|el montaje)|make (?:it|this|the film)) )?(?:mas intim[ao]|more intimate)$/.test(
      s,
    )
  )
    return a("intimate");
  const numbered = text.match(
    /^(?:pon|muestra|usa|elige|show|use|choose) (?:la |the )?(?:foto(?:grafia)?|photo(?:graph)?|picture) (?:c|#)?(\d+)$/,
  );
  if (numbered) return a("cutaway", "foto", Number(numbered[1]));
  if (
    !target &&
    /^(?:anade fotos al ritmo del album|agrega fotos a la secuencia|anade fotos a la secuencia|add (?:photos|pictures) to the sequence)$/.test(
      s,
    )
  )
    return a("photos", "serie");
  if (target && text === "hold") return a("hold");
  const destination = text.match(
    /^(?:mueve|pasa|move) (?:al? |to )?(?:la |the )?(?:(?:posicion|position|toma|shot) )?(inicio|principio|final|start|end|first|last|uno|dos|tres|one|two|three|#?\d+)$/,
  );
  if (destination && target)
    return a("move", "", position(destination[1], count));
  if (
    /^(?:deja respirar(?: a)?(?: (?:la|esta) (?:escena|toma))?|dale (?:aire|tiempo)(?: a)?(?: (?:la|esta) (?:escena|toma))?|let(?: (?:it|(?:this|the) (?:shot|scene)))? breathe|hold (?:this|the) shot)$/.test(
      text,
    )
  )
    return a("hold");
  const trim = text.match(
    /^(acorta|recorta|shorten|trim|desplaza|slip|roll|alarga|extiende|extend) (?:by |en )?([+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+))\s*(s(?:egundos?|econds?|ecs?)?|f(?:rames?|otogramas?)?)$/,
  );
  if (trim) {
    const value = Number(trim[2].replace(",", "."));
    const frames =
      trim[3][0] === "s"
        ? Math.sign(value) * Math.round(Math.abs(value) * 30)
        : value;
    if (
      !Number.isSafeInteger(frames) ||
      !frames ||
      (frames < 0 && !/desplaza|slip|roll/.test(trim[1]))
    )
      return;
    return a(
      /desplaza|slip/.test(trim[1])
        ? "slip"
        : /alarga|extiende|extend/.test(trim[1])
          ? "hold"
          : /roll/.test(trim[1])
            ? "roll"
            : "shorten",
      "",
      frames,
    );
  }
  for (const [pattern, scene] of scenes)
    if (pattern.test(text)) return a("scene", scene);
  const event = text.match(
    /^(?:(?:busca|elige|pon|find|use) )?(?:(?:un|una|la|el|a|the) )?(abrazo|sonrisa|risas?|hug|smile|laugh|laughter)$/,
  );
  if (event) return a("scene", events[event[1]]);
  if (target) return; // No global operation can silently ignore a shot number.
  if (
    /^(?:(?:give me|show me|propose) a completely different interpretation|(?:dame|muestrame|propon(?:me)?|quiero) una interpretacion completamente (?:distinta|diferente))$/.test(
      s,
    )
  )
    return a("alternate");

  const db = s.match(
    /^(?:(?:baja|reduce|atenua|lower|duck) )?(?:el |la |the )?(voz|audio original|sonido original|microfono|voice|original audio|original sound|music|musica) (?:by |en )?[-−]?(\d+)\s*db(?: bajo la voz| under (?:the )?voice)?$/,
  );
  if (db) return a(/^music/.test(db[1]) ? "duck" : "gain", "", Number(db[2]));
  const look = s.replace(
    /^(?:pon|usa|aplica|agrega|hazlo|set|use|add|make it) (?:un |una |el |a |the )?/,
    "",
  );
  // These requests describe the whole image. Keep a warmer voice, a single
  // scene or a particular sound out of the film-wide color control.
  if (
    /^(?:(?:color |tono )?calid[oa]|warm(?: color)?)$/.test(look) ||
    /^dale (?:mas )?calidez (?:a la pelicula|al (?:montaje|video))$/.test(s) ||
    /^haz(?:l[ao]| la pelicula| el (?:video|montaje)) mas calid[oa]$/.test(s) ||
    /^(?:make (?:it|the (?:film|movie|video)) warmer|warm up the (?:colou?rs|film|video))$/.test(
      s,
    )
  )
    return a("color", "sun");
  if (/^(?:blanco y negro|monocromo|b&w|black and white)$/.test(look))
    return a("color", "silver");
  if (/^(?:color natural|natural(?: color)?)$/.test(look))
    return a("color", "natural");
  if (
    /^(?:encadenados?(?: suaves?)?|transicion suave|crossfade|dissolve)$/.test(
      look,
    )
  )
    return a("transition", "cross");
  if (/^(?:fundidos?(?: a negro)?|negro entre actos|fade to black)$/.test(look))
    return a("transition", "dip");
  if (
    /^(?:cortes? directos?|sin transiciones|sin fundidos?|hard cuts?|no transitions)$/.test(
      look,
    )
  )
    return a("transition", "cut");

  const edge = edgeRequest(s);
  if (edge)
    return a(
      "arrange",
      (edge.first ? "empieza con " : "termina con ") + edge.kind,
      1,
    );
  const style = look.replace(/^(?:montaje |estilo |make it )/, "");
  if (/^(?:cronologico|cronica|orden original|chronological)$/.test(style))
    return a("arrange", "", 1);
  if (/^(?:intimo|intima|cercano|cercana|intimate)$/.test(style))
    return a("arrange", "", 2);
  if (/^(?:dinamico|dinamica|festivo|energetic|dynamic)$/.test(style))
    return a("arrange", "", 3);
}

export const shotOps: readonly Operation[] = [
  "shotGain",
  "scene",
  "move",
  "shorten",
  "slip",
  "roll",
  "hold",
  "photos",
  "cutaway",
  "replacePhoto",
];
export const returnScope =
  "La vuelta suave se aplica a todas las pausas de música. Para probarla en toda la película, pide «Suaviza la vuelta de la música».";
export const reviewMovement =
  "Pide primero el movimiento. Después elige una toma en el nuevo orden.";

export const windScope =
  "Para comparar la grabación completa, pide solo «Reduce el viento» o «Deja el sonido original sin filtro». Pide los demás cambios en otro mensaje.";

export const photoScope =
  "Indica una sola foto y una toma, por ejemplo «Cambia la foto de la toma 3 por la foto 4» o «Termina con la foto 4». Pide los demás cambios en otro mensaje.";

function numberedReplacement(input: string, count: number): Action | undefined {
  const s = normalize(input).replace(/\s+/g, " ");
  const swap =
    /^(?:cambia|sustituye|reemplaza) la foto de la toma (\d+) por (?:la )?foto (?:c|#)?(\d+)$/.exec(
      s,
    ) ??
    /^(?:replace|change|swap) (?:the )?photo (?:in|of) shot (\d+) (?:with|for|to) (?:the )?photo (?:c|#)?(\d+)$/.exec(
      s,
    );
  const end =
    /^(?:(?:termina|cierra|acaba) con (?:la )?foto|(?:end|finish|close) (?:with|on) (?:the )?photo) (?:c|#)?(\d+)$/.exec(
      s,
    );
  if (swap || end)
    return {
      op: "replacePhoto",
      shot: swap ? Number(swap[1]) : count,
      amount: Number(swap?.[2] ?? end![1]),
      text: "",
    };
}

export function localPlan(raw: string, focus: number, count: number): Plan {
  const normalized = normalize(raw).replace(/\s+/g, " ");
  const windOn =
    /^(?:(?:reduce|baja) el (?:ruido del )?viento|menos viento|reduce (?:the )?wind(?: noise)?)[.!]?$/.test(
      normalized,
    );
  const windOff =
    /^(?:deja el sonido original sin filtro|quita el filtro de viento|(?:leave|keep) (?:the )?original (?:sound|audio) unfiltered)[.!]?$/.test(
      normalized,
    );
  if (windOn || windOff)
    return {
      reply: "",
      actions: [
        { op: "reduceWind", shot: focus, amount: windOn ? 1 : 0, text: "" },
      ],
    };
  const parts = clauses(raw.trim());
  for (const { input } of parts) {
    const replacement = numberedReplacement(input, count);
    if (replacement)
      return parts.length === 1 &&
        replacement.shot > 0 &&
        replacement.amount > 0
        ? { reply: "", actions: [replacement] }
        : { reply: photoScope, actions: [] };
    if (
      /^(?:(?:cambia|sustituye|reemplaza|replace|change|swap) (?:la |the )?(?:foto|photo)\b|(?:end|finish|close|termina|acaba|cierra) (?:on|with|con) (?:la |the )?(?:foto|photo)\b)/.test(
        normalize(input),
      )
    )
      return { reply: photoScope, actions: [] };
  }
  if (
    parts.some(
      ({ input }) =>
        !caption.test(input) &&
        /\b(?:viento|wind|sin filtro|unfiltered)\b/.test(normalize(input)),
    )
  )
    return { reply: windScope, actions: [] };
  // Require an absolute, unambiguous source time and a standalone request.
  // A timestamp in a question, caption or instruction about one shot must
  // never move an entire film.
  const passage = normalize(raw).match(
    /^(?:(?:empieza|inicia|comienza) la grabacion en|start the recording at) (\d+:\d{2}(?:[.,]\d{1,3})?|\d+(?:[.,]\d{1,3})?\s*(?:s|segundos?|seconds?))[.!]?$/,
  );
  if (passage) {
    const start = sourceTime(
      passage[1].replace(/\s*(?:s|segundos?|seconds?)$/, ""),
    );
    if (start === undefined)
      return {
        actions: [],
        reply: "Comprueba el inicio, por ejemplo 1:09,40.",
      };
    return {
      reply: "",
      actions: [
        { op: "passage", shot: focus, amount: 0, text: cueTime(start) },
      ],
    };
  }
  if (
    /^(?:make (?:a|the) shorter,? (?:and )?less repetitive (?:version|film)|(?:haz|crea|prepara) una version mas (?:corta|breve) y menos repetitiva)[.!]?$/.test(
      normalize(raw),
    )
  )
    return {
      reply: "",
      actions: [
        { op: "deduplicate", shot: focus, amount: 0, text: "" },
        { op: "shorterFilm", shot: focus, amount: 0, text: "" },
      ],
    };
  const actions: Action[] = [];
  let selected = focus;
  let linked = false,
    moved = false;
  for (const { input, reset } of parts) {
    if (reset) {
      selected = focus;
      linked = false;
    }
    const eventScoped = normalize(input).match(
      /^(.+) (?:despues de (?:la risa|la voz)|after (?:the laugh|speech))$/,
    );
    if (
      eventScoped &&
      actionFor(eventScoped[1], selected, count)?.op === "quietReturn"
    )
      return { actions: [], reply: returnScope };
    const action = actionFor(input, selected, count);
    if (!action || actions.length === 8)
      return {
        reply:
          "No pude interpretar toda la petición. Prueba «Revisa el montaje», «Toma 2 sin música» o «Título: La primavera». Puedes separar hasta ocho cambios con punto y coma.",
        actions: [],
      };
    // A recording named earlier in this sentence remains the target.
    // Standalone gain requests still apply to the full soundtrack.
    if (linked && action.op === "gain") action.op = "shotGain";
    if (shotOps.includes(action.op)) {
      if (moved && !linked && !shotRef.test(normalize(input)))
        return { reply: reviewMovement, actions: [] };
      // Adding photographs uses the focus as a preference for placement.
      // It does not select a recording or change the scope of the mix.
      if (action.op !== "photos") linked = true;
      if (action.op === "move") moved = true;
    }
    if (action.op === "move") selected = action.amount;
    else selected = action.shot;
    actions.push(action);
  }
  // The recording a person explicitly names is the first one to illustrate.
  // Moving a shot or trimming it remains strictly order-sensitive.
  if (
    actions.some((a) => a.op === "photos") &&
    actions.every(
      (a) =>
        a.op === "photos" ||
        a.op === "intimate" ||
        a.op === "gain" ||
        a.op === "duck" ||
        a.op === "shotGain" ||
        (a.op === "scene" && a.text === "con audio"),
    )
  ) {
    const voice = actions.find((a) => a.op === "scene");
    return {
      reply: "",
      actions: [
        ...actions.filter((a) => a.op !== "photos"),
        ...actions
          .filter((a) => a.op === "photos")
          .map((a) => ({ ...a, shot: voice?.shot ?? a.shot })),
      ],
    };
  }
  return { reply: "", actions };
}
