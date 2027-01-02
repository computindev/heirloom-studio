import { ClosingTrial } from "./closing-trial";
import {
  carrySound,
  carried,
  validCarry,
  carryConflict,
  removeCarry,
  closingIdentity,
  recordingCuts,
  sameCarry,
} from "./closing-sound";
import { DraftPhotoPicker } from "./draft-photo-picker";
import { firstRecording } from "./first-recording";
import { voiceScope } from "./first-voice";
import { RecordingTrial } from "./recording-trial";
import { MusicPassage } from "./music-passage";
import { ClipPreview } from "./clip-explorer";
import { VoiceReplyReview } from "./voice-reply-review";
import { insertReply } from "./keep-reply";
import { canCompareWind, canReduceWind, windQuery, withWind } from "./wind";
import { momentUrl } from "./clip-search";
import { RecordingWindow } from "./recording-window";
import { archivalSilence } from "./archival-silence";
import {
  closingGain,
  closingMix,
  closingPhotos,
  connectedRecording,
  bridgeAudition,
  photoRuns,
  bridgeGain,
  bridgeCurves,
} from "./music-bridge";
import {
  creditLayout,
  creditTiming,
  finalImageFrames,
  openingTiming,
  openingLayout,
  retitle,
} from "./credit";
import { formats } from "./schemas/formats";
import {
  RecordingSuggestion,
  type ListeningSuggestion,
} from "./recording-suggestion";
import { DialoguePanel } from "./dialogue-panel";
import {
  recover,
  recoveryKey,
  checkedListening,
  sameDraftDecisions,
  type DraftEdit as Revision,
  type EditStep,
} from "./draft";
import { PrivateDraftFile } from "./private-draft-file";
import { ReturnedMarks } from "./returned-marks";
import { projectSignal } from "./agent/project-signal";
import { exportStatus } from "./export-state";
import {
  answerChoices,
  answerConflict,
  keepShot,
  momentAt,
  momentConflict,
  sameMoment,
} from "./kept-moment";
import { useAudition } from "./music/audition";
import { usePassageMedia, type LevelPassage } from "./passage-media";
import { scoreFor } from "./scores";
import { cutawayWindow } from "./cutaway";
import { clippedSpeech } from "./phrasing";
import { replaceAt } from "./cutting";
import {
  answerAudioCuts,
  attenuation,
  overlapsAnswer,
  endingGain,
  pausedSource,
  passageRun,
  bedVolume,
  musicPauses,
  quietReturnGain,
} from "./mix";
import { Suggestions, Trim, timecode } from "./trim";
import {
  useState,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
  type Ref,
} from "react";
import {
  Music2,
  Play,
  Pause,
  Undo2,
  Redo2,
  ArrowRight,
  ArrowLeft,
  Volume2,
  VolumeX,
  Clapperboard,
  Repeat1,
  StepBack,
  StepForward,
  Pin,
} from "lucide-react";
import {
  clean,
  continuousVideo,
  ideas,
  lengthOf,
  move,
  similar,
  type Sequence,
} from "./arrange";
import { changedRanges, indexTimeline } from "./comparison";
import type { Project } from "./schemas/commands";

type Finish = NonNullable<Project["finish"]>;
const media = (p: Project, id: string) => "/api/media/" + p.id + "/" + id;
const initial: Finish = {
  color: "natural",
  dissolve: false,
  title: "",
  credit: "",
};
const seconds = (n: number) => (n / 30).toFixed(1) + " s";
const labels = ["Apertura", "Desarrollo", "Cierre"];

