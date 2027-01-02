import { carryConflict } from "../../closing-sound";
import { canCompareWind, canReduceWind, fieldMix, withWind } from "../../wind";
import { archivalSilence, archivalSoundNotice } from "../../archival-silence";
import {
  creditLayout,
  creditTiming,
  finalImageFrames,
  retitle,
} from "../../credit";
import { replaceDraftPhoto } from "../../draft-photo";
import { indexTimeline } from "../../comparison";
import { formats } from "../../schemas/formats";
import { editableFrames } from "../../photo-time";
import type { Project } from "../../schemas/commands";
import { Finish } from "../../schemas/commands";
import {
  clean,
  ideas,
  lengthOf,
  move,
  recipes,
  eventList,
  keepLaughterRequest,
  type Piece,
  type Sequence,
} from "../../arrange";
import { cueTime, previewClock, sourceTime } from "../../clip-search";
import {
  handles,
  replaceAt,
  review,
  roll,
  slip,
  shiftRecording,
  recordingWindow,
} from "../../cutting";
import {
  canUseOriginalAudio,
  exchanges,
  exchangePauseFrames,
  hasCompleteLaughter,
  reading,
} from "../../dialogue";
import { photoRuns, closingPhotos } from "../../music-bridge";
import {
  setOriginalReduction,
  answerAudioCuts,
  musicPauses,
  sameMusicPause,
  restoreScore,
  hasScoredEnding,
  firstReturnShot,
} from "../../mix";
import { momentAt, momentConflict } from "../../kept-moment";
import { EditRequestError } from "../../edit-request-error";
import { cutawayWindow } from "../../cutaway";
import { editFrameLimit } from "../../scores";
import {
  edgeRequest,
  localPlan,
  normalize,
  shotOps,
  windScope,
  photoScope,
} from "./local";
import { edit } from "../editorial/bounds";
import { suggestScene } from "../editorial/story";
import {
  plainLook,
  type Plan,
  type AssistantReply,
  type Candidate,
} from "../../agent/types";
import { addPhotographs, selectedImage } from "./photographs";
import { tighterCut } from "./tighter-cut";
import {
  editSnapshot,
  proposedEdit,
  savedEditNotice,
  checkedPhotoEditHash,
  checkPhotoDraft,
} from "./proposal";
import { findOtherCut } from "../editorial/other-cut";
import {
  reviewVersion,
  selectionChange,
  reviewPhotoReplacement,
  photoReplacementLabel,
} from "../../proposal-review";
import { Schema as S } from "effect";

function voicesOverPhoto(
  source: NonNullable<Project["catalog"]>["clips"][number],
  piece: Piece,
  image: { frames: number },
) {
  const window = cutawayWindow(piece, image.frames);
  if (
    !window ||
    !piece.keepOriginalAudio ||
    !canUseOriginalAudio(source, piece)
  )
    return [];
  // Voice-activity windows distinguish silence from nearby replies.
  const evidence = source.voice ?? source.transcript ?? [];
  return evidence.filter(
    (cue) =>
      piece.inFrame <= cue.inFrame &&
      cue.outFrame <= piece.outFrame &&
      cue.inFrame < cue.outFrame &&
      cue.inFrame < piece.inFrame + window.end &&
      piece.inFrame + window.start < cue.outFrame,
  );
}

export class DirectorEditError extends Error {
  constructor(
    message: string,
    readonly next: "clarify_request" | "revise_request",
  ) {
    super(message);
  }
}
function fail(
  message: string,
  next: DirectorEditError["next"] = "revise_request",
): never {
  throw new DirectorEditError(message, next);
}
function choice<T extends string>(input: string, choices: readonly T[]) {
  const selected = choices.find((x) => x === input);
  if (!selected) fail("El acabado pedido no está disponible.");
  return selected;
}

const sameWindow = (a: Piece, b: Piece) =>
  a.clipId === b.clipId && a.inFrame === b.inFrame && a.outFrame === b.outFrame;

const windowKey = (c: Piece) =>
  JSON.stringify([c.clipId, c.inFrame, c.outFrame]);

