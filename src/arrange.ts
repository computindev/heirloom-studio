import { pausedSource, restoreScore } from "./mix";
import { archivalSilence } from "./archival-silence";
import {
  candidate,
  completeAudioAt,
  exchanges,
  canUseOriginalAudio,
  laughterEvents,
} from "./dialogue";
import { phrase } from "./phrasing";
import { paceWeights, shotLength } from "./pacing";
import { planningClips } from "./photo-time";
import { momentAt, validMoment } from "./kept-moment";
import type { Catalog, Edl, KeptMoment } from "./schemas/contracts";
import type { Project } from "./schemas/commands";

type Clip = Catalog["clips"][number];
export type Piece = Pick<
  Edl["acts"][number][number],
  | "clipId"
  | "inFrame"
  | "outFrame"
  | "keepOriginalAudio"
  | "originalReduction"
  | "muteMusic"
  | "musicPause"
  | "closingSound"
  | "cutawayPhotoId"
>;
export type Sequence = Piece[][];
export const recipes = [
  {
    name: "Recuerdos",
    detail: "Una historia en orden, con un final tranquilo.",
    frames: 74,
  },
  {
    name: "Cerca",
    detail: "Más tiempo para gestos, miradas y voces.",
    frames: 100,
  },
  {
    name: "En movimiento",
    detail: "Acción y cortes breves al ritmo de la música.",
    frames: 42,
  },
];
const plain = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
// Separate mix instructions from the subject before searching for events.
// In particular, “sin voz” must never be interpreted as a request for speech.
export function audioRequest(raw: string) {
  const text = plain(raw).trim();
  const noMic =
    /\b(?:sin|quita|apaga|retira|silencia) (?:(?:el|la|las) )?(?:audio|sonido|voz|voces|dialogos?|conversacion(?:es)?)\b/;
  const micOnly =
    /\bsolo (?:las? )?(?:voces|voz|audio original|sonido original)\b/;
  const musicOnly = /\bsolo (?:la )?musica\b/.test(text);
  const mute = noMic.test(text) || musicOnly || text === "silencia";
  const sound =
    micOnly.test(text) ||
    /manten.*audio|con audio|con sonido|conserva.*audio|sonido ambiente/.test(
      text,
    );
  const pause =
    micOnly.test(text) ||
    /(?:sin|quita|retira|apaga|silencia) (?:la )?musica/.test(text);
  const resume =
    musicOnly ||
    /con (?:la )?musica|(?:vuelve|devuelve|recupera|activa|pon).*musica/.test(
      text,
    );
  return {
    subject: text.replace(noMic, "").replace(micOnly, ""),
    mute,
    sound,
    muteMusic: pause ? true : resume ? false : undefined,
  };
}
export const laughterRequest =
  /\b(?:risas?|riendo|reir|carcajadas?|laugh(?:s|ing|ter)?)\b/;
export function keepLaughterRequest(input: string) {
  return /^(?:(?:conserva|manten|guarda|deja) (?:(?:la|las|su|sus) )?risas?(?: original(?:es)?)?|(?:keep|preserve|retain) (?:(?:the|her|his|their|my|our) )?(?:original )?(?:laughs?|laughter))$/u.test(
    plain(input)
      .trim()
      .replace(/[.!?]$/, ""),
  );
}