function useMicReading(meterUrl: string | undefined) {
  const [measured, setMeasured] = useState<{
    url: string;
    audible?: boolean;
  }>();
  const pendingMeter = !!meterUrl && meterUrl !== measured?.url;
  useEffect(() => {
    if (!meterUrl) return;
    const controller = new AbortController();
    const signal = controller.signal;
    async function read(url: string) {
      let audible: boolean | undefined;
      try {
        const response = await fetch(url, {
          signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
        });
        if (response.ok) {
          const result = await response.json();
          if (typeof result.audible === "boolean") audible = result.audible;
        }
      } catch {
        /* A missing WAV leaves the ordinary rehearsal estimate. */
      }
      if (!signal.aborted) setMeasured({ url, audible });
    }
    void read(meterUrl);
    return () => controller.abort();
  }, [meterUrl]);
  const audible =
    meterUrl && measured?.url === meterUrl ? measured.audible : undefined;
  return {
    audible,
    pending: pendingMeter,
    unknown: !!meterUrl && !pendingMeter && audible === undefined,
  };
}
export type PreviewCursor = { frame: number; mute: boolean; loop: boolean };
export function Preview({
  p,
  draft,
  restoring,
  at,
  jump,
  auditionRef,
  transportRef,
  initialOffset = 0,
  initialPassage,
  onPosition,
  memory,
  onWindReady,
  preserveStillPosition = false,
}: {
  p: Project;
  draft: Pick<Revision, "acts" | "finish" | "keptMoment" | "closingReview">;
  restoring?: string;
  onWindReady?: (ready: boolean) => void;
  preserveStillPosition?: boolean;
  at: number;
  jump: (to: number) => void;
  auditionRef?: Ref<(shot: number, offset?: number, resume?: boolean) => void>;
  transportRef?: Ref<HTMLButtonElement>;
  initialOffset?: number;
  initialPassage?: LevelPassage;
  onPosition?: (frame: number) => void;
  memory?: { current: PreviewCursor };
}) {
  const video = useRef<HTMLVideoElement>(null),
    music = useRef<HTMLAudioElement>(null);
  const [passage, setPassage] = useState(initialPassage);
  const movieIn = passage?.level[passage.side].frame ?? 0;
  const movieEnd =
    passage &&
    movieIn + passage.level.sourceOutFrame - passage.level.sourceInFrame;
  const listenUntil = useRef(movieEnd);
  const [playing, play] = useState(!!initialPassage),
    [frame, seek] = useState(initialOffset),
    [mute, silence] = useState(memory?.current.mute ?? false),
    [loop, repeat] = useState(memory?.current.loop ?? false);
  useEffect(() => {
    const pause = () => play(false);
    document.addEventListener("heirloom:pause", pause);
    return () => document.removeEventListener("heirloom:pause", pause);
  }, []);
  const cuts = useMemo(() => draft.acts.flat(), [draft.acts]),
    cut = cuts[at],
    clip = p.catalog!.clips.find((c) => c.clipId === cut.clipId)!;
  // Metadata can arrive after a seek or a comparison switch. Keep the
  // latest request tied to its own interval through setup and cleanup.
  const selection = (index: number) => {
    const shot = cuts[index];
    return [index, shot.clipId, shot.inFrame, shot.outFrame].join("/");
  };
  const key = selection(at);
  const target = useRef({ key, frame: initialOffset });
  // Show only a frame from the active shot while the browser opens a new
  // proxy. A neighbouring moment in the same recording may be private.
  const still = clip.photo
    ? clip.keyframeIds[0]
    : clip.keyframeIds.find((_, i) => {
        const t = p.evidence?.[clip.clipId]?.sampleFrames?.[i];
        return t != null && t >= cut.inFrame && t < cut.outFrame;
      });
  const photo = cut.cutawayPhotoId
    ? p.catalog!.clips.find((c) => c.clipId === cut.cutawayPhotoId && c.photo)
    : undefined;
  const windowOnScreen = photo && cutawayWindow(cut, photo.frames);
  // A photo has no source clock. Map its longer hold to the existing
  // four-second silent proxy while keeping the soundtrack in movie time.
  const tail = cut.closingSound;
  const reduction = tail
    ? cuts[at - 1]?.originalReduction
    : cut.originalReduction;
  const rate =
    !tail && clip.photo && cut.outFrame > clip.frames
      ? clip.frames / cut.outFrame
      : 1;
  const sourceOrigin = tail ? cut.inFrame : (passage?.level.sourceInFrame ?? 0);
  const proxyTime = (offset: number) =>
    ((cut.inFrame + offset - sourceOrigin) * rate) / 30;
  const start = cuts.slice(0, at).reduce((n, c) => n + lengthOf(c), 0);
  const previousShot = useRef({ at, start, cut, photo: clip.photo });
  const total = cuts.reduce((n, x) => n + lengthOf(x), 0);
  const archival = p.musicId === archivalSilence;
  const checkedRecording =
    !passage && canCompareWind(p, draft.acts, draft.finish, !!draft.keptMoment);
  const hasScore =
    !archival &&
    !checkedRecording &&
    !tail &&
    !!p.grid?.musicHash &&
    !(passage && cut.muteMusic);
  const audition = useAudition(
    p.musicId,
    total,
    p.musicFrames,
    playing && hasScore,
    movieIn,
    movieEnd,
  );
  const sourceUrl = media(p, clip.proxyId);
  const excerptUrl =
    passage &&
    "/api/media/" +
      encodeURIComponent(p.id) +
      "/" +
      encodeURIComponent(clip.proxyId) +
      "?" +
      new URLSearchParams({
        listen: p.proposalId ?? "",
        clip: passage.level.clipId,
        from: String(passage.level.sourceInFrame),
        to: String(passage.level.sourceOutFrame),
      });
  const fieldSound = checkedRecording
    ? momentUrl(sourceUrl, clip.clipId, 0, p.targetFrames) +
      windQuery(p.run.id, !!draft.finish.reduceWind)
    : undefined;
  const tailUrl =
    tail &&
    sourceUrl +
      "?" +
      new URLSearchParams({
        closing: tail.clipId,
        ...(restoring && { restoring }),
        from: String(tail.inFrame),
        to: String(tail.outFrame),
      });
  const levelMedia = usePassageMedia(
    tailUrl ?? fieldSound ?? excerptUrl,
    excerptUrl && hasScore && !audition.recompose
      ? excerptUrl + "&score=" + passage!.side
      : undefined,
    tail
      ? closingIdentity(p, cut.clipId, tail, draft.closingReview)
      : fieldSound
        ? JSON.stringify(clip)
        : undefined,
  );
  // An explicitly filtered edit must never play an unfiltered proxy under
  // the same label, even if the underlying project became unavailable.
  const wantsWind = !!draft.finish.reduceWind && !passage;
  const videoUrl =
    tail || passage || fieldSound || wantsWind ? levelMedia.video : sourceUrl;
  useEffect(() => {
    onWindReady?.(!!fieldSound && !!videoUrl && !!draft.finish.reduceWind);
  }, [onWindReady, fieldSound, videoUrl, draft.finish.reduceWind]);
  useEffect(() => {
    if (levelMedia.failed) play(false);
  }, [levelMedia.failed]);
  const scoreTime = (pos: number) => (pos - movieIn) / 30;
  const size = lengthOf(cut),
    pos = start + frame;
  const reportPosition = useEffectEvent((frame: number) => onPosition?.(frame));
  // Keep the comparison playhead in movie time even if an insertion
  // changes shot numbers. Refresh without rendering the parent per frame.
  useEffect(() => {
    if (memory) memory.current = { frame: pos, mute, loop };
    reportPosition(pos);
  }, [memory, pos, mute, loop]);
  const finish = draft.finish;
  // The picture stays on its own shot. The score follows the full microphone
  // interval used by the exporter, including pauses across picture edits.
  const recordings = useMemo(
    () => answerAudioCuts(recordingCuts(cuts), draft.keptMoment),
    [cuts, draft.keptMoment],
  );
  const clock = useMemo(
    () => (recordings === cuts ? undefined : indexTimeline(recordings)),
    [recordings, cuts],
  );
  const recording = clock?.locate(start).index ?? at;
  const recordingStart = clock?.shots[recording].start ?? start;
  const pauses = useMemo(() => musicPauses(cuts), [cuts]);
  // A kept microphone can contain silence. Check the same stereo interval
  // as export on both sides of an audition before starting its score.
  const runs = useMemo(
    () => (finish.duckDb !== 0 ? photoRuns(recordings, p.catalog!.clips) : []),
    [finish.duckDb, recordings, p.catalog],
  );
  const run = finish.musicBridge
    ? runs.find((r) => r.first <= recording && recording < r.after)
    : undefined;
  function meterFor(index: number | undefined, ordinaryEdge = false) {
    if (index === undefined) return;
    const anchor = recordings[index];
    const source = p.catalog!.clips.find((c) => c.clipId === anchor.clipId)!;
    return (
      media(p, source.proxyId) +
      "?micIn=" +
      anchor.inFrame +
      "&micOut=" +
      anchor.outFrame +
      (ordinaryEdge &&
      finish.softenAmbience &&
      !overlapsAnswer(anchor, draft.keptMoment) &&
      !connectedRecording(recordings, index)
        ? "&ordinaryAmbience=1"
        : "")
    );
  }
  const probeRun = finish.musicBridge
    ? (run ?? runs.find((r) => r.first === recording + 1))
    : undefined;
  const closing = useMemo(
    () => closingMix(finish, recordings, p.catalog!.clips),
    [finish, recordings, p.catalog],
  );
  const closingStill =
    closing && recording > closing.before ? closing : undefined;
  const leftMic = useMicReading(
    meterFor(closingStill?.before ?? probeRun?.before, true),
  );
  const rightMic = useMicReading(meterFor(probeRun?.after, true));
  const meterUrl =
    cut.keepOriginalAudio &&
    !cut.muteMusic &&
    (quietReturnGain(pauses, recordingStart) < 1 ||
      pauses.some(
        (w) =>
          recordingStart < w.end &&
          w.end < recordingStart + lengthOf(recordings[recording]),
      ) ||
      closing?.before === recording ||
      runs.some((r) => r.before === recording || r.after === recording))
      ? meterFor(recording)
      : undefined;
  const currentMic = useMicReading(meterUrl);
  const curves = useMemo(
    () =>
      run
        ? bridgeCurves(
            [run],
            (i) => !!(i === run.after ? rightMic.audible : leftMic.audible),
          )
        : [],
    [run, leftMic.audible, rightMic.audible],
  );
  const pendingMeter =
    currentMic.pending ||
    (!!closingStill && leftMic.pending) ||
    (!!run && (leftMic.pending || rightMic.pending));
  const unknownMeter =
    currentMic.unknown ||
    (!!closingStill && leftMic.unknown) ||
    (!!run && (leftMic.unknown || rightMic.unknown));
  const duck = cut.keepOriginalAudio && currentMic.audible !== false;
  const volume = (delta: number) =>
    0.8 *
    Math.min(
      duck ? attenuation(finish.duckDb) : 1,
      finish.quietEnding ? endingGain(total, start + delta, pauses) : 1,
      bridgeGain(curves, start + delta, finish.duckDb),
      closingGain(leftMic.audible ? closingStill : undefined, start + delta),
      finish.quietReturn ? quietReturnGain(pauses, start + delta) : 1,
    ) *
    bedVolume(pauses, start + delta);
  const titleTiming = useMemo(
    () =>
      openingTiming(
        total,
        draft.acts.flat(),
        (id) => p.catalog!.clips.find((c) => c.clipId === id)?.frames,
        finish.lowerTitle,
      ),
    [total, draft.acts, p.catalog, finish.lowerTitle],
  );
  const activeTitle = pos < titleTiming.length ? finish.title : "";
  // Hold an editable heading at the opening when the family pauses to
  // change the words. Match drawtext's fade during actual playback.
  const titleAlpha = playing
    ? Math.min(
        1,
        pos / titleTiming.fade,
        (titleTiming.length - pos) / titleTiming.fade,
      )
    : 1;
  const { width, height } = formats[p.format ?? "wide"];
  const titleCard = useMemo(
    () =>
      openingLayout(
        activeTitle,
        width,
        height,
        finish.largeCards,
        finish.lowerTitle,
      ),
    [activeTitle, finish.largeCards, finish.lowerTitle, width, height],
  );
  const credit = useMemo(
    () => creditLayout(finish.credit, width, height, finish.largeCards),
    [finish.credit, finish.largeCards, width, height],
  );
  const last = useMemo(
    () =>
      finalImageFrames(
        draft.acts.flat(),
        (id) => p.catalog!.clips.find((c) => c.clipId === id)?.frames,
      ),
    [draft.acts, p.catalog],
  );
  const { start: onset, fade } = creditTiming(total, last);
  useEffect(() => {
    video.current!.volume = attenuation(
      (finish.sourceReduction ?? 0) + (reduction ?? 0),
    );
  }, [finish.sourceReduction, reduction]);
  useEffect(() => {
    const v = video.current!,
      a = music.current;
    const previous = previousShot.current;
    previousShot.current = { at, start, cut, photo: clip.photo };
    if (target.current.key !== key) {
      // A picture-only swap (including undo) keeps the paused movie frame.
      const sameSlot =
        preserveStillPosition &&
        previous.photo &&
        clip.photo &&
        previous.at === at &&
        previous.start === start &&
        previous.cut.inFrame === cut.inFrame &&
        previous.cut.outFrame === cut.outFrame;
      target.current = { key, frame: sameSlot ? frame : 0 };
    }
    // The timecode is an edit coordinate, independent of how soon a proxy
    // can decode. A second step before loadedmetadata must start from here.
    seek(target.current.frame);
    function load() {
      if (target.current.key !== key) return;
      const offset = target.current.frame;
      v.playbackRate = rate;
      v.currentTime = proxyTime(offset);
    }
    if (v.readyState) load();
    else v.addEventListener("loadedmetadata", load);
    return () => {
      v.removeEventListener("loadedmetadata", load);
      v.pause();
      a?.pause();
    };
  }, [key, videoUrl]);
  useEffect(() => {
    const v = video.current!,
      a = hasScore ? music.current : null;
    let tick = 0,
      stale = false;
    const readPosition = () => {
      const offset = Math.max(
        0,
        Math.round((v.currentTime * 30) / rate) - cut.inFrame + sourceOrigin,
      );
      // AAC may pad the final packet. Hold the last shared picture until the
      // bounded resource ends, even with the ordinary shot loop enabled.
      return listenUntil.current === undefined
        ? offset
        : Math.min(offset, listenUntil.current - start - 1);
    };
    // A background tab can stop receiving animation frames while audio
    // continues. Pause both sources immediately, even during score setup.
    const stop = () => {
      stale = true;
      cancelAnimationFrame(tick);
      v.pause();
      a?.pause();
      play(false);
    };
    const pauseHidden = () => {
      if (document.hidden) stop();
    };
    const reachedEnd = () => {
      const end = listenUntil.current;
      if (stale || end === undefined || !v.ended) return false;
      const last = end - start - 1;
      listenUntil.current = undefined;
      stop();
      target.current = { key, frame: last };
      v.currentTime = proxyTime(last);
      seek(last);
      return true;
    };
    const next = () => {
      if (stale || reachedEnd()) return;
      const delta = readPosition();
      if (delta >= size || v.ended) {
        v.pause();
        a?.pause();
        if (loop) {
          if (fieldSound) target.current = { key, frame: 0 };
          v.currentTime = proxyTime(0);
          seek(0);
          if (a) a.currentTime = scoreTime(start);
          v.play()
            .then(() => {
              if (!stale) tick = requestAnimationFrame(next);
            })
            .catch(() => {
              if (!stale) play(false);
            });
        } else if (at + 1 < cuts.length) jump(at + 1);
        else {
          play(false);
          jump(0);
          v.currentTime = proxyTime(0);
          seek(0);
        }
        return;
      }
      if (fieldSound) target.current = { key, frame: delta };
      seek(delta);
      if (a && v.readyState >= 3) {
        a.volume = volume(delta);
        const t = scoreTime(start + delta);
        if (Math.abs(a.currentTime - t) > 0.14) a.currentTime = t;
        if (a.paused && !a.ended) a.play().catch(() => {});
      } else a?.pause();
      tick = requestAnimationFrame(next);
    };
    if (playing) {
      document.addEventListener("visibilitychange", pauseHidden);
      window.addEventListener("pagehide", stop);
      if (listenUntil.current !== undefined)
        v.addEventListener("ended", reachedEnd);
      pauseHidden();
    }
    if (
      playing &&
      !stale &&
      videoUrl &&
      (audition.ready || !hasScore) &&
      !pendingMeter
    ) {
      if (a) {
        a.currentTime = scoreTime(start + frame);
        a.volume = volume(frame);
      }
      v.play()
        .then(() => {
          if (!stale) next();
        })
        .catch(() => {
          if (!stale) play(false);
        });
    }
    return () => {
      stale = true;
      cancelAnimationFrame(tick);
      document.removeEventListener("visibilitychange", pauseHidden);
      window.removeEventListener("pagehide", stop);
      v.removeEventListener("ended", reachedEnd);
      v.pause();
      a?.pause();
    };
  }, [
    at,
    draft,
    fieldSound,
    videoUrl,
    hasScore,
    playing,
    loop,
    audition.ready,
    audition.url,
    pendingMeter,
    curves,
    leftMic.audible,
    duck,
  ]);
  function locate(n: number, resume = false) {
    listenUntil.current = undefined;
    setPassage(undefined);
    play(resume);
    let i = 0;
    while (i < cuts.length - 1 && n >= lengthOf(cuts[i]))
      n -= lengthOf(cuts[i++]);
    target.current = { key: selection(i), frame: n };
    seek(n);
    if (i !== at) jump(i);
    else if (!passage && video.current!.readyState)
      video.current!.currentTime = proxyTime(n);
  }
  useImperativeHandle(auditionRef, () => (shot, offset = 0, resume = true) => {
    document.dispatchEvent(new Event("heirloom:pause"));
    if (resume && audition.failed) audition.retry();
    // Audition the transition even if the owner was looping one shot.
    repeat(false);
    locate(
      cuts.slice(0, shot).reduce((n, c) => n + lengthOf(c), offset),
      resume,
    );
  });
  return (
    <div className="rush">
      <div className="monitor" data-format={p.format} data-tone={finish.color}>
        <video
          ref={video}
          playsInline
          muted={archival || mute || (!tail && !cut.keepOriginalAudio)}
          preload="auto"
          poster={!passage && still ? media(p, still) : undefined}
          src={videoUrl}
          aria-label="Prueba de montaje"
        />
        {photo &&
          windowOnScreen &&
          (!passage ||
            (levelMedia.video &&
              frame >= windowOnScreen.start &&
              frame < windowOnScreen.end)) && (
            <img
              key={photo.clipId}
              className="cutawayStill"
              src={media(p, photo.keyframeIds[1])}
              alt={"Foto sobre la grabación · " + photo.description}
              hidden={
                frame < windowOnScreen.start || frame >= windowOnScreen.end
              }
            />
          )}
        {titleCard ? (
          <strong
            className="filmCredit openingTitle"
            style={{
              opacity: titleAlpha,
              ...(finish.lowerTitle
                ? { bottom: `${(100 * titleCard.bottom) / height}%` }
                : { top: "76%", transform: "translate(-50%, -50%)" }),
              fontSize: `${(100 * titleCard.size) / width}cqw`,
              padding: `${(100 * titleCard.padding) / width}cqw`,
            }}
          >
            {titleCard.text}
          </strong>
        ) : (
          activeTitle && (
            <strong style={{ opacity: titleAlpha }}>{activeTitle}</strong>
          )
        )}
        {credit && pos > onset && (
          <div
            className="filmCredit"
            style={{
              fontSize: `${(100 * credit.size) / width}cqw`,
              padding: `${(100 * credit.padding) / width}cqw`,
              bottom: `${(100 * credit.bottom) / height}%`,
              opacity: Math.min(1, (pos - onset) / fade, (total - pos) / fade),
            }}
          >
            {credit.text}
          </div>
        )}
        <span>
          {loop
            ? "En bucle"
            : fieldSound
              ? draft.finish.reduceWind
                ? "Viento reducido"
                : "Sin filtro"
              : "Prueba local"}{" "}
          · {at + 1}/{cuts.length}
        </span>
      </div>
      {p.grid?.musicHash && hasScore && (
        <audio
          ref={music}
          muted={mute || !!cut.muteMusic}
          preload="metadata"
          src={
            audition.recompose
              ? audition.url
              : passage
                ? levelMedia.score
                : media(p, p.grid.musicHash)
          }
        />
      )}
      {levelMedia.pending && (
        <small role="status">
          {fieldSound || tail
            ? "Preparando el sonido de la película…"
            : "Preparando el fragmento compartido…"}
        </small>
      )}
      {wantsWind && !fieldSound && (
        <div role="alert">
          No pude verificar esta grabación. Recupera los archivos o desmarca
          «Reducir viento».
        </div>
      )}
      {levelMedia.failed && (
        <div role="alert">
          {fieldSound || tail
            ? "No pude verificar la imagen y el sonido de la toma. Comprueba los archivos e inténtalo de nuevo."
            : "No se pudo preparar el fragmento compartido."}{" "}
          <button
            type="button"
            onClick={() => {
              levelMedia.retry();
              play(true);
            }}
          >
            Reintentar fragmento
          </button>
        </div>
      )}
      {pendingMeter && (
        <small role="status">Comprobando el nivel de la grabación…</small>
      )}
      {((run && rightMic.audible === false) ||
        (closingStill && leftMic.audible === false)) && (
        <small>
          Esta entrada conserva la música habitual porque la grabación es
          silenciosa o ya tiene un fundido de ambiente.
        </small>
      )}
      {unknownMeter && (
        <small>
          Mezcla aproximada. No se pudo medir esta grabación para la prueba.
        </small>
      )}
      {audition.preparing && (
        <small role="status">Preparando la música para esta duración…</small>
      )}
      {audition.failed && (
        <div role="alert">
          No se pudo preparar la música para la prueba.{" "}
          <button
            type="button"
            onClick={() => {
              audition.retry();
              play(true);
            }}
          >
            Reintentar música
          </button>
        </div>
      )}
      <div className="transport">
        <button
          ref={transportRef}
          aria-label={playing ? "Pausar montaje" : "Reproducir montaje"}
          onClick={() => {
            if (playing) return play(false);
            document.dispatchEvent(new Event("heirloom:pause"));
            if (passage && listenUntil.current === undefined)
              return locate(pos, true);
            if (audition.failed) audition.retry();
            if (levelMedia.failed) levelMedia.retry();
            play(true);
          }}
        >
          {playing ? <Pause /> : <Play fill="currentColor" />}
        </button>
        <span className="tc">{timecode(pos)}</span>
        <input
          type="range"
          aria-label="Posición del montaje"
          min={0}
          max={total - 1}
          value={pos}
          onChange={(e) => locate(Number(e.target.value))}
        />
        <span className="tcEnd">{seconds(total)}</span>
        <button
          aria-label="Fotograma anterior"
          disabled={pos === 0}
          onClick={() => locate(pos - 1)}
        >
          <StepBack />
        </button>
        <button
          aria-label="Fotograma siguiente"
          disabled={pos >= total - 1}
          onClick={() => locate(pos + 1)}
        >
          <StepForward />
        </button>
        <button
          aria-label="Repetir toma"
          title="Repetir toma"
          aria-pressed={loop}
          onClick={() => repeat(!loop)}
        >
          <Repeat1 />
        </button>
        {!archival && (
          <button
            aria-label={mute ? "Activar sonido" : "Silenciar prueba"}
            onClick={() => silence(!mute)}
          >
            {mute ? <VolumeX /> : <Volume2 />}
          </button>
        )}
      </div>
    </div>
  );
}
export function HearAnswer({
  p,
  answer,
  original,
}: {
  p: Project;
  answer: NonNullable<Revision["keptMoment"]>;
  original: NonNullable<Project["catalog"]>["clips"][number];
}) {
  const [open, listen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => listen(false);
    const hide = () => {
      if (document.hidden) close();
    };
    document.addEventListener("heirloom:pause", close);
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("heirloom:pause", close);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [open]);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          if (!open) document.dispatchEvent(new Event("heirloom:pause"));
          listen(!open);
        }}
      >
        <Play size={16} aria-hidden />
        {open ? "Cerrar fragmento" : "Oír original"} ·{" "}
        {timecode(answer.inFrame)} – {timecode(answer.outFrame)}
      </button>
      {open && (
        <div className="answerPreview">
          <ClipPreview
            clip={original}
            src={media(p, original.proxyId)}
            frame={answer.inFrame}
            outFrame={answer.outFrame}
            captions
            excerptOnly
          />
        </div>
      )}
    </>
  );
}