// "End on the hug" is a placement request, not a new three-act selection.
// Move an existing complete event first. Only use a new fragment in a spare
// silent shot, never over a recorded performance or another draft adjustment.
function placeMoment(
  p: Project,
  acts: Sequence,
  edge: NonNullable<ReturnType<typeof edgeRequest>>,
  saved: Piece[],
  reserved: Set<number>,
  mixed: Set<string>,
) {
  if (p.mode === "fixture") return;
  const cuts = acts.flat(),
    to = edge.first ? 0 : cuts.length - 1;
  const order = cuts.map((_, i) => i);
  if (!edge.first) order.reverse();
  const clips = new Map(p.catalog!.clips.map((c) => [c.clipId, c]));
  const heard = edge.kind === "voz" || edge.kind === "risa";
  const mark = p.edl!.keptMoment;
  const visible = (cut: Piece, kind?: string) => {
    const clip = clips.get(cut.clipId)!;
    if (p.evidence?.[cut.clipId]?.provider === "fixture") return false;
    if (kind === "risa") return hasCompleteLaughter(clip, cut);
    if (kind && ["playa", "paisaje", "atardecer"].includes(kind)) {
      const words = normalize(clip.description).split(/\W+/);
      return (
        words.includes(kind) && !words.some((w) => w === "no" || w === "sin")
      );
    }
    return eventList(clip).some(
      (e) =>
        (!kind || kind === e.kind) &&
        cut.inFrame <= e.inFrame &&
        e.outFrame <= cut.outFrame &&
        e.inFrame < e.outFrame &&
        (!kind || !heard || canUseOriginalAudio(clip, cut)),
    );
  };
  for (const i of order) {
    if (reserved.has(i) && i !== to) continue;
    const c = cuts[i];
    if (heard && !c.keepOriginalAudio && mixed.has(windowKey(c))) continue;
    if (!visible(c, edge.kind)) continue;
    const live =
      heard && !c.keepOriginalAudio
        ? replaceAt(acts, i, { ...c, keepOriginalAudio: true })
        : acts;
    const next = move(live, i, to);
    if (mark && momentAt(next.flat(), mark) < 0) continue;
    return { acts: next, index: i, replacement: false };
  }
  if (!["abrazo", "sonrisa", "risa", "voz"].includes(edge.kind)) return;
  if (
    ![...clips.values()].some((clip) =>
      eventList(clip).some((e) => e.kind === edge.kind),
    )
  )
    return;
  for (const i of order) {
    const c = cuts[i],
      old = saved[i];
    if (
      reserved.has(i) ||
      mixed.has(windowKey(c)) ||
      c.keepOriginalAudio ||
      visible(c) ||
      (mark?.clipId === c.clipId &&
        c.inFrame < mark.outFrame &&
        c.outFrame > mark.inFrame) ||
      !old ||
      !sameWindow(c, old) ||
      c.keepOriginalAudio !== old.keepOriginalAudio ||
      c.originalReduction !== old.originalReduction ||
      c.musicPause ||
      !sameMusicPause(c, old) ||
      !!c.muteMusic !== !!old.muteMusic
    )
      continue;
    const id = p.edl!.acts.flat()[i].cutId;
    try {
      const next = clean(
        suggestScene(
          p.edl!,
          p.catalog!,
          id,
          edge.kind,
          (clipId) => p.evidence?.[clipId]?.provider !== "fixture",
        ),
      );
      const moved = move(next, i, to);
      if (
        visible(next.flat()[i], edge.kind) &&
        (!mark || momentAt(moved.flat(), mark) >= 0)
      )
        return { acts: moved, index: i, replacement: true };
    } catch (error) {
      if (!(
        error instanceof Error && error.message.startsWith("No hay un tramo")
      ))
        throw error;
    }
  }
}

// Preserve scoped mix changes across an explicit recipe only when the source
// still identifies one shot. Do not silently redirect them to a new subject.
function retainDraftMix(
  saved: Piece[],
  current: Piece[],
  next: Sequence,
  mixed: Set<string>,
) {
  const conflict =
    "La nueva selección sustituiría ajustes anteriores. Elige primero el montaje y después ajusta las tomas.";
  if (
    saved.length !== current.length ||
    current.some(
      (c, i) =>
        !sameWindow(c, saved[i]) || c.cutawayPhotoId || saved[i].cutawayPhotoId,
    )
  )
    fail(conflict);
  for (const [i, c] of current.entries()) {
    const mic = c.keepOriginalAudio !== saved[i].keepOriginalAudio;
    const music = !!c.muteMusic !== !!saved[i].muteMusic;
    const level =
      c.originalReduction || c.originalReduction !== saved[i].originalReduction;
    if (
      !mic &&
      !music &&
      !level &&
      !c.musicPause &&
      sameMusicPause(c, saved[i]) &&
      !mixed.has(windowKey(c))
    )
      continue;
    const cuts = next.flat();
    let index = cuts.findIndex((x) => sameWindow(c, x));
    if (index < 0) {
      const matches = cuts.filter((x) => x.clipId === c.clipId);
      if (
        matches.length !== 1 ||
        c.musicPause ||
        c.keepOriginalAudio ||
        current.filter((x) => x.clipId === c.clipId).length !== 1
      )
        fail(conflict);
      index = cuts.indexOf(matches[0]);
    }
    const { originalReduction, musicPause, ...rest } = cuts[index];
    next = replaceAt(next, index, {
      ...rest,
      ...(c.musicPause && { musicPause: c.musicPause }),
      ...(c.originalReduction
        ? { originalReduction: c.originalReduction }
        : {}),
      keepOriginalAudio: c.keepOriginalAudio,
      muteMusic: !!c.muteMusic,
    });
  }
  return next;
}

const mixEdits = new Map<string, Partial<Piece>>([
  ["sin voz", { keepOriginalAudio: false }],
  ["con audio", { keepOriginalAudio: true }],
  ["sin musica", { muteMusic: true }],
  ["con musica", { muteMusic: false }],
  ["solo voz", { keepOriginalAudio: true, muteMusic: true }],
  ["solo musica", { keepOriginalAudio: false, muteMusic: false }],
  ["sin voz ni musica", { keepOriginalAudio: false, muteMusic: true }],
]);

