import { useEffect, useRef, useState, type RefObject } from "react";
import {
  ArrowLeft,
  Captions,
  FastForward,
  Pause,
  Play,
  Rewind,
} from "lucide-react";
import { flushSync } from "react-dom";
import { clock, subtitles } from "./client";
import { captionLabel } from "../caption-language";
import type { Film, VoiceReplay } from "./contract";
import { ok, progress } from "./remote";

const stallMs = 8000;

// While metadata is in flight, currentTime reports the requested start.
// Back alone must not erase a previous checkpoint. A different explicit
// seek, including a rewind to zero, is already the viewer's new position.
const waitingForFilm = new WeakMap<HTMLVideoElement, number>();
export function playbackFrame(v: HTMLVideoElement, film: Film) {
  if (v.error || !Number.isFinite(v.currentTime)) return;
  if (!v.readyState) {
    const requested = waitingForFilm.get(v);
    if (requested === undefined || requested === v.currentTime) return;
  }
  return v.ended
    ? 0
    : Math.min(film.frames - 1, Math.max(0, Math.round(v.currentTime * 30)));
}

export function Player({
  film,
  video,
  programPosition,
  replay,
  start,
  playing,
  interrupted,
  leave,
  end,
  cc,
  toggle,
  captionsReady,
}: {
  film: Film;
  video: RefObject<HTMLVideoElement | null>;
  programPosition?: string;
  replay?: VoiceReplay;
  start: number;
  playing: boolean;
  interrupted: (frame: number, playing: boolean) => void;
  leave: () => void;
  end: () => void;
  cc: boolean;
  toggle: () => void;
  captionsReady: () => void;
}) {
  const overlay = useRef<HTMLDivElement>(null);
  const [paused, pause] = useState(!playing);
  const [shown, show] = useState(false);
  const [position, seek] = useState(start / 30);
  const wantsPlay = useRef(playing);
  const [captionError, setCaptionError] = useState(false);
  const [buffering, buffer] = useState(false);
  const [caption, setCaption] = useState<{ text: string; above: boolean }>();
  const [hint, setHint] = useState("");
  const duration = film.frames / 30;
  const from = (replay?.start ?? 0) / 30;
  const until = (replay?.end ?? film.frames) / 30;
  const hide = useRef<number>(undefined);
  function reveal() {
    clearTimeout(hide.current);
    show(true);
    hide.current = window.setTimeout(() => {
      if (!overlay.current?.contains(document.activeElement)) show(false);
    }, 3000);
  }
  function jump(by: number) {
    const v = video.current!;
    v.currentTime = Math.max(from, Math.min(v.currentTime + by, until - 0.1));
    reveal();
  }
  function play(shouldPlay = video.current!.paused) {
    const v = video.current!;
    wantsPlay.current = shouldPlay;
    if (shouldPlay) void v.play().catch(() => pause(true));
    else v.pause();
    // A focused remote control stays available after selecting Play.
    if (!overlay.current?.contains(document.activeElement)) show(false);
  }
  // The first picture and the authorized track can finish loading in either order.
  function confirmCaptionPlayback() {
    const v = video.current;
    if (
      v &&
      !v.error &&
      v.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      v.querySelector("track")?.readyState === HTMLTrackElement.LOADED
    )
      captionsReady();
  }
  function captions() {
    if (captionError) setCaptionError(false);
    else toggle();
  }
  useEffect(() => {
    setCaption(undefined);
    const element = video.current?.querySelector("track");
    if (!element) return;
    const track = element.track;
    // Native cues can sit behind the pause bar. Use browser timing and
    // render plain text in the TV safe area, even while paused.
    function unavailable() {
      setCaptionError(true);
      reveal();
    }
    element.addEventListener("error", unavailable);
    track.mode = "hidden";
    function update() {
      const cues = Array.from(track.activeCues ?? []) as VTTCue[];
      const text = cues.map((c) => c.getCueAsHTML().textContent).join(" ");
      // A viewing copy can lack an edit list. Keep the entire cue in one
      // place when it touches the maximum opening or credit interval.
      const above = cues.some(
        (c) =>
          c.startTime < Math.min(4, duration * 0.42) ||
          c.endTime > duration - Math.min(4.6, duration * 0.55),
      );
      setCaption(text ? { text, above } : undefined);
    }
    update();
    track.addEventListener("cuechange", update);
    const timeout = setTimeout(() => {
      if (element.readyState !== HTMLTrackElement.LOADED) unavailable();
    }, stallMs);
    return () => {
      clearTimeout(timeout);
      element.removeEventListener("error", unavailable);
      track.removeEventListener("cuechange", update);
    };
  }, [cc, captionError, duration]);
  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(""), 1350);
    return () => clearTimeout(timer);
  }, [hint]);
  useEffect(() => {
    const v = video.current!;
    let last = start;
    let finished = false;
    let deadline: number;
    // Session polling can stay healthy while only a media range hangs.
    // Renew this deadline on actual playback progress, never on repeated
    // waiting events, and leave deliberate pauses alone.
    function arm() {
      clearTimeout(deadline);
      if (!v.paused || v.seeking || !v.readyState)
        deadline = window.setTimeout(interrupt, stallMs);
    }
    function interrupt() {
      if (finished) return;
      if (v.readyState && !v.error) record(true);
      else if (!replay) progress.record(film.id, last, true);
      finished = true;
      interrupted(last, wantsPlay.current);
    }
    function record(flush = false) {
      if (finished) return;
      const frame = playbackFrame(v, film);
      if (frame === undefined) return;
      last = replay
        ? Math.max(replay.start, Math.min(replay.end - 1, frame))
        : frame;
      if (!replay) progress.record(film.id, frame, flush);
    }
    const checkpoint = () => record(true);
    function stopped() {
      if (replay && v.currentTime >= until) return done();
      checkpoint();
      arm();
    }
    function sought() {
      if (replay && v.currentTime < from - 0.001) {
        v.currentTime = from;
        return;
      }
      record();
      arm();
    }
    let previous = start / 30;
    function time() {
      if (replay && v.currentTime >= until) return done();
      if (previous !== v.currentTime) arm();
      previous = v.currentTime;
      seek(v.currentTime);
      if (Math.abs(v.currentTime * 30 - last) >= 20) record();
    }
    function done() {
      if (finished) return;
      checkpoint();
      finished = true;
      if (replay) v.pause();
      end();
    }
    // A TV can throttle animation frames even while audio is playing. Arm a
    // deadline on the media clock and remeasure after a seek, rate change or stall.
    let boundaryTimer: number;
    function boundary() {
      clearTimeout(boundaryTimer);
      if (finished || v.paused || v.seeking || v.playbackRate <= 0) return;
      const remaining = until - v.currentTime;
      if (remaining <= 0) return done();
      boundaryTimer = window.setTimeout(
        boundary,
        Math.max(4, (remaining * 1000) / v.playbackRate),
      );
    }
    if (replay) {
      v.addEventListener("playing", boundary);
      v.addEventListener("seeked", boundary);
      v.addEventListener("ratechange", boundary);
    }
    v.addEventListener("pause", stopped);
    v.addEventListener("play", arm);
    v.addEventListener("loadeddata", arm);
    v.addEventListener("seeking", arm);
    v.addEventListener("error", interrupt);
    v.addEventListener("seeked", sought);
    v.addEventListener("timeupdate", time);
    v.addEventListener("ended", done);
    window.addEventListener("pagehide", checkpoint);
    const loaded = () => {
      waitingForFilm.delete(v);
    };
    v.currentTime = start / 30;
    if (!v.readyState && v.currentTime === start / 30) {
      waitingForFilm.set(v, v.currentTime);
      v.addEventListener("loadedmetadata", loaded, { once: true });
    }
    if (playing) play(true);
    arm();
    if (v.error) interrupt();
    return () => {
      clearTimeout(deadline);
      clearTimeout(boundaryTimer);
      v.removeEventListener("playing", boundary);
      v.removeEventListener("seeked", boundary);
      v.removeEventListener("ratechange", boundary);
      clearTimeout(hide.current);
      checkpoint();
      loaded();
      v.removeEventListener("loadedmetadata", loaded);
      v.removeEventListener("pause", stopped);
      v.removeEventListener("play", arm);
      v.removeEventListener("loadeddata", arm);
      v.removeEventListener("seeking", arm);
      v.removeEventListener("error", interrupt);
      v.removeEventListener("seeked", sought);
      v.removeEventListener("timeupdate", time);
      v.removeEventListener("ended", done);
      window.removeEventListener("pagehide", checkpoint);
      v.pause();
      v.removeAttribute("src");
      v.load();
    };
  }, []);
  useEffect(() => {
    function press(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const focused = document.activeElement;
      if (e.key === "Tab") {
        // Mount before the browser decides whether to leave the document.
        if (!overlay.current?.contains(focused)) {
          e.preventDefault();
          flushSync(reveal);
          const buttons = overlay.current?.querySelectorAll("button");
          if (buttons) buttons[e.shiftKey ? buttons.length - 1 : 0]?.focus();
        }
        return;
      }
      if (ok(e) && focused instanceof HTMLButtonElement) {
        e.preventDefault();
        if (!e.repeat) focused.click();
        return;
      }
      if (ok(e) || e.key === "MediaPlayPause") {
        if (!e.repeat) play();
      } else if (["ArrowRight", "MediaFastForward"].includes(e.key)) jump(10);
      else if (["ArrowLeft", "MediaRewind"].includes(e.key)) jump(-10);
      else if (e.key === "ArrowUp" && film.subtitles) {
        if (!e.repeat) {
          if (!controls && !captionError)
            setHint(cc ? "Subtítulos desactivados" : "Subtítulos activados");
          captions();
        }
      } else if (e.key === "ArrowDown") leave();
      else if (e.key === "MediaPause") play(false);
      else if (e.key === "MediaPlay") play(true);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  });
  const controls = shown || paused || buffering || captionError;
  return (
    <section
      className={"player" + (controls ? " shown" : "")}
      onPointerMove={reveal}
    >
      <video
        ref={video}
        playsInline
        disablePictureInPicture
        preload="auto"
        src={
          "/watch/" +
          film.id +
          "/film.mp4" +
          (replay ? "#t=" + start / 30 + "," + until : "")
        }
        onLoadedData={confirmCaptionPlayback}
        onWaiting={() => buffer(true)}
        onSeeking={() => buffer(true)}
        onSeeked={() => buffer(false)}
        onPlay={() => pause(false)}
        onPlaying={() => {
          pause(false);
          buffer(false);
        }}
        onPause={() => {
          pause(true);
          buffer(false);
        }}
        onClick={() => play()}
      >
        {film.subtitles && cc && !captionError && (
          <track
            src={"/watch/" + film.id + "/captions.vtt"}
            onLoadCapture={confirmCaptionPlayback}
            kind="captions"
            srcLang={film.captionLanguage}
            label={captionLabel(film.captionLanguage)}
          />
        )}
      </video>
      {controls && (
        <div className="overlay" ref={overlay} onBlur={reveal}>
          <button className="back" onClick={leave}>
            <ArrowLeft /> {programPosition ? "Pausar el programa" : "Volver"}
          </button>
          {captionError ? (
            <p role="alert">
              No se pudieron cargar los subtítulos. Pulsa ↑ para reintentar.
            </p>
          ) : (
            buffering && <p role="status">Cargando película…</p>
          )}
          <div className="transport">
            {programPosition && <small>{programPosition}</small>}
            {replay && <small>Volver a la voz</small>}
            <strong>{film.title}</strong>
            <div>
              <span>{clock(position - from)}</span>
              <progress
                max={until - from}
                value={Math.max(0, position - from)}
              />
              <span>{clock(until - from)}</span>
            </div>
            <div>
              <button
                aria-label="Retroceder 10 segundos"
                onClick={() => jump(-10)}
              >
                <Rewind />
                10 s
              </button>
              <button onClick={() => play()}>
                {paused ? <Play /> : <Pause />} OK ·{" "}
                {paused ? "Continuar" : "Pausa"}
              </button>
              <button aria-label="Avanzar 10 segundos" onClick={() => jump(10)}>
                10 s <FastForward />
              </button>
              {film.subtitles && (
                <button
                  onClick={captions}
                  aria-pressed={cc && !captionError}
                  aria-label={
                    captionError
                      ? "Reintentar subtítulos"
                      : cc
                        ? "Ocultar " +
                          subtitles(film.captionLanguage).toLowerCase()
                        : subtitles(film.captionLanguage)
                  }
                >
                  <Captions aria-hidden /> ↑{" "}
                  {captionError
                    ? "Reintentar subtítulos"
                    : cc
                      ? "Ocultar subtítulos"
                      : "Subtítulos"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {cc && caption && (
        <div className={"subtitles" + (caption.above ? " above" : "")}>
          <span>{caption.text}</span>
        </div>
      )}
      {!controls && hint && !(cc && caption) && (
        <span role="status" className="captionHint">
          {hint}
        </span>
      )}
    </section>
  );
}