export function Workbench({
  p,
  save,
  disabled,
  dirty,
  listening,
  voiceOrigin,
}: {
  voiceOrigin?: string;
  listening?: ListeningSuggestion;
  p: Project;
  save: (draft: Revision) => void;
  disabled: boolean;
  dirty: (active: boolean) => void;
}) {
  const archival = p.musicId === archivalSilence;
  const original: Revision = {
    name: "Original",
    keptMoment: p.edl!.keptMoment,
    acts: clean(p.edl!),
    finish: p.finish ?? initial,
    missing: [],
  };
  const [stack, history] = useState([{ edit: original, selection: 0 }]),
    [cursor, setCursor] = useState(0);
  const [at, jump] = useState(0),
    [text, type] = useState(""),
    [request, ask] = useState("");
  const active = stack[cursor].edit,
    cuts = useMemo(() => active.acts.flat(), [active.acts]),
    finish = active.finish;
  const [closingIssue, setClosingIssue] = useState("");
  const [windReady, setWindReady] = useState(false);
  const fine = useRef<HTMLDetailsElement>(null);
  const level = useRef<HTMLSelectElement>(null);
  const pauses = useMemo(() => musicPauses(cuts), [cuts]);
  const cursorFrame = useRef(0);
  const run = passageRun(cuts, at);
  const recordings = useMemo(
    () => answerAudioCuts(recordingCuts(cuts), active.keptMoment),
    [cuts, active.keptMoment],
  );
  const closing = closingPhotos(recordings, p.catalog!.clips, finish.duckDb);
  function auditionFrame(frame: number) {
    const shot = indexTimeline(cuts).locate(frame);
    audition.current?.(shot.index, shot.offset);
  }
  const bridgeRun =
    finish.duckDb === 0
      ? undefined
      : bridgeAudition(recordings, photoRuns(recordings, p.catalog!.clips));
  const audition = useRef<
    ((shot: number, offset?: number, resume?: boolean) => void) | null
  >(null);
  const mark = active.keptMoment;
  const options = useMemo(
    () => ideas(p, request, active),
    [p, request, active],
  );
  const sound = carried(cuts);
  const originalSound = carried(original.acts.flat());
  const soundConflict =
    !validCarry(p.catalog!, cuts, mark) ||
    (!!sound && !sameCarry(sound, originalSound) && !active.closingReview);
  const protectedAt = mark ? momentAt(cuts, mark) : -1;
  const conflict =
    !!mark &&
    (protectedAt < 0 ||
      (!mark.answer &&
        !sameMoment(mark, original.keptMoment) &&
        cuts[protectedAt].outFrame !== mark.outFrame));
  const conflictNotice = mark?.answer
    ? answerConflict
    : archival
      ? "Este cambio altera los fotogramas de la toma protegida. Conserva sus límites o cambia la protección en Montaje."
      : momentConflict;
  const clips = p.catalog!.clips;
  const byId = new Map(clips.map((c) => [c.clipId, c]));
  const selected = byId.get(cuts[at].clipId)!;
  const [answerContext, setAnswerContext] = useState(false);
  const answers = useMemo(
    () =>
      archival ||
      p.mode === "fixture" ||
      p.evidence?.[selected.clipId]?.provider === "fixture" ||
      p.indexErrors?.[selected.clipId]
        ? []
        : answerChoices(cuts, at, selected, answerContext),
    [
      archival,
      p.mode,
      p.evidence,
      p.indexErrors,
      selected,
      cuts,
      at,
      answerContext,
    ],
  );
  const protectedOffset =
    mark && protectedAt >= 0 ? mark.inFrame - cuts[protectedAt].inFrame : 0;
  const missed = clips.filter(
    (c) => c.moments?.length && !cuts.some((x) => x.clipId === c.clipId),
  ).length;
  let continuous = cuts.length > 1;
  let repeated = false;
  for (let i = 1; i < cuts.length; i++) {
    const previous = cuts[i - 1],
      next = cuts[i],
      clip = byId.get(next.clipId)!;
    if (continuousVideo(previous, next, clip)) continue;
    continuous = false;
    if (similar(byId.get(previous.clipId)!, clip)) repeated = true;
  }
  const unchangedPassage =
    continuous &&
    options.length === 1 &&
    changedRanges(indexTimeline(cuts), indexTimeline(options[0].acts.flat()))
      .length === 0;
  const missing =
    unchangedPassage && request ? options[0].missing : active.missing;
  const visibleOptions = unchangedPassage ? [] : options;
  const note = continuous
    ? "Los tres actos siguen el orden de la grabación original."
    : repeated
      ? "Hay tomas consecutivas parecidas. Prueba otro orden."
      : missed && !mark
        ? missed + " tomas con gestos fuera de esta versión. Prueba Cerca."
        : p.grid?.beats.length
          ? "Pulsos de la pista marcados en la línea de tiempo."
          : "Arrastra las tomas para probar otro orden.";
  const total = cuts.reduce((n, x) => n + lengthOf(x), 0);
  const changed = cursor !== 0;
  const offerClosing = useMemo(
    () =>
      !changed &&
      !disabled &&
      !p.proposal &&
      !p.proposalId &&
      p.output?.receipt?.final.passed &&
      p.output.revision === p.revision &&
      p.run.status === "succeeded" &&
      p.edl!.durationFrames <= 1800 &&
      cuts.length <= 40
        ? carrySound(p, active.acts, mark)
        : undefined,
    [p, active, changed, disabled, mark, cuts],
  );
  const gaps = useMemo(
    () => clippedSpeech(active.acts, p.catalog!),
    [active.acts, p.catalog],
  );
  const recording = useMemo(
    () =>
      voiceOrigin && voiceOrigin === voiceScope(p, 1)
        ? firstRecording(p)
        : undefined,
    [voiceOrigin, p],
  );
  const [checked, finishCheck] = useState(false);
  const entrance = pauses.find((w) => w.end < total);
  const unscored = pauses.reduce((n, w) => n + w.end - w.start, 0);
  const silent = unscored === total && cuts.every((c) => !c.keepOriginalAudio);
  const [saved, offer] = useState<Revision>();
  const [older, setOlder] = useState<string>();
  const [reviewingFile, setReviewingFile] = useState(false);
  const transport = useRef<HTMLButtonElement>(null);
  const [storageError, setStorageError] = useState(false);
  const key = recoveryKey(p);
  const edited = useRef(false);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(key);
      if (raw) {
        const found = recover(p, raw);
        if (found?.closingReview) {
          let current = true;
          void checkedListening(p, found)
            .catch(() => false)
            .then((ok) => {
              if (!current) return;
              if (!edited.current) {
                if (ok) offer(found);
                else setOlder(raw);
              }
              finishCheck(true);
            });
          return () => {
            current = false;
          };
        }
        if (found) offer(found);
        else {
          setOlder(raw);
          offer(recover(p, raw, true));
        }
      }
    } catch {
      setStorageError(true);
    }
    finishCheck(true);
  }, [key]);
  function discard() {
    offer(undefined);
    setOlder(undefined);
    try {
      sessionStorage.removeItem(key);
    } catch {
      setStorageError(true);
    }
  }
  useEffect(() => {
    if (!changed) {
      if (edited.current) discard();
      return;
    }
    edited.current = true;
    offer(undefined);
    setOlder(undefined);
    try {
      sessionStorage.setItem(
        key,
        JSON.stringify({
          acts: active.acts,
          durationFrames: total,
          finish: active.finish,
          keptMoment: active.keptMoment ?? null,
          closingReview: active.closingReview,
          revision: p.revision,
          catalogHash: p.edl!.catalogHash,
        }),
      );
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [key, active, changed]);
  useEffect(() => {
    dirty(changed || !!saved || !!older || reviewingFile);
    if (!changed) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed, saved, older, reviewingFile, dirty]);
  function append(steps: EditStep[], openSelection = at) {
    // The first entry is always the project's saved edit. Keep the open
    // selection and its undo history when a file supplies a previous step.
    const updates = [
      ...stack.slice(0, cursor),
      { edit: active, selection: openSelection },
      ...steps,
    ];
    if (updates.length > 80) updates.splice(1, updates.length - 80);
    setClosingIssue("");
    history(updates);
    setCursor(updates.length - 1);
    jump(updates[updates.length - 1].selection);
  }
  function commit(next: Revision, target = 0, remove = false) {
    if (
      next.finish.reduceWind &&
      !canReduceWind(p, next.acts, next.finish, !!next.keptMoment)
    )
      next = { ...next, finish: withWind(next.finish, false) };
    if (
      sound &&
      !remove &&
      (!sameCarry(sound, carried(next.acts.flat())) ||
        !validCarry(p.catalog!, next.acts.flat(), next.keptMoment))
    ) {
      setClosingIssue(carryConflict);
      return;
    }
    setClosingIssue("");
    if (sound && !remove && active.closingReview)
      next = { ...next, closingReview: active.closingReview };
    append([{ edit: next, selection: target }]);
  }
  const finishWith = (patch: Partial<Finish>) =>
    commit({ ...active, finish: { ...finish, ...patch } }, at);
  function reorder(from: number, to: number) {
    const acts = move(active.acts, from, to);
    if (acts !== active.acts)
      commit({ ...active, name: "Mi versión", acts }, to);
  }
  function adjust(acts: Sequence, target: number) {
    if (acts !== active.acts)
      commit({ ...active, name: "Mi versión", acts }, target);
  }

  let offset = 0,
    index = 0;
  return (
    <section className="bench">
      {voiceOrigin &&
        checked &&
        !changed &&
        !saved &&
        !older &&
        !reviewingFile &&
        !storageError &&
        !disabled && (
          <div id="sonido-original">
            {recording ? (
              <RecordingTrial
                key={projectSignal(p)}
                p={p}
                plan={recording}
                origin={voiceOrigin}
                focusOnOpen={stack.length === 1}
                apply={() => {
                  audition.current?.(recording.first, 0, false);
                  commit(
                    {
                      ...active,
                      name: "Sonido original",
                      acts: recording.acts,
                    },
                    recording.first,
                  );
                  transport.current?.focus();
                }}
              />
            ) : (
              <p role="status">
                La prueba ya no está disponible para esta versión. Vuelve al
                resumen para ver las opciones actuales.
              </p>
            )}
          </div>
        )}
      <VoiceReplyReview
        p={p}
        blocked={
          disabled ||
          !!p.proposal ||
          !!p.proposalId ||
          !!p.stories?.length ||
          stack.length > 1 ||
          !!saved ||
          !!older ||
          storageError
        }
        apply={(placement) =>
          commit(
            {
              ...active,
              name: "Voz añadida",
              acts: insertReply(active.acts, placement),
            },
            placement.after,
          )
        }
      />
      {(saved || older) && (
        <div className="recovery" role="status">
          <div>
            <b>
              {older
                ? "El proyecto cambió en otra sesión"
                : "Quedó un montaje sin exportar"}
            </b>
            <small>
              {older &&
                (saved
                  ? "Puedes recuperar los cortes anteriores como borrador. Se mantiene la protección de la versión actual. "
                  : "El catálogo o la duración ya no coinciden. Puedes guardar una copia de las decisiones. ")}
              Si empiezas otro borrador, se reemplazará el de esta pestaña.
            </small>
          </div>
          {older && (
            <a
              className="btn"
              download="borrador-heirloom.json"
              href={
                "data:application/json;charset=utf-8," +
                encodeURIComponent(older)
              }
            >
              Descargar borrador
            </a>
          )}
          <button onClick={() => discard()}>Descartar borrador</button>
          {saved && (
            <button className="primary" onClick={() => commit(saved, 0, true)}>
              Recuperar borrador
            </button>
          )}
        </div>
      )}
      <div className="desk">
        <Preview
          p={p}
          draft={active}
          transportRef={transport}
          preserveStillPosition
          onWindReady={setWindReady}
          onPosition={(frame) => {
            cursorFrame.current = frame;
          }}
          at={at}
          jump={jump}
          auditionRef={audition}
        />
        <div className="recipes">
          <div className="eyebrow">
            <Clapperboard size={16} /> Director local
          </div>
          <h2>¿Qué quieres recordar?</h2>
          {mark && (
            <div className="keptPosition" role="status">
              {conflict ? (
                <strong>{conflictNotice}</strong>
              ) : (
                <>
                  <button
                    title={
                      mark.answer
                        ? "Ir al inicio de la respuesta protegida"
                        : "Ir a la toma protegida en la película"
                    }
                    onClick={() =>
                      mark.answer
                        ? audition.current?.(
                            protectedAt,
                            protectedOffset,
                            false,
                          )
                        : jump(protectedAt)
                    }
                  >
                    <Pin size={15} />
                    {mark.answer
                      ? "Respuesta protegida"
                      : "Toma protegida"} ·{" "}
                    {timecode(
                      cuts
                        .slice(0, protectedAt)
                        .reduce((n, c) => n + lengthOf(c), protectedOffset),
                    )}
                  </button>
                  <small>
                    Original {timecode(mark.inFrame)} –{" "}
                    {timecode(mark.outFrame)} ·{" "}
                    {archival ? (
                      "silencio original"
                    ) : (
                      <>
                        {mark.keepOriginalAudio
                          ? "con sonido original"
                          : "sin sonido original"}{" "}
                        {mark.originalReduction &&
                          `−${mark.originalReduction} dB `}
                        ·{" "}
                        {mark.answer?.mixChanges.length
                          ? "con cambios de mezcla"
                          : mark.muteMusic ||
                              (pausedSource(mark)?.inFrame === mark.inFrame &&
                                pausedSource(mark)?.outFrame === mark.outFrame)
                            ? "sin música"
                            : pausedSource(mark)
                              ? "pausa parcial de música"
                              : "con música"}
                      </>
                    )}
                  </small>
                  {!options.length && (
                    <small>
                      No hay otro orden que mantenga la grabación continua.
                    </small>
                  )}
                </>
              )}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(text);
            }}
          >
            <input
              aria-label="Dirigir la película"
              value={text}
              maxLength={240}
              onChange={(e) => type(e.target.value)}
              placeholder="Empieza en la playa, termina con un abrazo"
            />
            <button aria-label="Buscar en el catálogo" type="submit">
              <ArrowRight />
            </button>
          </form>
          {request && (
            <small>
              Buscando «{request}» en{" "}
              {mark ? "las tomas elegidas" : "nombres, descripciones y eventos"}
              .
              {visibleOptions.length > 0 &&
                " Elige una versión para ver el resultado."}
            </small>
          )}
          {unchangedPassage && (
            <small>No hay otro orden que mantenga la grabación continua.</small>
          )}
          {continuous && (
            <RecordingWindow
              clip={selected}
              src={media(p, selected.proxyId)}
              acts={active.acts}
              mark={mark}
              disabled={disabled}
              apply={adjust}
            />
          )}
          {visibleOptions.map((option) => (
            <button
              key={option.name}
              aria-pressed={active.name === option.name}
              onClick={() => commit({ ...option, finish, keptMoment: mark })}
            >
              <img
                alt=""
                src={media(
                  p,
                  byId.get(option.acts[0][0].clipId)!.keyframeIds[1],
                )}
              />
              <span>
                <b>{option.name}</b>
                <small>{option.detail}</small>
              </span>
              <em>{option.acts.flat().length} tomas</em>
            </button>
          ))}
          <small role="status">
            {missing.length
              ? "Sin confirmar en el tramo solicitado · " + missing.join(", ")
              : note}
          </small>
        </div>
      </div>
      {listening && !changed && !saved && !older && !disabled && (
        <RecordingSuggestion
          key={[p.id, p.output?.id, listening.cue.shot].join("/")}
          p={p}
          suggestion={listening}
          action={"Revisar el nivel de la toma " + listening.cue.shot}
          choose={() => {
            jump(listening.cue.shot - 1);
            fine.current!.open = true;
            requestAnimationFrame(() => level.current?.focus());
          }}
          onDismiss={() => fine.current?.querySelector("summary")?.focus()}
        />
      )}
      {p.interpretDialogue && (
        <DialoguePanel p={p} acts={active.acts} at={at} jump={jump} />
      )}
      <Suggestions p={p} acts={active.acts} keptMoment={mark} apply={adjust} />
      <div className="row tools">
        <strong>
          {active.name} · {at + 1}/{cuts.length}
        </strong>
        <div className="actions">
          <button
            disabled={!cursor}
            aria-label="Deshacer"
            onClick={() => {
              setClosingIssue("");
              setCursor(cursor - 1);
              jump(stack[cursor - 1].selection);
            }}
          >
            <Undo2 />
          </button>
          <button
            disabled={cursor === stack.length - 1}
            aria-label="Rehacer"
            onClick={() => {
              setClosingIssue("");
              setCursor(cursor + 1);
              jump(stack[cursor + 1].selection);
            }}
          >
            <Redo2 />
          </button>
          {changed && (
            <>
              <button
                onClick={() => {
                  setClosingIssue("");
                  setCursor(0);
                  jump(0);
                }}
              >
                Volver al original
              </button>
              <button
                className="primary"
                disabled={
                  disabled ||
                  silent ||
                  soundConflict ||
                  conflict ||
                  (!!finish.reduceWind && !p.finish?.reduceWind && !windReady)
                }
                onClick={() => save(active)}
              >
                Guardar y exportar
              </button>
            </>
          )}
        </div>
      </div>
      {changed && (
        <small className="draftStatus" role="status">
          {storageError
            ? "El navegador no pudo conservar el borrador. Descarga una copia antes de salir."
            : "Borrador en esta pestaña · Si recargas, puedes recuperarlo. Para cerrar y seguir otro día, descarga una copia."}
        </small>
      )}
      <PrivateDraftFile
        p={p}
        current={{ edit: active, selection: at }}
        previous={stack[cursor - 1]}
        changed={changed}
        disabled={disabled}
        pendingRecovery={!!saved || !!older}
        onReview={setReviewingFile}
        restore={({ current, previous }) => {
          if (
            !cursor &&
            previous &&
            sameDraftDecisions(original, previous.edit)
          )
            append([current], previous.selection);
          else append(previous ? [previous, current] : [current]);
        }}
      />
      {p.catalog &&
        !disabled &&
        !reviewingFile &&
        !saved &&
        !older &&
        !storageError &&
        !p.stories?.length &&
        !p.proposal &&
        !p.proposalId &&
        !changed &&
        exportStatus(p, false) === "Lista para ver" && (
          <ReturnedMarks
            key={projectSignal(p)}
            p={p}
            apply={(point, trial) => {
              audition.current?.(point.index, point.offset, false);
              commit(
                { ...active, name: "Sin la foto", acts: trial.acts },
                point.index,
              );
              transport.current?.focus();
            }}
          />
        )}
      {total > p.edl!.durationFrames && (
        <small className="draftStatus">
          Versión ampliada · {seconds(total)}
          {unscored !== total && scoreFor(p.musicId)
            ? " · Walzer adapta la música a la nueva duración en la prueba y al exportar."
            : ""}
        </small>
      )}
      <div className="tracks">
        <div style={{ minWidth: cuts.length * 46 }}>
          <div className="ruler">
            {[0, 0.25, 0.5, 0.75, 1].map((x) => (
              <span key={x}>{seconds(total * x)}</span>
            ))}
          </div>
          <div className="filmstrip" aria-label="Línea de tiempo">
            {active.acts.map((act, i) =>
              act.map((c, j) => {
                const clip = byId.get(c.clipId)!,
                  n = index++,
                  start = offset;
                offset += lengthOf(c);
                const pinned =
                  protectedAt === n ||
                  (protectedAt >= 0 &&
                    mark?.answer &&
                    c.clipId === mark.clipId &&
                    c.inFrame < mark.outFrame &&
                    mark.inFrame < c.outFrame);
                const label =
                  labels[i] +
                  " · " +
                  seconds(start) +
                  " · " +
                  clip.description +
                  (pinned
                    ? mark?.answer
                      ? " · Respuesta protegida"
                      : " · Toma protegida"
                    : "");
                return (
                  <a
                    draggable
                    key={i + "-" + j}
                    href={"#cut-" + i + "-" + j}
                    title={label}
                    aria-label={label}
                    aria-current={at === n}
                    style={{ flex: lengthOf(c) }}
                    data-act={i}
                    onClick={(e) => {
                      e.preventDefault();
                      jump(n);
                    }}
                    onDragStart={(e) =>
                      e.dataTransfer.setData(
                        "application/x-heirloom",
                        String(n),
                      )
                    }
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const from = e.dataTransfer.getData(
                        "application/x-heirloom",
                      );
                      if (/^\d+$/.test(from)) reorder(Number(from), n);
                    }}
                  >
                    <img
                      draggable={false}
                      alt=""
                      src={media(p, clip.keyframeIds[1])}
                    />
                    <span>
                      {pinned && <Pin size={12} />}
                      {i + 1}.{j + 1}
                    </span>
                    {p.grid?.beats
                      .filter((b) => b >= start && b < offset)
                      .map((b) => (
                        <i
                          key={b}
                          style={{
                            left: ((b - start) / lengthOf(c)) * 100 + "%",
                          }}
                        />
                      ))}
                  </a>
                );
              }),
            )}
          </div>
          {!archival && (
            <div className="soundstrip" aria-label="Música por toma">
              {cuts.map((c, i) => {
                const Icon = c.muteMusic
                  ? c.keepOriginalAudio || c.closingSound
                    ? Volume2
                    : VolumeX
                  : Music2;
                const label = c.muteMusic
                  ? c.closingSound
                    ? "Grabación"
                    : c.keepOriginalAudio
                      ? "Solo original"
                      : "Silencio"
                  : pausedSource(c)
                    ? "Pausa parcial"
                    : c.keepOriginalAudio
                      ? "Mezcla"
                      : "Música";
                return (
                  <button
                    key={i}
                    style={{ flex: lengthOf(c) }}
                    title={
                      label +
                      " · " +
                      (c.muteMusic ? "Activar" : "Quitar") +
                      " música"
                    }
                    disabled={!!c.closingSound}
                    aria-label={
                      c.closingSound
                        ? "Sonido de la toma " + i + " · Sin música"
                        : "Música en toma " + (i + 1)
                    }
                    aria-pressed={!c.muteMusic}
                    onClick={() =>
                      adjust(
                        replaceAt(active.acts, i, {
                          ...c,
                          muteMusic: !c.muteMusic,
                        }),
                        i,
                      )
                    }
                  >
                    <Icon size={15} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
      <small className="soundNote" role="status">
        {archival
          ? "Silencio original · Película sin banda sonora."
          : silent
            ? "Activa la música o el sonido original en al menos una toma para exportar."
            : (unscored ? seconds(unscored) + " sin música · " : "") +
              "Pulsa la pista de cada toma para quitar o devolver la música."}
      </small>
      {offerClosing &&
        checked &&
        !saved &&
        !older &&
        !reviewingFile &&
        !storageError && (
          <ClosingTrial
            key={"closing-" + projectSignal(p)}
            p={p}
            frames={lengthOf(cuts.at(-1)!)}
            apply={(token) => {
              commit(
                {
                  ...active,
                  name: "Seguir escuchando",
                  acts: offerClosing,
                  closingReview: token,
                },
                cuts.length - 1,
              );
              transport.current?.focus();
            }}
          />
        )}
      {sound && (
        <div className="notice recordingTrial closingTrial">
          <div role="status">
            <strong>Sonido de la toma {cuts.length - 1} · Sin música</strong>
            <p>
              La grabación continúa durante la última foto. El fundido del
              sonido pasa al final.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              commit(
                {
                  ...active,
                  name: "Mi versión",
                  acts: removeCarry(active.acts),
                  closingReview: undefined,
                },
                at,
                true,
              );
              transport.current?.focus();
            }}
          >
            {sound.wasMuted
              ? "Quitar la continuación y dejar la foto en silencio"
              : "Quitar la continuación y recuperar la música"}
          </button>
        </div>
      )}
      {(soundConflict || (sound && closingIssue)) && (
        <p role="alert">{carryConflict}</p>
      )}
      {gaps.map((g) => (
        <button
          className="speechGap"
          key={g.at}
          onClick={() => jump(g.muted?.[0] ?? g.at)}
        >
          {g.muted?.length ? (
            "La conversación se interrumpe en la toma " +
            (g.muted[0] + 1) +
            ". Revisa el sonido original."
          ) : (
            <>
              Toma {g.at + 1} · La conversación queda cortada. Necesita{" "}
              {g.seconds.toFixed(1)} s seguidos.{" "}
              {cuts[g.at].keepOriginalAudio
                ? "Revisa el corte."
                : "El sonido original está apagado."}
            </>
          )}
        </button>
      ))}
      <div className="row inspect">
        <small>
          {selected.description} · {seconds(lengthOf(cuts[at]))}
        </small>
        <div className="actions">
          <DraftPhotoPicker
            p={p}
            edit={active}
            at={at}
            disabled={disabled || !!saved || !!older || reviewingFile}
            apply={adjust}
          />
          <button
            disabled={!at}
            aria-label="Mover a la izquierda"
            onClick={() => reorder(at, at - 1)}
          >
            <ArrowLeft />
          </button>
          <button
            disabled={at === cuts.length - 1}
            aria-label="Mover a la derecha"
            onClick={() => reorder(at, at + 1)}
          >
            <ArrowRight />
          </button>
        </div>
      </div>
      <div className="momentActions">
        {!!answers.length && (
          <>
            <label>
              <input
                type="checkbox"
                checked={answerContext}
                onChange={(e) => setAnswerContext(e.currentTarget.checked)}
              />{" "}
              Incluir el contexto audible antes y después
            </label>
            {answers.map((answer) => (
              <div
                className="answerChoice"
                role="group"
                aria-label={
                  "Respuesta del original · " + timecode(answer.inFrame)
                }
                key={[
                  at,
                  answer.clipId,
                  answer.inFrame,
                  answer.outFrame,
                  cursor,
                ].join("/")}
              >
                <HearAnswer p={p} original={selected} answer={answer} />
                <button
                  disabled={sameMoment(answer, mark)}
                  onClick={() =>
                    commit(
                      { ...active, name: "Mi versión", keptMoment: answer },
                      at,
                    )
                  }
                >
                  <Pin size={16} />
                  {mark && !sameMoment(answer, mark)
                    ? "Proteger esta respuesta en su lugar"
                    : "Proteger respuesta completa"}{" "}
                  ·{" "}
                  {((answer.outFrame - answer.inFrame) / 30).toLocaleString(
                    "es-CL",
                    { maximumFractionDigits: 2 },
                  )}{" "}
                  s
                </button>
              </div>
            ))}
          </>
        )}
        {(at !== protectedAt || mark?.answer) && (
          <button
            onClick={() =>
              commit(
                {
                  ...active,
                  name: "Mi versión",
                  keptMoment: keepShot(cuts[at], p.catalog!, cuts),
                },
                at,
              )
            }
          >
            <Pin size={16} />
            {mark ? "Proteger esta en su lugar" : "Proteger esta toma"}
          </button>
        )}
        {mark && (
          <button
            onClick={() =>
              commit(
                { ...active, name: "Mi versión", keptMoment: undefined },
                at,
              )
            }
          >
            Quitar protección
          </button>
        )}
        <small role={conflict ? "alert" : undefined}>
          {conflict
            ? conflictNotice
            : mark?.answer
              ? "Puedes cambiar la foto y recortar fuera de la respuesta. Se mantienen los niveles de cada toma y las pausas de la música. Los ajustes generales siguen disponibles."
              : archival
                ? mark
                  ? `La toma ${protectedAt + 1} conserva sus fotogramas en otros montajes.`
                  : "Conserva los fotogramas de esta toma al probar otros montajes."
                : mark
                  ? "La toma " +
                    (protectedAt + 1) +
                    " y su sonido se conservan en otros montajes."
                  : "Conserva este fragmento y su sonido al probar otros montajes."}
        </small>
      </div>
      <details ref={fine}>
        <summary>
          {archival
            ? "Ajuste fino de la toma"
            : "Ajuste fino y sonido de la toma"}
        </summary>
        <Trim
          p={p}
          acts={active.acts}
          at={at}
          apply={adjust}
          levelRef={level}
        />
        {!archival && selected.hasAudio && !selected.photo && (
          <MusicPassage
            key={[
              selected.clipId,
              run.first,
              cuts[run.first].inFrame,
              cuts[run.last].outFrame,
            ].join("/")}
            acts={active.acts}
            at={at}
            cursor={() => cursorFrame.current}
            apply={adjust}
            audition={auditionFrame}
          />
        )}
        {clips.some((c) => c.hasAudio) && (
          <div className="mixControl">
            <label>
              Mezcla de la película
              <select
                aria-label="Mezcla de la película"
                value={finish.duckDb ?? 14}
                onChange={(e) => finishWith({ duckDb: Number(e.target.value) })}
              >
                <option value={20}>Priorizar las voces · −20 dB</option>
                <option value={18}>Íntima · −18 dB</option>
                <option value={14}>Equilibrada · −14 dB</option>
                {finish.duckDb !== undefined &&
                  ![0, 7, 14, 18, 20].includes(finish.duckDb) && (
                    <option value={finish.duckDb}>
                      Personalizada · −{finish.duckDb} dB
                    </option>
                  )}
                <option value={7}>Ambiente y música · −7 dB</option>
                <option value={0}>Música constante · 0 dB</option>
              </select>
            </label>
            <label>
              Volumen de las grabaciones
              <select
                value={finish.sourceReduction ?? 0}
                onChange={(e) =>
                  finishWith({
                    sourceReduction: Number(
                      e.target.value,
                    ) as Finish["sourceReduction"],
                  })
                }
              >
                <option value={0}>Completo · 0 dB</option>
                <option value={6}>Suave · −6 dB</option>
                <option value={12}>De fondo · −12 dB</option>
                <option value={18}>Lejano · −18 dB</option>
              </select>
            </label>
            {(finish.reduceWind ||
              canCompareWind(p, active.acts, finish, !!active.keptMoment)) && (
              <>
                <label className="ambienceCheck">
                  <input
                    type="checkbox"
                    checked={!!finish.reduceWind}
                    onChange={(e) =>
                      commit(
                        {
                          ...active,
                          finish: withWind(finish, e.currentTarget.checked),
                        },
                        at,
                      )
                    }
                  />
                  Reducir viento
                </label>
                <small>
                  Escucha la toma con y sin este filtro de graves. Se desactiva
                  al cambiar el tramo, proteger una toma o modificar su mezcla.
                </small>
              </>
            )}
            <label className="ambienceCheck">
              <input
                type="checkbox"
                checked={!!finish.softenAmbience}
                onChange={(e) =>
                  finishWith({ softenAmbience: e.currentTarget.checked })
                }
              />
              Suavizar el ambiente al exportar
            </label>
            <small>
              En las tomas analizadas sin voces ni risas detectadas, esta opción
              suaviza las entradas y salidas y reduce los sonidos fuertes. La
              mezcla se aplica donde coinciden música y sonido original audible.
            </small>
            <label className="ambienceCheck">
              <input
                type="checkbox"
                checked={!!finish.quietEnding}
                onChange={(e) =>
                  finishWith({
                    quietEnding: e.currentTarget.checked,
                    photoEnding: e.currentTarget.checked ? true : undefined,
                  })
                }
              />
              Un final más tranquilo
            </label>
            <small>
              La música baja poco a poco en el último tramo con música. Se
              conservan las pausas y las grabaciones.
            </small>
            {closing && (
              <>
                {finish.quietEnding && !finish.photoEnding ? (
                  <button
                    type="button"
                    onClick={() => finishWith({ photoEnding: true })}
                  >
                    Mantener la música baja al pasar a las fotos
                  </button>
                ) : (
                  <small>
                    Con el cierre tranquilo, si se oye el ambiente sin un
                    fundido, la música sigue baja al pasar a las fotos.
                  </small>
                )}
                <button
                  type="button"
                  onClick={() =>
                    auditionFrame(
                      closing.start -
                        Math.min(45, lengthOf(recordings[closing.before])),
                    )
                  }
                >
                  Escuchar el paso a las fotos del cierre
                </button>
              </>
            )}
          </div>
        )}
        {!archival && (
          <div className="mixControl">
            <label className="ambienceCheck">
              <input
                type="checkbox"
                checked={!!finish.quietReturn}
                disabled={!entrance && !finish.quietReturn}
                onChange={(e) =>
                  finishWith({ quietReturn: e.currentTarget.checked })
                }
                aria-describedby="quietReturnHelp"
              />
              Suavizar la vuelta de la música
            </label>
            <small id="quietReturnHelp">
              {!entrance
                ? "Para oír este ajuste, deja una pausa seguida de música."
                : "Después de cada pausa, la pista vuelve como máximo al 40 % durante 1,5 segundos y recupera su nivel en los seis siguientes. Se conserva el sonido de la grabación."}
            </small>
            {entrance && (
              <button type="button" onClick={() => auditionFrame(entrance.end)}>
                Escuchar la primera vuelta
              </button>
            )}
            <label className="ambienceCheck">
              <input
                type="checkbox"
                checked={!!finish.musicBridge}
                disabled={!bridgeRun && !finish.musicBridge}
                aria-describedby="bridgeHelp"
                onChange={(e) =>
                  finishWith({ musicBridge: e.currentTarget.checked })
                }
              />
              Suavizar la música entre las tomas
            </label>
            <small id="bridgeHelp">
              {bridgeRun
                ? "La música baja en la foto antes de volver al sonido ambiente. Entre dos grabaciones, una foto breve conserva la música de fondo."
                : "Para probarlo, coloca una foto con música antes de una grabación de ambiente analizada y elige una mezcla que baje la pista."}
            </small>
            {bridgeRun && (
              <button
                type="button"
                onClick={() => auditionFrame(bridgeRun.frame)}
              >
                Escuchar el paso al ambiente
              </button>
            )}
          </div>
        )}
      </details>
      <details>
        <summary>Color, fundidos y títulos</summary>
        <div className="finishing">
          <label>
            Color
            <select
              value={finish.color}
              onChange={(e) =>
                finishWith({ color: e.target.value as Finish["color"] })
              }
            >
              <option value="natural">Natural</option>
              <option value="sun">Sol de tarde</option>
              <option value="silver">Blanco y negro</option>
            </select>
          </label>
          <label>
            Título
            <input
              maxLength={44}
              placeholder={p.name}
              value={finish.title}
              onChange={(e) => finishWith(retitle(finish, e.target.value))}
            />
          </label>
          <label>
            Créditos
            <input
              maxLength={44}
              value={finish.credit}
              placeholder="Con cariño"
              onChange={(e) => finishWith({ credit: e.target.value })}
            />
          </label>
          {finish.title.trim() && (
            <label>
              <input
                type="checkbox"
                checked={!!finish.lowerTitle}
                onChange={(e) =>
                  finishWith({ lowerTitle: e.currentTarget.checked })
                }
              />
              Título abajo, con fondo oscuro
            </label>
          )}
          {finish.title.trim() &&
            finish.lowerTitle &&
            openingTiming(total, cuts, (id) => byId.get(id)?.frames, true)
              .length < 45 && (
              <small>
                El título dura menos de 1,5 s. Alarga la primera imagen o acorta
                el texto para facilitar la lectura.
              </small>
            )}
          {(finish.title.trim() || finish.credit.trim()) && (
            <label>
              <input
                type="checkbox"
                checked={!!finish.largeCards}
                onChange={(e) =>
                  finishWith({ largeCards: e.currentTarget.checked })
                }
              />
              Rótulos grandes con fondo oscuro
            </label>
          )}
          <label>
            Transición entre actos
            <select
              value={
                finish.crossfade ? "cross" : finish.dissolve ? "dip" : "cut"
              }
              onChange={(e) =>
                finishWith({
                  dissolve: e.target.value === "dip",
                  crossfade: e.target.value === "cross",
                })
              }
            >
              <option value="cut">Corte directo</option>
              <option value="cross">Encadenado suave</option>
              <option value="dip">Fundido a negro</option>
            </select>
          </label>
        </div>
        <small>
          La prueba usa copias ligeras.{" "}
          {archival
            ? "Los fundidos y el color definitivos se calculan al exportar."
            : "Los fundidos, la mezcla y el color definitivos se calculan al exportar."}
        </small>
      </details>
    </section>
  );
}
