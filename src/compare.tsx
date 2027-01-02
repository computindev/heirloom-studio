import { canCompareWind } from "./wind";
import { archivalSilence } from "./archival-silence";
import {
  bridgeAudition,
  photoRuns,
  closingMix,
  closingCue,
} from "./music-bridge";
import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  type Ref,
  useMemo,
  useRef,
  useState,
} from "react";
import { answerAudioCuts, endingRamp, musicPauses, pausedSource } from "./mix";
import {
  changedRanges,
  comparisonSide,
  indexTimeline,
  removedIntervals,
  type ReviewSide,
} from "./comparison";
import { clean, type Sequence } from "./arrange";
import type { DraftEdit } from "./draft";
import type { Project } from "./schemas/commands";
import { Preview } from "./workbench";
import type { RecordingLevelChange } from "./proposal-review";
import type { LevelPassage } from "./passage-media";
import { momentAt } from "./kept-moment";
import { timecode } from "./trim";

type Look = NonNullable<Project["finish"]>;
const base: Look = { color: "natural", dissolve: false, title: "", credit: "" };

function finishDescription(
  look: Look,
  onlyPhotos = false,
  photoEnding = false,
  unscored = false,
) {
  const reduction = (db: number) => (db ? "−" + db : "0") + " dB";
  return [
    { natural: "Color natural", sun: "Color cálido", silver: "Blanco y negro" }[
      look.color
    ],
    look.crossfade
      ? "Encadenado suave"
      : look.dissolve
        ? "Fundido a negro"
        : "Corte directo",
    look.title && "Título «" + look.title + "»",
    look.lowerTitle && look.title && "Título abajo",
    look.largeCards && (look.title || look.credit) && "Rótulos grandes",
    look.credit && "Crédito «" + look.credit + "»",
    !onlyPhotos &&
      !unscored &&
      "Música bajo el original " + reduction(look.duckDb ?? 14),
    !onlyPhotos && "Sonido original " + reduction(look.sourceReduction ?? 0),
    look.reduceWind && "Viento reducido",
    look.softenAmbience && "Ambiente suave al exportar",
    look.quietEnding &&
      (photoEnding
        ? "Cierre tranquilo al pasar a las fotos"
        : "Cierre tranquilo"),
    look.musicBridge && "Música suave entre las tomas",
    look.quietReturn && "Vuelta suave de la música",
  ]
    .filter(Boolean)
    .join(" · ");
}
type LevelAudition = { level: RecordingLevelChange; play?: boolean };
export type InspectMoment = (
  side: "saved" | "proposal",
  frame: number,
  audition?: LevelAudition,
) => void;