export const eventList = (c: Clip) => [
  ...(c.moments ?? []),
  ...laughterEvents(c).map((x) => ({ ...x, kind: "risa" })),
  ...exchanges(c).map((x) => ({
    ...x,
    kind: "voz",
  })),
];
const cues: [RegExp, string][] = [
  [/sonri/, "sonrisa"],
  [/abraz/, "abrazo"],
  [laughterRequest, "risa"],
  [/habl|convers|voc(?:es)?|voz/, "voz"],
  [/paisaje|panoram/, "paisaje"],
  [/playa/, "playa"],
  [/atardecer|puesta de sol/, "atardecer"],
  [/familia/, "familia"],
  [/ninos?|ninas?/, "nino"],
  [/jueg|jugando/, "juego"],
  [/fotos?|fotograf/, "foto"],
];
function matches(c: Clip, word: string) {
  if (word === "foto") return c.photo;
  if (["abrazo", "risa", "voz", "sonrisa"].includes(word))
    return eventList(c).some((x) => x.kind === word);
  const desc = plain(c.description);
  return word === "atardecer"
    ? /atardecer|puesta de sol/.test(desc)
    : word === "nino"
      ? /nin[ao]/.test(desc)
      : word === "juego"
        ? /jueg|jugando/.test(desc)
        : desc.includes(word);
}
function brief(text: string) {
  const roles: string[][] = [[], [], []];
  let act = 1;
  for (const part of plain(text).split(
    /(?=\b(?:empie|comien|arran|abre|inicio|apertura|luego|medio|despues|mas |termin|cierra|cierre|acaba|final))|[,.;]/,
  )) {
    if (/^(empie|comien|arran|abre|inicio|apertura)/.test(part)) act = 0;
    if (/^(luego|medio|despues|mas )/.test(part)) act = 1;
    if (/^(termin|cierra|cierre|acaba|final)/.test(part)) act = 2;
    for (const [re, key] of cues) if (re.test(part)) roles[act].push(key);
  }
  return roles;
}
export const lengthOf = (x: Piece) => x.outFrame - x.inFrame;
export const clean = (e: Edl): Sequence =>
  e.acts.map((act) =>
    act.map(
      ({
        clipId,
        inFrame,
        outFrame,
        keepOriginalAudio,
        originalReduction,
        muteMusic,
        musicPause,
        closingSound,
        cutawayPhotoId,
      }) => ({
        ...(closingSound && { closingSound }),
        ...(cutawayPhotoId !== undefined ? { cutawayPhotoId } : {}),
        ...(originalReduction ? { originalReduction } : {}),
        ...(muteMusic !== undefined ? { muteMusic } : {}),
        ...(musicPause && { musicPause }),
        clipId,
        inFrame,
        outFrame,
        keepOriginalAudio,
      }),
    ),
  );
export function move(acts: Sequence, from: number, to: number) {
  const order = acts.flat();
  if (
    from < 0 ||
    to < 0 ||
    from >= order.length ||
    to >= order.length ||
    from === to
  )
    return acts;
  order.splice(to, 0, ...order.splice(from, 1));
  return acts.map((act) => order.splice(0, act.length));
}

const adjacentRanges = (before: Piece, after: Piece) =>
  before.clipId === after.clipId && before.outFrame === after.inFrame;

function passages(cuts: Piece[], joins = adjacentRanges) {
  const groups: Piece[][] = [];
  for (const cut of cuts) {
    const group = groups.at(-1);
    const last = group?.at(-1);
    if (group && last && joins(last, cut)) group.push(cut);
    else groups.push([cut]);
  }
  return groups;
}

