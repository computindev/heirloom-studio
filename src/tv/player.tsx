import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Captions,
  FastForward,
  Pause,
  Play,
  Rewind,
} from "lucide-react";
import { flushSync } from "react-dom";
import { clock } from "./client";
import type { Film } from "./contract";
import { ok, progress } from "./remote";

export function Player({
  film,
  start,
  leave,
  end,
  cc,
  toggle,
}: {
  film: Film;
  start: number;
  leave: () => void;
  end: () => void;
  cc: boolean;
  toggle: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const [paused, pause] = useState(true);
  const [shown, show] = useState(true);
  const [position, seek] = useState(start / 30);
  const [failed, fail] = useState(false);
  const [buffering, buffer] = useState(false);
  const [caption, setCaption] = useState("");
  const duration = film.frames / 30;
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
    v.currentTime = Math.max(0, Math.min(v.currentTime + by, duration - 0.1));
    reveal();
  }
  function play() {
    const v = video.current!;
    if (v.paused) void v.play().catch(() => pause(true));
    else v.pause();
    reveal();
  }
  useEffect(() => {
    const track = video.current?.textTracks[0];
    if (!track) return;
    // Native cues can sit behind the pause bar. Use browser timing and
    // render plain text in the TV safe area, even while paused.
    track.mode = cc ? "hidden" : "disabled";
    function update() {
      const lines = Array.from(track!.activeCues ?? []).map(
        (cue) => (cue as VTTCue).getCueAsHTML().textContent,
      );
      setCaption(lines.join(" "));
    }
    update();
    track.addEventListener("cuechange", update);
    return () => track.removeEventListener("cuechange", update);
  }, [cc]);
  useEffect(() => {
    const v = video.current!;
    let last = -1,
      finished = false;
    function record(flush = false) {
      if (finished || !v.readyState || v.error) return;
      const frame = v.ended
        ? 0
        : Math.min(film.frames - 1, Math.round(v.currentTime * 30));
      last = frame;
      progress.record(film.id, frame, flush);
    }
    const checkpoint = () => record(true);
    const sought = () => record();
    function time() {
      seek(v.currentTime);
      if (Math.abs(v.currentTime * 30 - last) >= 20) record();
    }
    function done() {
      checkpoint();
      finished = true;
      end();
    }
    v.addEventListener("pause", checkpoint);
    v.addEventListener("seeked", sought);
    v.addEventListener("timeupdate", time);
    v.addEventListener("ended", done);
    window.addEventListener("pagehide", checkpoint);
    v.currentTime = start / 30;
    play();
    return () => {
      clearTimeout(hide.current);
      checkpoint();
      v.removeEventListener("pause", checkpoint);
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
        if (!e.repeat) {
          if (failed) leave();
          else play();
        }
      } else if (["ArrowRight", "MediaFastForward"].includes(e.key)) jump(10);
      else if (["ArrowLeft", "MediaRewind"].includes(e.key)) jump(-10);
      else if (e.key === "ArrowUp" && film.subtitles) {
        if (!e.repeat) toggle();
        reveal();
      } else if (e.key === "ArrowDown") leave();
      else if (e.key === "MediaPause") video.current?.pause();
      else if (e.key === "MediaPlay")
        void video.current?.play().catch(() => pause(true));
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  });
  const controls = shown || paused || buffering || failed;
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
        src={"/watch/" + film.id + "/film.mp4"}
        onWaiting={() => buffer(true)}
        onPlaying={() => {
          pause(false);
          buffer(false);
          reveal();
        }}
        onPause={() => {
          pause(true);
          buffer(false);
        }}
        onError={() => fail(true)}
        onClick={play}
      >
        {film.subtitles && (
          <track
            src={"/watch/" + film.id + "/es.vtt"}
            kind="subtitles"
            srcLang="es"
            label="Español"
          />
        )}
      </video>
      {controls && (
        <div className="overlay" ref={overlay} onBlur={reveal}>
          <button className="back" onClick={leave}>
            <ArrowLeft /> Volver
          </button>
          {failed ? (
            <p role="alert">No se pudo reproducir. Pulsa OK para volver.</p>
          ) : (
            buffering && <p role="status">Cargando película…</p>
          )}
          <div className="transport">
            <strong>{film.title}</strong>
            <div>
              <span>{clock(position)}</span>
              <progress max={duration} value={position} />
              <span>{clock(duration)}</span>
            </div>
            <div>
              <button
                aria-label="Retroceder 10 segundos"
                onClick={() => jump(-10)}
              >
                <Rewind />
                10 s
              </button>
              <button onClick={play}>
                {paused ? <Play /> : <Pause />} OK ·{" "}
                {paused ? "Continuar" : "Pausa"}
              </button>
              <button aria-label="Avanzar 10 segundos" onClick={() => jump(10)}>
                10 s <FastForward />
              </button>
              {film.subtitles && (
                <button onClick={toggle} aria-pressed={cc}>
                  <Captions /> ↑ {cc ? "Ocultar" : "Subtítulos"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {cc && caption && (
        <div className="subtitles">
          <span>{caption}</span>
        </div>
      )}
    </section>
  );
}
