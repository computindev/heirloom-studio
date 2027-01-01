import type { Catalog, Intent } from "./schemas/contracts";
import type { Piece, Sequence } from "./arrange";
type Clip = Catalog["clips"][number];
type Span = { inFrame: number; outFrame: number };
export type Tone = typeof Intent.Type;
const overlap = (a: Span, b: Span) =>
  a.inFrame < b.outFrame && b.inFrame < a.outFrame;
export const exchangePauseFrames = 48;
export const exchangeContext = { lead: 30, tail: 27 } as const;
// A pause is part of the exchange. Join overlapping transcript / VAD evidence
// and nearby replies before deciding whether the conversation fits.
function groupSpans(events: Span[], frames: number, pause?: number) {
  const groups: Span[] = [];
  for (const e of events.sort((a, b) => a.inFrame - b.inFrame)) {
    if (e.inFrame >= e.outFrame || e.outFrame > frames) continue;
    const prev = groups.at(-1);
    if (
      prev &&
      (pause === undefined
        ? e.inFrame < prev.outFrame
        : e.inFrame - prev.outFrame <= pause)
    )
      prev.outFrame = Math.max(prev.outFrame, e.outFrame);
    else groups.push({ inFrame: e.inFrame, outFrame: e.outFrame });
  }
  return groups;
}

export function exchanges(clip: Clip) {
  if (!clip.hasAudio) return [];
  const base = groupSpans(
    [
      ...(clip.voice ?? []),
      ...(clip.transcript ?? []),
      ...(clip.reservedVoice ?? []).filter((v) => !v.bounded),
    ],
    clip.frames,
    exchangePauseFrames,
  );
  // Fresh reservations already include their detector exchanges and the
  // ASR edges. Applying a second pause allowance to these edges could
  // silence an independent reply. Older reservations keep the same rule.
  const bounded = clip.reservedVoice?.filter((v) => v.bounded);
  return bounded?.length
    ? groupSpans([...base, ...bounded], clip.frames)
    : base;
}

// Editorial choices describe the exchange, never a speaker's inner state.
// The local reader uses Spanish phrases in context. Gemini may provide an
// additional interpretation per timed line when enabled by the editor.
const directions = {
  memory: {
    label: "Recuerdo",
    weight: 5,
    score: "walzer-memory",
    tail: 30,
    reason:
      "Conserva el relato y la pausa que sigue. La música vuelve después del recuerdo.",
  },
  tender: {
    label: "Afecto",
    weight: 4,
    score: "walzer-tender",
    tail: 24,
    reason:
      "Deja que se escuchen las palabras y la respuesta, con un instante para la reacción.",
  },
  celebration: {
    label: "Celebración",
    weight: 3,
    score: "walzer-play",
    tail: 14,
    reason:
      "Mantén la energía del festejo con música baja y la voz en primer plano.",
  },
  delicate: {
    label: "Momento delicado",
    weight: 0,
    score: null,
    tail: 36,
    reason:
      "Escúchalo antes de compartir. Si lo conservas, deja la grabación sola y una pausa al final.",
  },
  routine: {
    label: "Coordinación",
    weight: -1,
    score: null,
    tail: 8,
    reason:
      "Parece una indicación práctica. Puede ceder tiempo a otro momento.",
  },
  unknown: {
    label: "Conversación",
    weight: 1,
    score: null,
    tail: 16,
    reason:
      "Sin una señal clara, se conserva el criterio de duración y pausas.",
  },
} as const;