export function CompareEdits({
  p,
  acts,
  finish,
  cursor,
  onReview,
  savedPreview,
  fileReview,
  proposedAnswer,
  inspectRef,
}: {
  p: Project;
  acts: Sequence;
  savedPreview?: Sequence;
  proposedAnswer?: DraftEdit["keptMoment"];
  fileReview?: { open: DraftEdit; incoming: DraftEdit };
  inspectRef?: Ref<InspectMoment>;
  finish?: Look;
  onReview?: (side: ReviewSide) => void;
  cursor?: { shot: number; request: number; focus: (shot: number) => void };
}) {
  const openFinish = fileReview?.open.finish ?? p.finish;
  const current = useMemo(
    () => savedPreview ?? fileReview?.open.acts ?? clean(p.edl!),
    [p.edl, savedPreview, fileReview?.open.acts],
  );
  const photos = useMemo(
    () =>
      new Map(
        p
          .catalog!.clips.filter((c) => c.photo)
          .map((c) => [c.clipId, c.frames]),
      ),
    [p.catalog],
  );
  const before = useMemo(
    () => indexTimeline(current.flat(), photos),
    [current, photos],
  );
  const after = useMemo(
    () => indexTimeline(acts.flat(), photos),
    [acts, photos],
  );
  const changed = useMemo(() => changedRanges(before, after), [before, after]);
  const removed = useMemo(
    () => removedIntervals(before, after),
    [before, after],
  );
  const [removalIndex, chooseRemoval] = useState(0);
  const removal = removed[Math.min(removalIndex, removed.length - 1)];
  const cardSizeChanged = !!finish?.largeCards !== !!openFinish?.largeCards;
  const creditOnly =
    ((finish?.credit ?? "") !== (openFinish?.credit ?? "") ||
      (cardSizeChanged && !!finish?.credit.trim() && !finish?.title.trim())) &&
    (finish?.title ?? "") === (openFinish?.title ?? "") &&
    (!finish?.title || !!finish.lowerTitle === !!openFinish?.lowerTitle);
  const endingChanged =
    !!finish?.quietEnding !== !!openFinish?.quietEnding ||
    !!finish?.photoEnding !== !!openFinish?.photoEnding;
  const openMark = savedPreview
    ? undefined
    : fileReview
      ? fileReview.open.keptMoment
      : p.edl?.keptMoment;
  const newMark = savedPreview
    ? undefined
    : fileReview
      ? fileReview.incoming.keptMoment
      : (proposedAnswer ?? p.edl?.keptMoment);
  const openMic = useMemo(
    () => answerAudioCuts(current.flat(), openMark),
    [current, openMark],
  );
  const newMic = useMemo(
    () => answerAudioCuts(acts.flat(), newMark),
    [acts, newMark],
  );
  const pauses = useMemo(() => musicPauses(acts.flat()), [acts]);
  const firstReturn = pauses.find((w) => w.end < after.frames);
  // Start inside the pause, even when the first return is inside shot one.
  const returnCue =
    firstReturn && !!finish?.quietReturn !== !!openFinish?.quietReturn
      ? Math.max(firstReturn.start, firstReturn.end - 30)
      : undefined;
  const bridgeCue =
    !!finish?.musicBridge !== !!openFinish?.musicBridge
      ? bridgeAudition(newMic, photoRuns(newMic, p.catalog!.clips))?.frame
      : undefined;
  const first =
    changed[0] ??
    bridgeCue ??
    returnCue ??
    (creditOnly
      ? after.shots.at(-1)!.start
      : endingChanged
        ? (closingCue(finish, newMic, p.catalog!.clips) ??
          closingCue(openFinish, openMic, p.catalog!.clips) ??
          endingRamp(after.frames, pauses).start)
        : 0);
  const [open, setOpen] = useState(false);
  const [useNew, select] = useState(first < after.frames);
  const [position, setPosition] = useState(0);
  const [offset, startAt] = useState(0);
  const pairedLevel = useRef<RecordingLevelChange | undefined>(undefined);
  const [passage, setPassage] = useState<LevelPassage>();
  const [seekNumber, restart] = useState(0);
  const memory = useRef({ frame: first, mute: false, loop: false });
  const timeline = useNew ? after : before;
  const [side, setSide] = useState<ReviewSide>("closed");
  const clear = useEffectEvent(() => onReview?.("closed"));
  useEffect(() => () => clear(), []);
  function report(next: ReviewSide) {
    if (side !== next) {
      setSide(next);
      onReview?.(next);
    }
  }
  function counterpart(frame: number, fromProposal: boolean) {
    const level = pairedLevel.current;
    if (level) {
      const offset = frame - level[fromProposal ? "proposal" : "saved"].frame;
      if (offset >= 0 && offset < level.sourceOutFrame - level.sourceInFrame)
        return level[fromProposal ? "saved" : "proposal"].frame + offset;
    }
  }
  function follow(frame: number, toNew = false) {
    const proposedFrame = toNew ? frame : (counterpart(frame, false) ?? frame);
    const state = toNew
      ? "proposal"
      : comparisonSide(before, after, frame, proposedFrame);
    report(state);
    if (state === "different" || state === "missing") return;
    const shot = after.locate(proposedFrame).index + 1;
    if (cursor && cursor.shot !== shot) cursor.focus(shot);
  }
  function visit(toNew: boolean, time: number, audition?: LevelAudition) {
    pairedLevel.current = audition?.level;
    setPassage(
      audition?.play
        ? { level: audition.level, side: toNew ? "proposal" : "saved" }
        : undefined,
    );
    if (audition?.play) {
      document.dispatchEvent(new Event("heirloom:pause"));
      memory.current.mute = false;
    }
    const where = (toNew ? after : before).locate(time);
    select(toNew);
    startAt(where.offset);
    setPosition(where.index);
    restart((n) => n + 1);
    follow(where.frame, toNew);
  }
  function switchVersion(toNew: boolean) {
    if (toNew === useNew) return;
    const frame = memory.current.frame;
    const other = counterpart(frame, useNew);
    visit(
      toNew,
      other ?? frame,
      other !== undefined && pairedLevel.current
        ? { level: pairedLevel.current }
        : undefined,
    );
  }
  // Picking a shot explicitly, including via the browser agent, always
  // refers to the proposed edit. Following playback never causes a seek.
  useEffect(() => {
    if (open && cursor) visit(true, after.shots[cursor.shot - 1].start);
  }, [cursor?.request]);
  function jump(index: number) {
    setPosition(index);
    if (useNew) cursor?.focus(index + 1);
  }
  const panel = useRef<HTMLDetailsElement>(null);
  const requested = useRef<{
    toNew: boolean;
    frame: number;
    audition?: LevelAudition;
  } | null>(null);
  useImperativeHandle(inspectRef, () => (side, frame, audition) => {
    const element = panel.current;
    if (!element) return;
    const toNew = side === "proposal";
    if (open && element.open) visit(toNew, frame, audition);
    else {
      requested.current = { toNew, frame, audition };
      element.open = true;
    }
    element.querySelector("summary")?.focus();
    element.scrollIntoView({ block: "nearest" });
  });
  const sequence = useNew ? acts : current;
  const cuts = sequence.flat();
  const mark = useNew ? newMark : openMark;
  const protectedAt = mark ? momentAt(cuts, mark) : -1;
  const protectedFrame =
    mark && protectedAt >= 0
      ? timeline.shots[protectedAt].start +
        mark.inFrame -
        cuts[protectedAt].inFrame
      : -1;
  const look = (useNew ? finish : openFinish) ?? base;
  const closingReview = (useNew ? fileReview?.incoming : fileReview?.open)
    ?.closingReview;
  const draft = useMemo(
    () => ({ acts: sequence, finish: look, keptMoment: mark, closingReview }),
    [sequence, look, mark, closingReview],
  );
  const selected = Math.min(position, cuts.length - 1);
  const seconds = (timeline.frames / 30).toFixed(1);
  const archival = p.musicId === archivalSilence;
  const field = canCompareWind(p, sequence, look, !!mark);
  const onlyPhotos =
    (!!savedPreview || !!fileReview) &&
    cuts.every((c) => photos.has(c.clipId) && !c.keepOriginalAudio);

  return (
    <details
      className="compareEdits"
      ref={panel}
      onToggle={(e) => {
        const showing = e.currentTarget.open;
        if (showing) {
          document.dispatchEvent(new Event("heirloom:pause"));
          const target = requested.current;
          requested.current = null;
          visit(
            target?.toNew ?? useNew,
            target?.frame ?? memory.current.frame,
            target?.audition,
          );
        } else report("closed");
        setOpen(showing);
      }}
    >
      <summary>
        {open && cursor ? "Cerrar comparación" : "Comparar cortes y sonido"}
      </summary>
      {open && (
        <section aria-label="Comparación de montaje" className="stack">
          <div className="actions">
            <button
              type="button"
              aria-pressed={!useNew}
              onClick={() => switchVersion(false)}
            >
              {fileReview ? "Montaje abierto" : "Versión guardada"}
            </button>
            <button
              type="button"
              aria-pressed={useNew}
              onClick={() => switchVersion(true)}
            >
              {fileReview ? "Borrador del archivo" : "Propuesta"}
            </button>
            {changed.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  const next =
                    changed.find((t) => t > memory.current.frame) ?? changed[0];
                  visit(next < after.frames, next);
                }}
              >
                Siguiente tramo distinto
              </button>
            )}
            {protectedAt >= 0 && (
              <button
                type="button"
                onClick={() => visit(useNew, protectedFrame)}
              >
                {mark?.answer
                  ? useNew && proposedAnswer
                    ? "Ir a la respuesta elegida"
                    : "Ir a la respuesta protegida"
                  : "Ir a la toma protegida"}{" "}
                · {timecode(protectedFrame)}
              </button>
            )}
          </div>
          {removal && (
            <div className="actions">
              <label>
                Recorte que quieres comparar
                <select
                  value={removed.indexOf(removal)}
                  onChange={(event) => {
                    const index = Number(event.currentTarget.value);
                    chooseRemoval(index);
                    visit(false, removed[index].start);
                  }}
                >
                  {removed.map((item, index) => (
                    <option key={item.start} value={index}>
                      Toma {item.shot} · {timecode(item.start)} · −
                      {item.end - item.start} f
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" onClick={() => visit(false, removal.start)}>
                Ver fragmento retirado
              </button>
              <button type="button" onClick={() => visit(true, removal.join)}>
                {removal.join < after.frames
                  ? fileReview
                    ? "Ver unión en el borrador"
                    : "Ver unión en la propuesta"
                  : fileReview
                    ? "Ver final del borrador"
                    : "Ver final de la propuesta"}
              </button>
            </div>
          )}
          <small>
            {field
              ? "Una grabación continua"
              : (onlyPhotos ? "Foto " : "Toma ") +
                (selected + 1) +
                " de " +
                cuts.length}{" "}
            ·{" "}
            {onlyPhotos
              ? ""
              : cuts[selected].closingSound
                ? "Continúa la grabación"
                : cuts[selected].keepOriginalAudio
                  ? "Audio original"
                  : "Sin audio original"}{" "}
            {cuts[selected].keepOriginalAudio &&
              cuts[selected].originalReduction &&
              ` · −${cuts[selected].originalReduction} dB`}
            {!onlyPhotos && " · "}
            {archival
              ? "Silencio original"
              : cuts[selected].muteMusic
                ? "Sin música"
                : pausedSource(cuts[selected])
                  ? "Música con pausa"
                  : "Con música"}
            {cuts[selected].cutawayPhotoId && " · Foto sobre la grabación"}
            {side === "saved" &&
              cursor &&
              " · Editas la toma " + cursor.shot + " de la propuesta"}
            {side === "different" &&
              (fileReview
                ? " · La imagen cambia en el borrador"
                : " · La imagen cambia en la propuesta")}
            {side === "missing" &&
              (fileReview
                ? " · El borrador termina antes"
                : " · La propuesta termina antes")}
          </small>
          <Preview
            key={seekNumber}
            p={p}
            draft={draft}
            restoring={
              useNew &&
              !fileReview &&
              !savedPreview &&
              p.proposalSource === "history"
                ? p.proposalId
                : undefined
            }
            at={selected}
            jump={jump}
            memory={memory}
            initialOffset={offset}
            initialPassage={passage}
            onPosition={useNew ? undefined : follow}
          />
          <small>
            {seconds} s ·{" "}
            {!field && (
              <>
                {cuts.length} {onlyPhotos ? "fotos" : "tomas"} ·{" "}
              </>
            )}
            {finishDescription(
              look,
              onlyPhotos || archival,
              !!closingMix(look, useNew ? newMic : openMic, p.catalog!.clips),
              field,
            )}
          </small>
          <small>
            {field
              ? "Prueba con imagen ligera y sonido de exportación."
              : "Prueba con copias ligeras. Las transiciones y el acabado final se aplican al exportar."}
          </small>
        </section>
      )}
    </details>
  );
}