// Open and close on different shots by rotating at a source boundary.
// Treat adjacent source ranges as one passage, even across act boundaries
// or where the editor changed music, attenuation or microphone settings.
export function* alternateOrders(
  acts: Sequence,
  savedOpening: Piece,
): Generator<Sequence> {
  const cuts = acts.flat();
  const groups = passages(cuts);
  if (groups.length < 2) return;

  const duration = (group: Piece[]) =>
    group.reduce((frames, cut) => frames + lengthOf(cut), 0);
  const total = duration(cuts);
  const lastLive = new Map<string, number>();
  groups.forEach((group, i) => {
    if (group.some((cut) => cut.keepOriginalAudio))
      lastLive.set(group[0].clipId, i);
  });
  let elapsed = 0;
  let lastEarlierLive = 0;
  const splits: { at: number; distance: number }[] = [];
  for (let i = 1; i < groups.length; i++) {
    const left = groups[i - 1];
    elapsed += duration(left);
    if (left.some((cut) => cut.keepOriginalAudio))
      lastEarlierLive = Math.max(
        lastEarlierLive,
        lastLive.get(left[0].clipId)!,
      );
    const opening = groups[i][0];
    if (
      // Keep each recording's audible ranges in their original order.
      lastEarlierLive >= i ||
      opening.clipId === cuts[0].clipId ||
      opening.clipId === savedOpening.clipId ||
      left.at(-1)!.clipId === cuts.at(-1)!.clipId
    )
      continue;
    splits.push({ at: i, distance: Math.abs(total - 2 * elapsed) });
  }
  // Compare whole passages, starting with the opening nearest the midpoint.
  // A two-source film can have three technical acts within those passages.
  function inActs(order: Piece[][]) {
    if (order.length === 2) {
      const pieces = order.flat();
      return acts.map((act) => pieces.splice(0, act.length));
    }
    const target = [duration(acts[0]), duration(acts[0]) + duration(acts[1])];
    let start = 0;
    let elapsed = 0;
    const ends = target.map((frame, i) => {
      let end = start + 1;
      elapsed += duration(order[start]);
      const lastEnd = order.length - (target.length - i);
      while (end < lastEnd) {
        const next = elapsed + duration(order[end]);
        if (Math.abs(next - frame) >= Math.abs(elapsed - frame)) break;
        elapsed = next;
        end++;
      }
      start = end;
      return end;
    });
    return [
      order.slice(0, ends[0]).flat(),
      order.slice(ends[0], ends[1]).flat(),
      order.slice(ends[1]).flat(),
    ];
  }
  for (const { at } of splits.sort((a, b) => a.distance - b.distance))
    yield inActs([...groups.slice(at), ...groups.slice(0, at)]);
  if (!splits.length) {
    // A source may appear on both sides of every viable split. Move two
    // self-contained passages to the edges and keep all other ranges ordered.
    const counts = new Map<string, number>();
    for (const [cut] of groups)
      counts.set(cut.clipId, (counts.get(cut.clipId) ?? 0) + 1);
    const independent = groups.filter(([cut]) => counts.get(cut.clipId) === 1);
    const closers = independent.filter(
      ([cut]) => cut.clipId !== cuts.at(-1)!.clipId,
    );
    // An edge change can expose a deliberately interrupted recording.
    // Keep the first choice stable, then try another bridge and closing
    // before giving up. Bound the fallback work for large albums.
    const endings = closers.slice(-3).reverse();
    for (const first of independent
      .filter(
        ([cut]) =>
          cut.clipId !== cuts[0].clipId && cut.clipId !== savedOpening.clipId,
      )
      .slice(0, 3)) {
      for (const last of endings) {
        if (first === last) continue;
        yield inActs([
          first,
          ...groups.filter((g) => g !== first && g !== last),
          last,
        ]);
      }
    }
  }
}
// The same moving image can span two technical acts without repeating a frame.
export function continuousVideo(before: Piece, after: Piece, source: Clip) {
  return !source.photo && adjacentRanges(before, after);
}

// The RGB signature contains three 36-bin samples. Reject near copies without
// equating different files just because their names or dates are similar.
export function similar(a: Clip, b: Clip) {
  if (!a.signature || !b.signature) return false;
  if (a.signature === b.signature) return true;
  if (a.signature.length !== 216 || b.signature.length !== 216) return false;
  let diff = 0;
  for (let i = 0; i < 216; i += 2) {
    diff += Math.abs(
      parseInt(a.signature.slice(i, i + 2), 16) -
        parseInt(b.signature.slice(i, i + 2), 16),
    );
    if (diff > 34) return false;
  }
  return diff <= 34;
}
const position = (i: number, n: number) =>
  i < Math.ceil(n / 3) ? 0 : i < Math.ceil((2 * n) / 3) ? 1 : 2;