export function report(p: Project) {
  if (!p.edl)
    return p.run.status === "failed"
      ? "La primera edición se interrumpió. En Clips puedes revisar el análisis y las opciones de recuperación."
      : "Aún falta el primer montaje.";
  const cuts = p.edl.acts.flat();
  const seconds = (f: number) => (f / 30).toFixed(1).replace(".", ",");
  const duration = seconds(p.edl.durationFrames);
  if (p.musicId === archivalSilence)
    return `${cuts.length} tomas en ${duration} s. Toda la película conserva el silencio original.`;
  const live = seconds(
    cuts.reduce(
      (t, c) => t + (c.keepOriginalAudio || c.closingSound ? lengthOf(c) : 0),
      0,
    ),
  );
  const unscored = seconds(
    musicPauses(cuts).reduce((t, w) => t + w.end - w.start, 0),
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
  editorial = true,
): AssistantReply {
  if (!p.edl || !p.catalog) return { answer: report(p), changes: [] };
  const catalog = p.catalog;
  let expectedEditHash = previous?.expectedEditHash;
  if (expectedEditHash) checkedPhotoEditHash(p, expectedEditHash);
  if (
    plan.actions.some((a) => a.op === "replacePhoto") &&
    plan.actions.length !== 1
  )
    throw new EditRequestError(photoScope, "clarify_request");
  const archival = p.musicId === archivalSilence;
  const tightening = plan.actions.filter(
    ({ op }) => op === "deduplicate" || op === "shorterFilm",
  );
  const pacingOps = new Set(tightening.map((a) => a.op));
  if (
    tightening.length &&
    (pacingOps.size !== tightening.length ||
      (tightening.length === 2 &&
        plan.actions.indexOf(tightening[1]) !==
          plan.actions.indexOf(tightening[0]) + 1) ||
      plan.actions.some(
        ({ op }) =>
          ![
            "deduplicate",
            "shorterFilm",
            "color",
            "title",
            "credit",
            "transition",
            "duck",
            "gain",
            "intimate",
            "ending",
            "quietReturn",
            "musicBridge",
            "status",
          ].includes(op),
      ))
  )
    fail(
      "Pide primero la versión más breve o la revisión de repeticiones. Después elige las tomas en ese montaje.",
      "clarify_request",
    );
  const reorder = plan.actions.findIndex(({ op }) =>
    ["alternate", "arrange", "fix"].includes(op),
  );
  if (
    reorder >= 0 &&
    plan.actions.slice(reorder + 1).some(({ op }) => shotOps.includes(op))
  )
    fail(
      "Pide primero el nuevo orden. Después elige la toma que quieres editar en esa versión.",
      "clarify_request",
    );
  let edl = previous ? proposedEdit(p, previous) : p.edl;
  let acts = clean(edl),
    finish = { ...(previous?.finish ?? p.finish ?? plainLook) };
  const original = editSnapshot(acts, finish);
  const saved = clean(p.edl).flat();
  const uncovered = [...(previous?.uncovered ?? [])];
  const changes: string[] = [];
  const notices: string[] = [];
  let unconfirmed = false;
  const mixed = new Set<string>(),
    reserved = new Set<number>();
  // Validate consecutive mix directives as a unit. Muting the last music
  // region before enabling a mic must not reject an audible final film.
  const staged = new Map<number, Piece>();
  function finishMix() {
    if (!staged.size) return;
    const cuts = acts.flat();
    for (const [i, previous] of staged) {
      const cut = cuts[i];
      if (
        cut.keepOriginalAudio === previous.keepOriginalAudio &&
        !!cut.muteMusic === !!previous.muteMusic &&
        sameMusicPause(cut, previous)
      ) {
        acts = replaceAt(acts, i, previous);
        continue;
      }
      const prefix = "Toma " + (i + 1) + " · ";
      if (cut.keepOriginalAudio !== previous.keepOriginalAudio)
        changes.push(
          prefix +
            (cut.keepOriginalAudio ? "sonido original" : "sin sonido original"),
        );
      if (!!cut.muteMusic !== !!previous.muteMusic)
        changes.push(prefix + (cut.muteMusic ? "sin música" : "con música"));
      else if (!sameMusicPause(cut, previous))
        changes.push(
          prefix +
            (cut.muteMusic
              ? "pausa del fragmento retirada"
              : "música en toda la toma"),
        );
    }
    edl = proposedEdit(p, { acts });
    staged.clear();
  }
  // Every displaced position points to another recording, including the slots in between.
  // Ask for a fresh command instead of guessing which one the person meant.
  const vacated = new Set<number>();
  // Film-wide score options depend on the resulting sequence.
  const deferred = (a: Plan["actions"][number]) =>
    a.op === "quietReturn" || a.op === "musicBridge" || a.op === "ending";
  const ordered = [
    ...plan.actions.filter((a) => !deferred(a)),
    ...plan.actions.filter(deferred),
  ];
  for (const a of ordered) {
    const { op, text, amount, shot } = a;
    if (
      archival &&
      [
        "duck",
        "gain",
        "shotGain",
        "ending",
        "quietReturn",
        "musicBridge",
      ].includes(op)
    )
      fail(archivalSoundNotice);
    if (shotOps.includes(op) && vacated.has(shot))
      fail(
        "La toma " +
          shot +
          " cambió de lugar. Para evitar editar otra grabación en su posición anterior, pide primero el movimiento y después elige la toma en el nuevo orden.",
        "clarify_request",
      );
    const i = shot - 1;
    const cuts = acts.flat(),
      cut = cuts[i];
    if (shotOps.includes(op) && !cut)
      fail(
        "No encuentro la toma " +
          shot +
          ". Este montaje tiene " +
          cuts.length +
          ".",
        "clarify_request",
      );
    if (/[\x00-\x08\x0b\x0c\x0e-\x1F]/.test(text))
      fail("Hay caracteres no válidos en la petición.");
    let request = text;
    if (op === "scene") {
      if (cut.closingSound)
        throw new EditRequestError(
          carryConflict,
          "review_in_studio",
          carryConflict,
        );
      const local = localPlan(text, shot, cuts.length).actions;
      if (
        local.length > 1 ||
        (local.length && (local[0].op !== "scene" || local[0].shot !== shot))
      )
        fail(
          "Separa los cambios e indica una sola toma en cada instrucción.",
          "clarify_request",
        );
      request = local[0]?.text ?? text;
      const mix = mixEdits.get(request);
      if (mix) {
        if (archival) fail(archivalSoundNotice);
        if (cut.cutawayPhotoId && mix.keepOriginalAudio === false)
          fail(
            "Quita la foto de la toma " +
              shot +
              " antes de silenciar la grabación.",
          );
        if (
          mix.keepOriginalAudio &&
          !catalog.clips.find((c) => c.clipId === cut.clipId)?.hasAudio
        ) {
          const alternative = cuts.findIndex(
            (c) =>
              c.keepOriginalAudio &&
              exchanges(catalog.clips.find((x) => x.clipId === c.clipId)!).some(
                (t) => t.inFrame < c.outFrame && t.outFrame > c.inFrame,
              ),
          );
          fail(
            "La toma " +
              shot +
              " no tiene sonido original. " +
              (alternative < 0
                ? "Elige un vídeo con voz."
                : "Puedes conservar la voz de la toma " +
                  (alternative + 1) +
                  ".") +
              " Mantengo tu versión sin cambios.",
          );
        }
        if (!staged.has(i)) staged.set(i, cut);
        mixed.add(windowKey(cut));
        const next = { ...cut, ...mix };
        acts = replaceAt(
          acts,
          i,
          mix.muteMusic === false ? restoreScore(next) : next,
        );
        continue;
      }
    }
    finishMix();
    const before = editSnapshot(acts, finish);
    const previousFinish = finish;
    const changeIndex = changes.length;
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
        finish =
          op === "title" ? retitle(finish, line) : { ...finish, [op]: line };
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
      case "shotGain":
        acts = replaceAt(acts, i, setOriginalReduction(cut, amount));
        mixed.add(windowKey(cut));
        changes.push(
          `Toma ${shot} · Sonido original · ${amount ? "−" + amount : 0} dB`,
        );
        break;
      case "gain":
        if (amount !== 0 && amount !== 6 && amount !== 12 && amount !== 18)
          fail("Elige una reducción de sonido original de 0, 6, 12 o 18 dB.");
        finish = { ...finish, sourceReduction: amount };
        changes.push("Sonido original · −" + amount + " dB");
        break;
      case "fix": {
        if (amount < 1 || amount > 3)
          fail("Elige una sugerencia de la revisión, del 1 al 3.");
        const suggestion = review(working, acts)[amount - 1];
        if (!suggestion)
          fail(
            "No encuentro esa sugerencia. Pide primero una revisión del montaje.",
          );
        acts = suggestion.acts;
        changes.push(suggestion.title);
        break;
      }
      case "alternate": {
        if (text || amount)
          fail("Pide una interpretación diferente sin parámetros.");
        if (
          reserved.size ||
          plan.actions
            .slice(0, plan.actions.indexOf(a))
            .some(
              ({ op }) =>
                op === "move" || op === "arrange" || op === "alternate",
            )
        ) {
          unconfirmed = true;
          notices.push(
            "Esta petición ya cambia el orden. Pide primero la otra interpretación y luego elige dónde colocar las tomas.",
          );
          continue;
        }
        const next = findOtherCut(p, acts, editorial);
        if (!next) {
          unconfirmed = true;
          notices.push(
            p.otherCuts?.revision === p.revision && p.otherCuts.seen.length
              ? "Ya probaste los otros órdenes que encontré para estas tomas. Prueba con otros fragmentos."
              : "No encontré otro orden sin partir un pasaje continuo o alterar una toma protegida.",
          );
          continue;
        }
        const beforeOrder = reviewVersion(acts, catalog);
        acts = clean(next);
        changes.push(
          selectionChange(beforeOrder, reviewVersion(acts, catalog)),
        );
        break;
      }
      case "arrange": {
        if (
          !recipes[amount - 1] ||
          /\b(?:no|nunca|don't|not)\b/.test(normalize(text))
        )
          fail("Indica un estilo concreto o el momento que quieres conservar.");
        const edge = edgeRequest(text);
        if (edge) {
          const placed = placeMoment(
            working,
            acts,
            edge,
            saved,
            reserved,
            mixed,
          );
          const label = edge.first ? "inicio" : "cierre";
          if (!placed) {
            unconfirmed = true;
            notices.push(
              "Sin confirmar · " +
                edge.kind +
                ". No encontré un fragmento completo disponible para el " +
                label +
                " sin perder otros ajustes.",
            );
            continue;
          }
          acts = placed.acts;
          reserved.add(edge.first ? 0 : cuts.length - 1);
          changes.push(
            (placed.replacement ? "Nuevo fragmento en la toma " : "Toma ") +
              (placed.index + 1) +
              " al " +
              label +
              " · " +
              edge.kind,
          );
          break;
        }
        const recipe = recipes[amount - 1];
        const style = localPlan(text, shot, cuts.length).actions[0];
        const brief =
          style?.op === "arrange" && !style.text && style.amount === amount
            ? ""
            : text;
        const idea = ideas(working, brief).find(
          (item) => item.name === recipe.name,
        );
        if (!idea)
          fail("No hay otra selección compatible con los clips disponibles.");
        if (idea.missing.includes("instrucción no reconocida"))
          fail(
            "No reconocí esa indicación de montaje. Prueba un orden cronológico, íntimo o dinámico.",
          );
        // Protected recipes only reorder complete shots from this very draft.
        acts = edl.keptMoment
          ? idea.acts
          : retainDraftMix(saved, cuts, idea.acts, mixed);
        changes.push(idea.name + " · " + idea.detail);
        if (idea.missing.length) {
          unconfirmed = true;
          notices.push("Sin confirmar · " + idea.missing.join(", "));
        }
        break;
      }
      case "reduceWind": {
        if (plan.actions.length !== 1 || text || (amount !== 0 && amount !== 1))
          fail(windScope, "clarify_request");
        if (!canCompareWind(p, acts, finish, !!edl.keptMoment))
          throw new EditRequestError(
            "Para comparar el filtro necesitas la grabación continua elegida en «Escuchar el ambiente», con su sonido original disponible.",
            "review_in_studio",
          );
        finish = withWind(finish, amount === 1);
        changes.push(
          amount === 1
            ? "Filtro de viento en la misma grabación. Escucha si cambia algún otro sonido."
            : "Sonido original sin filtro de viento en la misma grabación.",
        );
        break;
      }
      case "musicBridge": {
        if (text || (amount !== 0 && amount !== 1))
          fail(
            "Indica si quieres suavizar la música entre las tomas o recuperar la mezcla habitual.",
          );
        if (
          amount === 1 &&
          (!photoRuns(answerAudioCuts(cuts, edl.keptMoment), catalog.clips)
            .length ||
            finish.duckDb === 0)
        ) {
          unconfirmed = true;
          notices.push(
            "Se necesita una foto con música antes de una grabación de ambiente analizada y una mezcla que baje la pista.",
          );
          break;
        }
        finish = { ...finish, musicBridge: amount === 1 };
        changes.push(
          amount
            ? "Suavizo la música de las fotos que llevan a un ambiente audible. La grabación conserva su nivel."
            : "Recupero la música habitual entre las tomas.",
        );
        break;
      }
      case "quietReturn": {
        if (text || (amount !== 1 && amount !== 0))
          fail(
            "Indica si quieres suavizar la vuelta de la música o recuperar su entrada habitual.",
          );
        if (amount === 1 && firstReturnShot(cuts) < 0) {
          unconfirmed = true;
          notices.push("No hay una pausa seguida de música en este montaje.");
          break;
        }
        finish = { ...finish, quietReturn: amount === 1 };
        changes.push(
          amount === 1
            ? "La música vuelve poco a poco después de cada pausa. Se conservan las grabaciones y los cortes."
            : "Recupero la entrada habitual de la música después de cada pausa.",
        );
        break;
      }
      case "ending": {
        if (
          (text && !(text === "foto" && amount === 1)) ||
          (amount !== 1 && amount !== 0)
        )
          fail(
            "Indica si prefieres un cierre tranquilo o recuperar la música del final.",
          );
        if (
          amount === 1 &&
          !hasScoredEnding(
            cuts.reduce((n, c) => n + lengthOf(c), 0),
            musicPauses(cuts),
          )
        ) {
          notices.push("El final ya está sin música. Las pausas se mantienen.");
          break;
        }
        const hold =
          amount === 1 &&
          closingPhotos(
            answerAudioCuts(cuts, edl.keptMoment),
            catalog.clips,
            finish.duckDb,
          );
        if (text === "foto" && !hold) {
          notices.push(
            "Para mantener la música baja, el cierre necesita una foto después de una toma con ambiente analizado y música.",
          );
          unconfirmed = true;
          break;
        }
        finish = {
          ...finish,
          quietEnding: amount === 1,
          photoEnding:
            amount === 1 && (hold || !finish.quietEnding || finish.photoEnding)
              ? true
              : undefined,
        };
        changes.push(
          amount === 1
            ? hold
              ? "Si se oye el ambiente sin un fundido, mantengo la música baja al pasar a las fotos del cierre. Conservo la grabación."
              : "Bajo el volumen del último tramo con música si supera el nivel de acompañamiento. Conservo las grabaciones y las pausas."
            : "Recupero la música del final sin cambiar las pausas.",
        );
        break;
      }
      case "grandparents": {
        if (amount || text)
          fail("Pide la versión para los abuelos sin parámetros adicionales.");
        const mark = edl.keptMoment;
        let room = editFrameLimit(p) - edl.durationFrames;
        for (const [index, piece] of cuts.entries()) {
          const clip = catalog.clips.find((c) => c.clipId === piece.clipId)!;
          // A divided still can already span several shots. Keep deliberate
          // reprises, pauses, protected sources and pending manual trims intact.
          if (
            !clip.photo ||
            clip.hasAudio ||
            piece.muteMusic ||
            piece.cutawayPhotoId ||
            mark?.clipId === piece.clipId ||
            cuts.some(
              (other, j) => j !== index && other.clipId === piece.clipId,
            ) ||
            !saved.some((c) => sameWindow(c, piece))
          )
            continue;
          const extra = Math.min(
            105 - lengthOf(piece),
            room,
            handles(cuts, index, editableFrames(clip)).after,
          );
          if (extra <= 0) continue;
          acts = replaceAt(acts, index, {
            ...piece,
            outFrame: piece.outFrame + extra,
          });
          room -= extra;
          const seconds = ((lengthOf(piece) + extra) / 30)
            .toFixed(1)
            .replace(".", ",");
          changes.push(
            `Toma ${index + 1} · La foto permanece ${seconds} s en pantalla para verla con calma (+${extra} f).`,
          );
        }
        const protectedMix =
          mark?.keepOriginalAudio &&
          (!mark.muteMusic ||
            mark.answer?.mixChanges.some((change) => !change.muteMusic));
        const duck = finish.duckDb ?? 14;
        if (
          !protectedMix &&
          !plan.actions.some(({ op }) => op === "duck") &&
          duck < 20 &&
          cuts.some((c) => c.keepOriginalAudio && !c.muteMusic) &&
          duck === (p.finish?.duckDb ?? 14)
        ) {
          finish = { ...finish, duckDb: 20 };
          changes.push(
            `Para oír mejor la grabación, la música baja 20 dB donde se mezclan ambas pistas (antes, ${duck} dB).`,
          );
        }
        if (!finish.largeCards && !p.finish?.largeCards) {
          const { width, height } = formats[p.format ?? "wide"];
          const current = creditLayout(finish.credit, width, height);
          const large = creditLayout(finish.credit, width, height, true);
          const bigger = large && current && large.size > current.size;
          if (finish.title.trim() || bigger) {
            finish = { ...finish, largeCards: true };
            changes.push(
              "Ajusté los rótulos sobre fondo oscuro para leerlos a distancia. Conservé las palabras.",
            );
          }
          if (current && !bigger)
            notices.push(
              "El crédito ya ocupa el ancho disponible. Para aumentar su tamaño, abrevia el texto en Montaje.",
            );
        }
        if (finish.credit.trim()) {
          const finalCuts = acts.flat();
          const total = finalCuts.reduce((n, c) => n + lengthOf(c), 0);
          const last = finalImageFrames(
            finalCuts,
            (id) => catalog.clips.find((c) => c.clipId === id)?.frames,
          );
          const { start, fade } = creditTiming(total, last);
          if (
            total - start - 2 * fade <
            Math.max(45, Array.from(finish.credit.trim()).length * 2)
          )
            notices.push(
              "La imagen final deja poco tiempo para leer el crédito. Prueba con una toma más larga o menos palabras.",
            );
        }
        notices.push(
          changes.length > changeIndex
            ? "Compara la prueba con la versión guardada antes de elegir."
            : "Las fotos, los rótulos y la mezcla ya tienen esos ajustes o han alcanzado sus límites. Conservé el montaje.",
        );
        break;
      }
      case "intimate": {
        if (archival) {
          finish = { ...finish, dissolve: false, crossfade: true };
          changes.push(
            "Encadenados suaves entre actos. Se conserva el silencio original.",
          );
          break;
        }
        finish = {
          ...finish,
          duckDb: Math.max(18, finish.duckDb ?? 14),
          softenAmbience: true,
          dissolve: false,
          crossfade: true,
        };
        changes.push(
          "Encadenados suaves entre actos. Bajo la música " +
            finish.duckDb +
            " dB durante las grabaciones. Suavizo el ambiente al exportar.",
        );
        break;
      }
      case "replacePhoto": {
        if (text || !Number.isSafeInteger(amount) || amount < 1)
          throw new EditRequestError(photoScope, "clarify_request");
        const chosen = catalog.clips[amount - 1];
        if (!chosen?.photo || chosen.hasAudio)
          throw new EditRequestError(
            "Indica el número de una foto del álbum.",
            "clarify_request",
          );
        expectedEditHash ??= checkedPhotoEditHash(p);
        const next = replaceDraftPhoto(
          p,
          { acts, keptMoment: edl.keptMoment, finish },
          i,
          chosen,
        );
        if (!next)
          throw new EditRequestError(
            "Elige una toma con una foto sin proteger y otra foto disponible del álbum que todavía no aparezca en el montaje.",
          );
        const change = reviewPhotoReplacement(
          indexTimeline(cuts),
          indexTimeline(next.flat()),
          catalog.clips,
        )!;
        changes.push(photoReplacementLabel(change));
        acts = next;
        break;
      }
      case "photos":
      case "cutaway": {
        if (op === "cutaway" && text === "voz") {
          if (amount)
            fail("Elige una toma para colocar una foto sobre la voz.");
          const source = catalog.clips.find((c) => c.clipId === cut.clipId)!;
          const hasVoiceOverPhoto = (piece: Piece, image: { frames: number }) =>
            p.mode !== "fixture" &&
            p.evidence?.[source.clipId]?.provider !== "fixture" &&
            voicesOverPhoto(source, piece, image).length > 0;
          const displayed = catalog.clips.find(
            (c) => c.clipId === cut.cutawayPhotoId,
          );
          if (displayed && hasVoiceOverPhoto(cut, displayed)) {
            notices.push(
              `La toma ${shot} ya muestra una foto mientras se oye la grabación.`,
            );
            continue;
          }
          const mark = edl.keptMoment;
          const protectedCut =
            !mark?.answer &&
            mark?.clipId === cut.clipId &&
            cut.inFrame < mark.outFrame &&
            mark.inFrame < cut.outFrame;
          if (!cut.cutawayPhotoId && !protectedCut) {
            const result = addPhotographs(
              acts,
              catalog,
              i,
              true,
              false,
              uncovered,
              hasVoiceOverPhoto,
            );
            if (result.added.length) {
              acts = result.acts;
              changes.push(
                `Toma ${shot} · Una foto sobre la voz original. Conservé el tiempo y el sonido de la grabación.`,
              );
              notices.push(
                "Elegí una foto cercana en el orden del álbum. Comprueba que corresponda a la escena.",
              );
              break;
            }
          }
          unconfirmed = true;
          notices.push(
            `No pude mostrar una foto sobre la voz de la toma ${shot}. Elige una toma sin proteger, con una frase completa ya audible y espacio para la foto.`,
          );
          continue;
        }
        if (op === "cutaway" && text === "quitar") {
          const { cutawayPhotoId, ...recording } = cut;
          if (
            !uncovered.some(
              (r) =>
                r.clipId === cut.clipId &&
                r.inFrame === cut.inFrame &&
                r.outFrame === cut.outFrame,
            )
          ) {
            uncovered.push({
              clipId: cut.clipId,
              inFrame: cut.inFrame,
              outFrame: cut.outFrame,
            });
          }
          if (cutawayPhotoId) {
            acts = replaceAt(acts, i, recording);
            changes.push(
              "Toma " + shot + " · Vuelve a verse la grabación completa.",
            );
          }
          break;
        }
        if (op === "cutaway" && text === "foto") {
          acts = selectedImage(acts, catalog, i, amount);
          changes.push(
            "Toma " + shot + " · Foto " + amount + " sobre el sonido original.",
          );
          break;
        }
        const seriesOnly = op === "photos" && text === "serie";
        if (text && !seriesOnly)
          fail("Para añadir una foto indica solo la toma.");
        if (op === "photos" && plan.actions.at(-1) !== a)
          fail(
            "Pide las fotos al final. Así no cambian los números de las tomas que indicas.",
          );
        const result = addPhotographs(
          acts,
          catalog,
          i,
          op === "cutaway",
          seriesOnly,
          op === "photos"
            ? [...uncovered, ...cuts.filter((c) => mixed.has(windowKey(c)))]
            : uncovered,
          undefined,
          edl.keptMoment,
        );
        for (const { act, photos } of result.insertions)
          changes.push(
            "Acto " +
              act +
              " · " +
              (photos.length === 1 ? "Añadí la foto " : "Añadí las fotos ") +
              photos.join(" y ") +
              " entre las imágenes del álbum. Ajusté su ritmo dentro del mismo intervalo.",
          );
        if (!result.added.length && !result.insertions.length) {
          unconfirmed = true;
          notices.push(
            seriesOnly
              ? "Necesito al menos cuatro fotos seguidas de cuatro segundos y otra foto sin usar entre ellas en el álbum."
              : op === "photos"
                ? "No encontré un hueco para otra foto de al menos 2,4 segundos manteniendo visibles las voces y los gestos marcados. Puedes elegir una foto y una toma en Montaje."
                : "No encontré una combinación disponible. Necesito una foto sin usar y una toma de al menos dos segundos con el sonido original activo y sin gestos marcados.",
          );
          continue;
        }
        acts = result.acts;
        for (const n of result.added)
          changes.push(
            "Toma " +
              (n + 1) +
              " · Una foto sobre la grabación, sin interrumpir el audio.",
          );
        notices.push(
          "Revisa en la prueba si las fotos elegidas corresponden al momento.",
        );
        break;
      }
      case "move": {
        const next = move(acts, i, amount - 1);
        if (acts === next)
          fail("Usa dos posiciones diferentes dentro del montaje.");
        acts = next;
        const step = shot < amount ? 1 : -1;
        for (let slot = shot; slot !== amount; slot += step) vacated.add(slot);
        vacated.delete(amount);
        changes.push("Toma " + shot + " a la posición " + amount);
        break;
      }
      case "scene": {
        if (!text.trim()) fail("Indica el cambio que quieres en la toma.");
        if (/\b(?:no|nunca|don't|not)\b/.test(normalize(request)))
          fail(
            "Indica qué debe quedar en la toma, por ejemplo «con música» o «sin voz».",
          );
        const eligible = (clipId: string) =>
          p.mode !== "fixture" && p.evidence?.[clipId]?.provider !== "fixture";
        const hasLaugh = (c: Piece) =>
          eligible(c.clipId) &&
          hasCompleteLaughter(
            catalog.clips.find((source) => source.clipId === c.clipId),
            c,
          );
        const keepLaugh = keepLaughterRequest(request);
        const findLaugh = request === "risa";
        const inThisShot = (keepLaugh || findLaugh) && hasLaugh(cut);
        if (keepLaugh && !inThisShot) {
          unconfirmed = true;
          notices.push(
            `No pude confirmar una risa completa en la toma ${shot}. Puedes escuchar esa grabación en Montaje.`,
          );
          continue;
        }
        if (inThisShot) mixed.add(windowKey(cut));
        if (inThisShot && cut.keepOriginalAudio) {
          notices.push(
            `La risa de la toma ${shot} ya se oye con el sonido original.`,
          );
          continue;
        }
        let next;
        try {
          next = suggestScene(
            edl,
            catalog,
            edl.acts.flat()[i].cutId,
            inThisShot ? "conserva la risa original" : request,
            findLaugh ? eligible : undefined,
          );
        } catch (error) {
          if (
            !findLaugh ||
            !(error instanceof Error) ||
            !error.message.startsWith("No hay un tramo")
          )
            throw error;
          const audible = cuts.findIndex(
            (c) => c.keepOriginalAudio && hasLaugh(c),
          );
          if (audible >= 0)
            notices.push(`La risa ya se oye en la toma ${audible + 1}.`);
          else {
            unconfirmed = true;
            notices.push(
              "No encontré una risa completa disponible para esa toma.",
            );
          }
          continue;
        }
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
            (archival || result.muteMusic ? " · sin música" : " · con música"),
        );
        break;
      }
      case "deduplicate":
      case "shorterFilm": {
        // Evaluate a combined request against one numbered timeline. The
        // review must point at the original positions even after a deletion.
        if (a !== tightening[0]) continue;
        if (tightening.some((step) => step.text || step.amount))
          fail("Pide el ajuste de duración sin parámetros.");
        const removeRepeats = pacingOps.has("deduplicate");
        const trim = pacingOps.has("shorterFilm");
        const result = tighterCut(working, acts, saved, uncovered, {
          removeRepeats,
          trim,
        });
        if (
          (removeRepeats && !result.removed) ||
          (trim && !result.trimmed && !result.removed)
        )
          return {
            answer:
              removeRepeats && !result.removed
                ? "No encontré repeticiones que pueda quitar con evidencia suficiente. Conservé el montaje."
                : "No encontré fotos ni fragmentos repetidos que pueda acortar conservando sus pausas y momentos. Conservé el montaje.",
            changes: [],
            hasUnconfirmedRequests: true,
          };
        acts = result.acts;
        changes.push(...result.changes);
        const remaining = acts
          .flat()
          .reduce((frames, piece) => frames + lengthOf(piece), 0);
        notices.push(
          `La prueba pasa de ${edl.durationFrames} a ${remaining} fotogramas (−${edl.durationFrames - remaining} f a 30 fps).`,
        );
        break;
      }
      case "hold": {
        if (amount < 0) fail("Indica cuánto tiempo añadir a la toma.");
        const clip = catalog.clips.find((c) => c.clipId === cut.clipId)!;
        const room = handles(cuts, i, editableFrames(clip)).after;
        const scoreRoom = editFrameLimit(p) - edl.durationFrames;
        const natural =
          reading(clip, cut)?.tail ??
          (i === cuts.length - 1 ? 30 : cut.keepOriginalAudio ? 24 : 18);
        // Preserve all other takes. A request for some space after an exchange
        // must not introduce the next recorded sentence or half a gesture.
        let limit = Math.min(room, scoreRoom);
        const dialogue = exchanges(clip);
        const nextVoice = dialogue.find((cue) => cue.inFrame >= cut.outFrame);
        if (nextVoice)
          limit = Math.min(limit, nextVoice.inFrame - cut.outFrame);
        let frames = amount || Math.min(limit, natural);
        // A detector can mark a reply late in overlapping crowd sound.
        // Three 100 ms samples of sustained activity justify a shorter try,
        // never a claim that the sound is speech. Explicit lengths still win.
        if (
          !amount &&
          frames > 9 &&
          cut.keepOriginalAudio &&
          nextVoice &&
          nextVoice.inFrame - cut.outFrame - frames < exchangePauseFrames &&
          dialogue.some(
            (cue) => cue.inFrame < cut.outFrame && cut.inFrame < cue.outFrame,
          )
        ) {
          const start = Math.ceil(cut.outFrame / 3);
          const activity = p.evidence?.[cut.clipId]?.levels?.slice(
            start,
            start + 3,
          );
          if (activity && /^[5-9a-f]{3}$/i.test(activity)) {
            frames = 9;
            notices.push(
              "Se oye actividad antes de una posible respuesta. Dejé una pausa breve. Escucha el final de la toma antes de aprobar.",
            );
          }
        }
        const cues = [
          ...(clip.moments ?? []),
          ...(clip.laughter ?? []),
          ...dialogue,
        ];
        for (const cue of cues.sort((a, b) => b.inFrame - a.inFrame)) {
          if (
            cue.inFrame < cut.outFrame + frames &&
            cue.outFrame > cut.outFrame + frames
          )
            frames = Math.min(frames, cue.inFrame - cut.outFrame);
        }
        if (frames <= 0 || frames > limit || (amount && frames !== amount))
          fail(
            "No hay margen suficiente después de la toma sin afectar a otra frase, gesto, pista o corte.",
          );
        acts = replaceAt(acts, i, { ...cut, outFrame: cut.outFrame + frames });
        changes.push(
          "Toma " +
            shot +
            " · " +
            frames +
            " fotogramas más al final, sin acortar otras tomas",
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
      case "passage": {
        const source = catalog.clips.find((c) => c.clipId === cuts[0]?.clipId);
        const start = sourceTime(text);
        if (amount || start === undefined || plan.actions.length !== 1)
          fail("Indica solo el inicio de la grabación, por ejemplo 1:09,40.");
        if (edl.keptMoment) throw Error(momentConflict);
        const range = source && recordingWindow(acts, source);
        if (!source || !range)
          throw new EditRequestError(
            "Solo puedes mover un tramo continuo de un vídeo más largo sin sonido ni fotos intercaladas.",
          );
        if (start === range.startFrame) break;
        const next = shiftRecording(acts, source, start, edl.keptMoment);
        if (!next)
          throw new EditRequestError(
            "El último inicio posible es " +
              cueTime(range.lastStartFrame) +
              ".",
            "read_project",
            "El inicio deja parte del tramo fuera de la grabación. Consulta recordingWindow.lastStartFrame en project.",
          );
        acts = next;
        changes.push(
          "Grabación completa · " +
            previewClock(start, start + range.durationFrames),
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
          editableFrames(source),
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
    if (before === editSnapshot(acts, finish)) {
      finish = previousFinish;
      changes.length = changeIndex;
      continue;
    }
    if (["hold", "shorten", "slip", "roll"].includes(op)) {
      const next = acts.flat();
      for (const [index, old] of cuts.entries()) {
        const updated = next[index];
        if (!updated || sameWindow(old, updated)) continue;
        // Retiming keeps the shot in the same slot, even when a slip
        // shares no source frames with the previous selection. A roll
        // can change both sides of the join. Follow either named mic.
        if (updated.clipId === old.clipId && mixed.has(windowKey(old)))
          mixed.add(windowKey(updated));
        if (!old.cutawayPhotoId) continue;
        const source = catalog.clips.find(
          (clip) => clip.clipId === old.clipId,
        )!;
        const image = catalog.clips.find(
          (clip) => clip.clipId === old.cutawayPhotoId,
        )!;
        const original = voicesOverPhoto(source, old, image);
        const covered = voicesOverPhoto(source, updated, image);
        if (original.length && !original.some((cue) => covered.includes(cue)))
          fail(
            "Ese ajuste dejaría la foto fuera de la voz original. Prueba menos fotogramas o quita la foto en Montaje.",
          );
      }
    }
    edl = proposedEdit(p, { acts });
  }
  finishMix();
  if (finish.reduceWind && !canReduceWind(p, acts, finish, !!edl.keptMoment)) {
    finish = withWind(finish, false);
    changes.push(
      "Quitar la reducción de viento al cambiar la grabación o la mezcla",
    );
  }
  const warning = unconfirmed ? { hasUnconfirmedRequests: true } : {};
  if (!changes.length || original === editSnapshot(acts, finish))
    return {
      ...warning,
      answer:
        notices.join("\n") ||
        plan.reply ||
        (plan.actions.length
          ? "El montaje ya tiene esos ajustes."
          : "¿Qué quieres cambiar en la película?"),
      changes: [],
    };
  if (
    previous &&
    (fieldMix(p) || expectedEditHash) &&
    editSnapshot(acts, finish) === editSnapshot(p.edl.acts, p.finish)
  )
    return {
      ...warning,
      answer: [savedEditNotice, ...notices].join("\n"),
      changes: [],
      restoredSaved: true,
    };
  if (expectedEditHash) checkPhotoDraft(p, acts);
  const candidate = {
    acts,
    ...(expectedEditHash && { expectedEditHash }),
    ...(uncovered.length ? { uncovered } : {}),
    finish: S.decodeUnknownSync(Finish, { onExcessProperty: "error" })(finish),
  };
  return {
    ...warning,
    answer: [
      previous
        ? "Actualicé la prueba con tus cambios."
        : "Preparé una prueba local. Tu versión guardada sigue intacta.",
      ...notices,
    ].join("\n"),
    changes,
    candidate,
  };
}