export function interpretSpanish(raw: string, hints: Tone[] = []): Tone {
  // A provider's privacy flag applies even outside our local alphabet.
  if (hints.includes("delicate")) return "delicate";
  const t = raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!t) return "unknown";
  const has = (key: Tone) => hints.includes(key);
  if (
    /\b(?:(?:do not|don t|dont|stop) (?:record|recording|film|filming|post|share)(?: me| us| this| that| it)?|please (?:stop filming|turn (?:it|the camera) off)|keep (?:it|this|that) private)\b/.test(
      t,
    ) ||
    /\b(te extrano|te echamos de menos|me haces falta|nos hace falta|ya no esta con nosotros|me duele|tengo miedo|lo siento mucho|fallecio|murio|no (?:quiero|puedo) hablar|no (?:me )?grabes|no lo compartas)\b/.test(
      t,
    )
  )
    return "delicate";
  // A bare keyword or a negated achievement is weak evidence. Preserve
  // the existing edit instead of forcing a cheerful or intimate reading.
  if (
    /\b(?:no (?:es|fue) (?:una )?(?:alegria|fiesta)|pero (?:no|perdimos)|era (?:broma|ironia)|que (?:desastre|pena)|lo hiciste mal)\b/.test(
      t,
    )
  )
    return "unknown";
  if (
    /\b(?:no|nunca|tampoco|casi|ojala|si tan solo) (?:lo |la |te |me |nos |hemos |hubieramos |estoy |soy |muy |estamos ){0,4}(?:logramos|conseguimos|quiero|amo|ganamos|feliz|felices|orgullos[oa]|acuerdas|recuerdo)\b/.test(
      t,
    )
  )
    return "unknown";
  const memory =
    has("memory") ||
    /\b(?:cuando (?:tu )?(?:naciste|naci|nacio|eramos|eras|era|llegamos)|(?:me acuerdo|te acuerdas|se acuerdan|recuerdas) de|en aquellos (?:anos|dias|tiempos)|de (?:nino|nina|chico|chica) (?:yo |me |te |nos )?(?:iba|hacia|jugaba|venia)|la primera vez que)\b/.test(
      t,
    );
  const affection =
    has("tender") ||
    /\b(?:te (?:quiero (?:mucho|tanto|un monton)|amo|adoro)|gracias por (?:estar|venir|cuidar\w*|acompanar\w*|todo)|(?:estoy|estamos) (?:muy |tan )?orgullos[oa]s? de|que suerte (?:tenerte|tenerlos)|que bueno (?:verte|verlos)|te quiero$|^te quiero (?:mama|papa|hij[ao]|abuela|abuelo)$)\b/.test(
      t,
    );
  const joy =
    has("celebration") ||
    /\b(?:lo (?:logramos|conseguimos|lograste|hiciste)|ganamos|feliz cumpleanos|bravo|por fin (?:llegamos|salio|pudimos)|que alegria|vamos a celebrar)\b/.test(
      t,
    );
  const practical =
    /\b(?:las cajas|las llaves|el estacionamiento|la contrasena|la direccion)\b/.test(
      t,
    );
  if (
    memory &&
    practical &&
    !/\b(?:naciste|naci|nacio|infancia|abuelo|abuela|de nin[oa])\b/.test(t)
  )
    return "unknown";
  if (memory) return "memory";
  if (affection) return "tender";
  if (joy) return "celebration";
  if (
    has("routine") ||
    /\b(?:donde (?:dejamos|pongo|pusiste|estan) (?:las cajas|las llaves|el bolso|esto|las bolsas)|(?:pasa|trae|mueve|pon)(?:me)? (?:la caja|las cajas|el vaso|la mesa|las bolsas)|(?:abre|cierra) la puerta|a que hora (?:salimos|llegamos))\b/.test(
      t,
    )
  )
    return "routine";
  return "unknown";
}
// Interpret contiguous text only. An omitted line may have changed the
// sense of the entire exchange. An explicit privacy request still wins.
export function interpretLines(lines: NonNullable<Clip["transcript"]>): Tone {
  const groups: Array<Array<(typeof lines)[number]>> = [];
  for (const line of lines) {
    if (
      !groups.length ||
      line.omissionBefore ||
      groups.at(-1)?.at(-1)?.omissionAfter
    )
      groups.push([]);
    groups.at(-1)!.push(line);
  }
  const tones = groups.map((group) =>
    interpretSpanish(
      group.map((t) => t.text.trim()).join(" "),
      group.map((t) => t.intent ?? "unknown"),
    ),
  );
  if (tones.includes("delicate")) return "delicate";
  return tones.length === 1 &&
    !lines[0].omissionBefore &&
    !lines.at(-1)?.omissionAfter
    ? tones[0]
    : "unknown";
}

export function quoteText(line: NonNullable<Clip["transcript"]>[number]) {
  const words = line.text.trim();
  if (!words) return "";
  return (
    (line.omissionBefore ? "… " : "") + words + (line.omissionAfter ? " …" : "")
  );
}

export function reading(clip: Clip, window: Span) {
  if (clip.hasAudio && clip.reservedVoice?.some((v) => overlap(v, window)))
    return {
      ...directions.delicate,
      label: "Voz reservada",
      tone: "delicate" as const,
      reason:
        "Se ha omitido el texto de esta voz. Escúchala antes de activarla.",
      quote: "",
      inFrame: window.inFrame,
      outFrame: window.outFrame,
    };
  const lines = clip.transcript?.filter((t) => overlap(t, window)) ?? [];
  if (!clip.hasAudio || !lines.length) return;
  const tone = interpretLines(lines);
  // Older transcripts may lack intent annotations. A request for privacy
  // still vetoes automatic use, even outside story discovery.
  if (tone !== "delicate" && !lines.some((t) => t.intent !== undefined)) return;
  const quote = tone === "delicate" ? "" : lines.map(quoteText).join(" ");
  return {
    ...directions[tone],
    tone,
    quote,
    inFrame: window.inFrame,
    outFrame: window.outFrame,
  };
}

export function sensitiveAudio(clip: Clip, window: Span) {
  if (clip.reservedVoice?.some((range) => overlap(range, window))) return true;
  const lines = (clip.transcript ?? []).filter((line) => overlap(line, window));
  return interpretLines(lines) === "delicate";
}

