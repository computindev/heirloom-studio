import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cueTime, previewClock, sourceTime } from "./clip-search";
import type { Sequence } from "./arrange";
import type { Catalog, KeptMoment } from "./schemas/contracts";
import { recordingWindow, shiftRecording } from "./cutting";

type Props = {
  acts: Sequence;
  clip: Catalog["clips"][number];
  src: string;
  mark?: KeptMoment;
  disabled: boolean;
  apply: (next: Sequence, shot: number) => void;
};

export function RecordingWindow(props: Props) {
  const [open, show] = useState(false);
  const summary = useRef<HTMLElement>(null);
  const { clip, acts } = props;
  const range = recordingWindow(acts, clip);
  if (!range) return null;
  const { startFrame: start, durationFrames: duration } = range;
  return (
    <details
      className="recordingWindow"
      onToggle={(e) => show(e.currentTarget.open)}
    >
      <summary ref={summary}>Elegir otro tramo de la grabación</summary>
      {open &&
        (props.mark ? (
          <p>
            La toma protegida se quedará en su sitio. Para desplazar todo el
            tramo, quita la protección en Montaje.
          </p>
        ) : (
          <ChooseWindow
            {...props}
            apply={(next, index) => {
              summary.current?.focus();
              props.apply(next, index);
            }}
            start={start}
            duration={duration}
            key={props.src + ":" + start + ":" + duration}
          />
        ))}
    </details>
  );
}

function ChooseWindow({
  clip,
  acts,
  src,
  mark,
  disabled,
  apply,
  start,
  duration,
}: Props & { start: number; duration: number }) {
  const [input, setInput] = useState(cueTime(start));
  const [end, showEnd] = useState(false);
  const [ready, confirmFrame] = useState<number>();
  const [failed, fail] = useState(false);
  const [attempt, tryAgain] = useState(0);
  const film = useRef<HTMLVideoElement>(null);
  const timeInput = useRef<HTMLInputElement>(null);
  const limit = clip.frames - duration;
  const from = sourceTime(input);
  const valid = from !== undefined && from <= limit;
  const frame = valid ? from + (end ? duration - 1 : 0) : undefined;
  const next = valid ? shiftRecording(acts, clip, from, mark) : undefined;
  const change = (value: string) => {
    if (sourceTime(value) !== from) confirmFrame(undefined);
    setInput(value);
  };
  const seek = (at: number) =>
    change(cueTime(Math.min(limit, Math.max(0, at))));
  useEffect(() => {
    const video = film.current;
    if (!video || frame === undefined) return;
    // Seek within the requested frame of the silent, normalized 30 fps proxy.
    // Ignore older events if the position or the source changed during a seek.
    const target = (frame + 0.5) / 30;
    const timeout = window.setTimeout(() => fail(true), 12000);
    function check() {
      if (
        video &&
        !video.seeking &&
        video.readyState >= 2 &&
        Math.abs(video.currentTime - target) < 1 / 60
      ) {
        window.clearTimeout(timeout);
        confirmFrame(frame);
      }
    }
    function move() {
      if (!video) return;
      // Only picture-only proxies qualify. Each should contain exactly the
      // catalogued number of 30 fps frames, including the last one.
      if (
        !Number.isFinite(video.duration) ||
        Math.round(video.duration * 30) !== clip.frames ||
        target >= video.duration
      ) {
        fail(true);
        return;
      }
      try {
        video.currentTime = target;
      } catch {
        fail(true);
      }
    }
    video.addEventListener("seeked", check);
    video.addEventListener("loadeddata", check);
    video.addEventListener("loadedmetadata", move);
    if (video.readyState >= 1) move();
    return () => {
      window.clearTimeout(timeout);
      video.removeEventListener("seeked", check);
      video.removeEventListener("loadeddata", check);
      video.removeEventListener("loadedmetadata", move);
    };
  }, [frame, src, attempt, clip.frames]);
  const loaded = valid && !failed && ready === frame;
  return (
    <div className="windowEditor">
      <small>
        Mueve todas las tomas juntas. Los cortes y la duración se conservan.
      </small>
      <div className="windowViewer">
        <video
          key={attempt}
          ref={film}
          preload="metadata"
          muted
          playsInline
          src={attempt ? src + "?reintento=" + attempt : src}
          aria-label={
            end ? "Última imagen del tramo" : "Primera imagen del tramo"
          }
          style={{ visibility: loaded ? "visible" : "hidden" }}
          onError={() => fail(true)}
        />
        <span aria-live="polite" aria-atomic="true">
          {!loaded &&
            (!valid
              ? "Revisa el inicio"
              : failed
                ? "No se pudo mostrar la imagen."
                : "Buscando la imagen…")}
        </span>
      </div>
      {failed && (
        <button
          type="button"
          onClick={() => {
            confirmFrame(undefined);
            timeInput.current?.focus();
            fail(false);
            tryAgain(Date.now());
          }}
        >
          Reintentar vista
        </button>
      )}
      <div
        className="windowControls"
        role="group"
        aria-label="Imagen para comprobar"
      >
        <button
          type="button"
          aria-pressed={!end}
          onClick={() => {
            if (end) confirmFrame(undefined);
            showEnd(false);
          }}
        >
          Primera
        </button>
        <button
          type="button"
          aria-pressed={end}
          onClick={() => {
            if (!end) confirmFrame(undefined);
            showEnd(true);
          }}
        >
          Última
        </button>
      </div>
      <label>
        Inicio en el original
        <input
          type="text"
          ref={timeInput}
          inputMode="text"
          maxLength={14}
          value={input}
          aria-invalid={!valid}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      {!valid && (
        <small role="alert">
          Escribe minutos y segundos, por ejemplo 0:05, o solo segundos. El
          último inicio posible es {cueTime(limit)}.
        </small>
      )}
      <div className="windowControls">
        <button
          type="button"
          aria-label="Un segundo antes"
          disabled={!valid || from === 0}
          onClick={() => valid && seek(from - 30)}
        >
          <ChevronLeft size={17} />
        </button>
        <input
          type="range"
          min={0}
          max={limit}
          value={valid ? from : start}
          aria-label="Buscar otro inicio"
          aria-valuetext={cueTime(valid ? from : start)}
          onChange={(e) => seek(e.target.valueAsNumber)}
        />
        <button
          type="button"
          aria-label="Un segundo después"
          disabled={!valid || from === limit}
          onClick={() => valid && seek(from + 30)}
        >
          <ChevronRight size={17} />
        </button>
      </div>
      <small role="status">
        {valid
          ? previewClock(from, from + duration) +
            (start === from ? " · Tramo actual" : "")
          : ""}
      </small>
      <button
        type="button"
        className="primary"
        disabled={disabled || !loaded || !next}
        onClick={() => {
          if (loaded && next) apply(next, 0);
        }}
      >
        Probar este tramo
      </button>
    </div>
  );
}