export type Idea = {
  acts: Sequence;
  missing: string[];
  name: string;
  detail: string;
};
// With a protected shot, try different story positions for it using the
// owner's existing selections. Moving entire runs also preserves unseen
// mix decisions, pauses, illustrated recordings and disjoint source ranges.
function aroundMoment(
  acts: Sequence,
  mark: KeptMoment,
  cat: Catalog,
  total: number,
  missingFrom: (acts: Sequence) => string[],
) {
  const cuts = acts.flat();
  const at = momentAt(cuts, mark);
  if (
    at < 0 ||
    !validMoment(mark, cat) ||
    cuts.reduce((n, c) => n + lengthOf(c), 0) !== total
  )
    return [];
  const album = new Map(cat.clips.map((c, i) => [c.clipId, i]));
  const groups = passages(
    cuts,
    (before, after) =>
      continuousVideo(before, after, cat.clips[album.get(after.clipId)!]) ||
      // A protected photograph can also have a technical split inside its hold.
      (adjacentRanges(before, after) &&
        after.clipId === mark.clipId &&
        after.inFrame > mark.inFrame &&
        after.inFrame < mark.outFrame),
  );
  if (groups.length < 2) return [];
  groups.sort(
    ([a], [b]) =>
      album.get(a.clipId)! - album.get(b.clipId)! || a.inFrame - b.inFrame,
  );
  const focus = groups.find((group) => group.includes(cuts[at]))!;
  const rest = groups.filter((group) => group !== focus);
  const duration = (group: Piece[]) =>
    group.reduce((t, c) => t + lengthOf(c), 0);
  const seen = new Set<string>();
  return recipes.flatMap(({ name }, style) => {
    const order = [...rest];
    let pos = groups.indexOf(focus);
    let detail = "Las tomas elegidas en el orden del álbum.";
    if (style) {
      if (style === 2) order.sort((a, b) => duration(a) - duration(b));
      const edge = style === 1 ? rest.length : 0;
      pos = edge === pos && rest.length > 1 ? Math.ceil(rest.length / 2) : edge;
      detail =
        pos === 0
          ? "Abre con la toma protegida y sigue con planos breves."
          : pos === rest.length
            ? "Deja la toma protegida para la despedida."
            : "Sitúa la toma protegida en el centro de la historia.";
    }
    order.splice(pos, 0, focus);
    const flat = order.flat();
    const key = JSON.stringify(flat);
    if (seen.has(key) || momentAt(flat, mark) < 0) return [];
    seen.add(key);
    const next = acts.map((a) => flat.splice(0, a.length));
    return [{ name, detail, acts: next, missing: missingFrom(next) }];
  });
}
// Like Reels' variant planner, derive each recipe from one immutable snapshot.
// Reserve at least 15 frames for every remaining cut and enough source for the tail.
export function ideas(
  p: Project,
  text = "",
  draft?: { acts: Sequence; keptMoment?: KeptMoment } | null,
): Idea[] {
  const cat = p.catalog!,
    total = p.edl!.durationFrames,
    all = planningClips(cat.clips, p.edl!);
  const archival = p.musicId === archivalSilence;
  const { subject, mute, sound, muteMusic } = audioRequest(text);
  const mark = draft === undefined ? p.edl?.keptMoment : draft?.keptMoment;
  const roles = brief(subject),
    request = plain(text);
  const byId = new Map(all.map((c) => [c.clipId, c]));
  const originalSound = sound || /audio original/.test(request);
  const shape = (acts: Sequence, existing?: readonly Piece[]) => {
    if (archival) return acts;
    if (mute) {
      const pauses = (existing ?? p.edl!.acts.flat()).filter(
        (c) => c.muteMusic,
      );
      return acts.map((act) =>
        act.map((c) => ({
          ...(muteMusic === false ? restoreScore(c) : c),
          keepOriginalAudio: false,
          // "Sin voz" keeps deliberate rests. Only "solo música" or
          // "con música" explicitly puts the score back under every shot.
          muteMusic:
            muteMusic ??
            c.muteMusic ??
            pauses.some(
              (x) =>
                x.clipId === c.clipId &&
                x.inFrame < c.outFrame &&
                x.outFrame > c.inFrame,
            ),
        })),
      );
    }
    const framed = p.protectVoices ? phrase(acts, cat) : acts;
    if (
      muteMusic === undefined ||
      (muteMusic && !framed.flat().some((c) => c.keepOriginalAudio))
    )
      return framed;
    return framed.map((act) =>
      act.map((c) =>
        muteMusic === false ? restoreScore(c) : { ...c, muteMusic },
      ),
    );
  };
  // A phrasing pass can move a shot, complete a conversation or silence it.
  // Confirm the requested moments against the final edit, including its mix.
  const missingFrom = (acts: Sequence) => {
    const missing = roles.flatMap((words, i) =>
      words.filter(
        (word) =>
          !acts[i].some((cut) => {
            const source = byId.get(cut.clipId)!;
            if (!["risa", "sonrisa", "abrazo", "voz"].includes(word))
              return matches(source, word);
            return eventList(source).some(
              (e) =>
                e.kind === word &&
                (word === "voz" || word === "risa"
                  ? completeAudioAt(acts[i], cut.clipId, e) >= 0
                  : cut.inFrame <= e.inFrame && e.outFrame <= cut.outFrame),
            );
          }),
      ),
    );
    if (archival && (muteMusic === false || originalSound))
      missing.push("esta película conserva el silencio original");
    if (!archival && muteMusic && acts.flat().some((c) => !c.muteMusic))
      missing.push("sin música");
    if (
      mark &&
      ((mute && acts.flat().some((c) => c.keepOriginalAudio)) ||
        (originalSound &&
          acts
            .flat()
            .some(
              (c) => byId.get(c.clipId)?.hasAudio && !c.keepOriginalAudio,
            )) ||
        (muteMusic === false && acts.flat().some((c) => pausedSource(c))))
    )
      missing.push("cambio de sonido · se conserva la mezcla de cada toma");
    if (
      text.trim() &&
      muteMusic === undefined &&
      !roles.flat().length &&
      !mute &&
      !originalSound &&
      !/tranquil|lent|calma|rapido|dinamic/.test(request)
    )
      missing.push("instrucción no reconocida");
    return missing;
  };
  if (mark) {
    const acts = draft?.acts ?? clean(p.edl!);
    const length = draft
      ? acts.flat().reduce((n, c) => n + lengthOf(c), 0)
      : total;
    return aroundMoment(acts, mark, cat, length, missingFrom);
  }
  const pool = [...all].sort(
    (a, b) =>
      Number(roles.flat().some((w) => matches(b, w))) -
      Number(roles.flat().some((w) => matches(a, w))),
  );
  const distinct: Clip[] = [],
    copies: Clip[] = [];
  for (const c of pool)
    (distinct.some((other) => similar(c, other)) ? copies : distinct).push(c);
  const available = [...distinct];
  let capacity = available.reduce((n, c) => n + c.frames, 0);
  for (const c of copies)
    if (capacity < total) {
      available.push(c);
      capacity += c.frames;
    }
  if (available.length < 3) {
    const existing = draft?.acts ?? clean(p.edl!);
    const cuts = existing.flat();
    const groups = passages(cuts, (before, after) =>
      continuousVideo(before, after, byId.get(after.clipId)!),
    );
    // One passage has one order. With two, reversal and rotation coincide.
    return recipes.slice(0, groups.length).map(({ name }, style) => {
      const order =
        style === 1
          ? [...groups].reverse()
          : style === 2
            ? [...groups.slice(1), groups[0]]
            : groups;
      const flat = order.flat().map((cut) => ({
        ...cut,
        keepOriginalAudio:
          cut.keepOriginalAudio ||
          (originalSound && canUseOriginalAudio(byId.get(cut.clipId), cut)),
      }));
      const acts = shape(
        existing.map((act) => flat.splice(0, act.length)),
        cuts,
      );
      const detail =
        groups.length === 1
          ? "Conserva el orden de la grabación continua."
          : "Pocas fuentes. Reordena los tramos completos.";
      return { name, detail, acts, missing: missingFrom(acts) };
    });
  }
  const variants = new Set<string>();
  return recipes.flatMap(({ name, detail, frames }, style) => {
    const pace = /tranquil|lent|calma/.test(request)
      ? 1.3
      : /rapido|dinamic/.test(request)
        ? 0.72
        : 1;
    const goal = Math.min(
      Math.floor(total / 15),
      Math.max(3, Math.round(total / (frames * pace))),
    );
    let n = Math.min(available.length, goal);
    const longest = available.map((c) => c.frames).sort((a, b) => b - a);
    while (
      n < available.length &&
      longest.slice(0, n).reduce((a, b) => a + b, 0) < total
    )
      n++;
    const favorites = new Map(
      available.map((c) => [c, candidate(c, total, n)]),
    );
    const selected: Clip[] = [],
      pool = [...available];
    let needed = total;
    for (let i = 0; i < n; i++) {
      const act = position(i, n),
        want = roles[act];
      const ranked = [...pool].sort((a, b) => b.frames - a.frames);
      const tail = ranked.slice(0, n - i - 1),
        max = tail.reduce((s, c) => s + c.frames, 0);
      const eligible = pool.filter(
        (c) =>
          c.frames +
            (tail.includes(c)
              ? max - c.frames + ranked[tail.length].frames
              : max) >=
          needed,
      );
      const score = (c: Clip) => {
        const matchesHere = want.filter((w) => matches(c, w)).length;
        // Keep the most specific closing match for the final shot.
        const closing =
          act === 2 &&
          i < n - 1 &&
          matchesHere > 0 &&
          pool.filter((k) => want.some((w) => matches(k, w))).length === 1;
        const saveForLater =
          roles
            .slice(act + 1)
            .flat()
            .some((w) => matches(c, w)) && !matchesHere;
        const quality = c.visualQuality ?? 0.6;
        const energy = c.motion ?? 0.3;
        const target = act === 1 ? 0.9 : act === 2 ? 0.1 : 0.4;
        const moment = eventList(c).length > 0;
        const rhythm =
          style === 0
            ? -Math.abs(all.indexOf(c) / (all.length - 1) - i / (n - 1))
            : style === 1
              ? (moment ? 2 : 0) +
                (c.emotionScore ?? 0.5) -
                energy * 0.65 +
                (c.photo ? 0.12 : 0)
              : 1 -
                Math.abs(energy - target) +
                energy * 0.4 +
                (moment && act === 1 ? 0.35 : 0);
        return (
          (closing ? -8 : 8 * matchesHere) -
          (saveForLater ? 4 : 0) +
          (style === 1 && act === 1
            ? (favorites.get(c)?.weight ?? 0) * 0.45
            : 0) +
          rhythm +
          quality * (style === 0 ? 0 : 0.45)
        );
      };
      const pick = eligible.sort((a, b) => score(b) - score(a))[0];
      if (!pick) return [];
      selected.push(pick);
      needed -= pick.frames;
      pool.splice(pool.indexOf(pick), 1);
    }
    let left = total;
    const acts: Sequence = [[], [], []];
    const weights = paceWeights(selected, style);
    for (const [i, c] of selected.entries()) {
      const act = position(i, n);
      const remaining = selected.slice(i + 1);
      const {
        min,
        max,
        length: target,
      } = shotLength(left, i, weights, selected);
      let length = target;
      const at = total - left;
      const beat = p.grid?.beats
        .filter(
          (b) =>
            b >= at + min && b <= at + max && Math.abs(b - at - length) <= 6,
        )
        .sort(
          (a, b) => Math.abs(a - at - length) - Math.abs(b - at - length),
        )[0];
      if (remaining.length && beat !== undefined) length = beat - at;
      const events = eventList(c);
      const favorite = favorites.get(c);
      const focus =
        favorite &&
        favorite.weight >= 3 &&
        (!roles[act].length || roles[act].includes("voz"))
          ? favorite
          : events
              .sort(
                (a, b) =>
                  Number(roles[act].includes(b.kind)) -
                  Number(roles[act].includes(a.kind)),
              )
              .find((x) => x.outFrame - x.inFrame <= length);
      const center = focus
        ? (focus.inFrame + focus.outFrame) / 2
        : style === 0
          ? c.frames * 0.5
          : style === 1
            ? c.frames * 0.42
            : (c.focusFrame ?? c.frames * 0.63);
      const start = Math.min(
        c.frames - length,
        Math.max(0, Math.round(center - length / 2)),
      );
      const visible = events.filter(
        (x) => x.inFrame >= start && x.outFrame <= start + length,
      );
      const sound = visible.some((e) => e.kind === "voz" || e.kind === "risa");
      const window = { inFrame: start, outFrame: start + length };
      acts[act].push({
        clipId: c.clipId,
        ...window,
        keepOriginalAudio:
          (sound || originalSound) && canUseOriginalAudio(c, window),
      });
      left -= length;
    }
    const framed = shape(acts);
    const key = JSON.stringify(framed);
    if (variants.has(key)) return [];
    variants.add(key);
    const description =
      archival && style
        ? style === 1
          ? "Más tiempo para los gestos y las miradas."
          : "Cortes breves que siguen el movimiento."
        : detail;
    return [
      { name, detail: description, acts: framed, missing: missingFrom(framed) },
    ];
  });
}