// A matching stage direction supports the whole transcript interval. Its
// timing does not locate the laugh more precisely within that interval.
export function laughterEvents(clip: Clip): Span[] {
  if (!clip.hasAudio || clip.photo) return [];
  const annotations = (clip.transcript ?? []).filter(({ text }) =>
    Array.from(
      text.matchAll(
        /(?<![\p{L}\p{N}_([])(?:\(([^()[\]]+)\)|\[([^()[\]]+)\])(?![\p{L}\p{N}_\])])/gu,
      ),
      (match) =>
        (match[1] ?? match[2]).normalize("NFD").replace(/\p{M}/gu, "").trim(),
    ).some((cue) =>
      /^(?:laughs?|laughing|laughter|risas?|riendo|(?:se\s+)?rien?|carcajadas?)$/i.test(
        cue,
      ),
    ),
  );
  const candidates = [...(clip.laughter ?? []), ...annotations];
  if (!candidates.length) return [];
  const withheld = [
    ...(clip.reservedVoice ?? []),
    ...exchanges(clip).filter((window) => sensitiveAudio(clip, window)),
  ];
  const events = new Map<string, Span>();
  for (const { inFrame, outFrame } of candidates) {
    const event = { inFrame, outFrame };
    if (
      Number.isSafeInteger(inFrame) &&
      Number.isSafeInteger(outFrame) &&
      inFrame >= 0 &&
      inFrame < outFrame &&
      outFrame <= clip.frames &&
      !withheld.some((range) => overlap(range, event))
    )
      events.set(`${inFrame}:${outFrame}`, event);
  }
  return [...events.values()].sort((a, b) => a.inFrame - b.inFrame);
}

export function hasCompleteLaughter(clip: Clip | undefined, window: Span) {
  if (!clip) return false;
  const events = laughterEvents(clip).filter((event) => overlap(event, window));
  return (
    events.length > 0 &&
    events.every(
      (event) =>
        window.inFrame <= event.inFrame && event.outFrame <= window.outFrame,
    ) &&
    canUseOriginalAudio(clip, window)
  );
}

// Scene replacements and suggestions must not open an unrelated microphone
// on a partial exchange or a sensitive passage. Explicit manual controls remain
// available after the editor has listened to the source.
export function canUseOriginalAudio(clip: Clip | undefined, window: Span) {
  return (
    !!clip?.hasAudio &&
    !clip.reservedVoice?.some((range) => overlap(range, window)) &&
    exchanges(clip).every(
      (e) =>
        !overlap(e, window) ||
        (window.inFrame <= e.inFrame &&
          e.outFrame <= window.outFrame &&
          !sensitiveAudio(clip, e)),
    )
  );
}
export const highlights = (clip: Clip) =>
  exchanges(clip)
    .flatMap((e) => {
      const cue = reading(clip, e);
      return cue ? [cue] : [];
    })
    .sort((a, b) => b.weight - a.weight || a.inFrame - b.inFrame);
// An exchange may span technical cuts. Check that the whole source interval
// is present, in order, with the microphone on in every contributing piece.
export function completeAudioAt(
  cuts: readonly Piece[],
  clipId: string,
  cue: Span,
) {
  return completeSourceAt(cuts, clipId, cue, (cut) => cut.keepOriginalAudio);
}
export function completeSourceAt(
  cuts: readonly Piece[],
  clipId: string,
  cue: Span,
  matches: (cut: Piece) => boolean,
) {
  const at = cuts.findIndex(
    (x) =>
      x.clipId === clipId &&
      x.inFrame <= cue.inFrame &&
      x.outFrame > cue.inFrame,
  );
  if (at < 0) return -1;
  let end = cuts[at].inFrame;
  for (let i = at; i < cuts.length && end < cue.outFrame; i++) {
    const cut = cuts[i];
    if (cut.clipId !== clipId || cut.inFrame !== end || !matches(cut))
      return -1;
    end = cut.outFrame;
  }
  return end >= cue.outFrame ? at : -1;
}
export function audibleHighlights(acts: Sequence, cat: Catalog) {
  const cuts = acts.flat();
  const result = [];
  for (const c of cat.clips) {
    for (const cue of highlights(c)) {
      const at = completeAudioAt(cuts, c.clipId, cue);
      if (at >= 0) result.push({ ...cue, at });
    }
  }
  return result.sort((a, b) => b.weight - a.weight || a.at - b.at);
}
export function suggestedScore(acts: Sequence, cat: Catalog) {
  const kept = audibleHighlights(acts, cat);
  if (kept.some((x) => x.tone === "delicate")) return;
  return kept.find((x) => x.score)?.score;
}

// Even if every other shot could shrink to its legal minimum, a longer
// exchange would never fit. The final phrasing pass checks actual handles.
export function candidate(clip: Clip, total: number, count: number) {
  const available = total - 15 * (count - 1);
  return highlights(clip).find(
    (cue) => cue.outFrame - cue.inFrame <= available,
  );
}
