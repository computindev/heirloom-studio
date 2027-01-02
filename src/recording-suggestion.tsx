import { useEffect, useRef, useState } from "react";
import { Headphones } from "lucide-react";
import type { RecordingCheck } from "./recording-check";
import type { Project } from "./schemas/commands";
import { timecode } from "./trim";

export type ListeningSuggestion = {
  cue: RecordingCheck;
  dismiss: () => void;
};

export function RecordingSuggestion({
  p,
  suggestion,
  action,
  choose,
  onDismiss,
}: {
  p: Project;
  suggestion: ListeningSuggestion;
  action: string;
  choose: () => void;
  onDismiss: () => void;
}) {
  const { cue } = suggestion;
  const player = useRef<HTMLAudioElement>(null);
  const pending = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const start = cue.listenInFrame / 30,
    end = cue.listenOutFrame / 30;
  useEffect(() => {
    const audio = player.current!;
    let timer: number;
    const stop = () => {
      pending.current = false;
      audio.pause();
      setPlaying(false);
    };
    const hide = () => {
      if (document.hidden) stop();
    };
    function limit() {
      window.clearTimeout(timer);
      if (audio.paused || audio.seeking) return;
      const left = end - audio.currentTime;
      if (left <= 0.001) {
        stop();
        audio.currentTime = end;
      } else timer = window.setTimeout(limit, Math.max(5, left * 1000));
    }
    audio.addEventListener("playing", limit);
    audio.addEventListener("timeupdate", limit);
    document.addEventListener("heirloom:pause", stop);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("heirloom:pause", stop);
      document.removeEventListener("visibilitychange", hide);
      audio.removeEventListener("playing", limit);
      audio.removeEventListener("timeupdate", limit);
      stop();
    };
  }, [end]);

  function playFromStart() {
    const audio = player.current!;
    if (!pending.current || !audio.readyState || audio.seeking) return;
    if (!Number.isFinite(audio.duration) || audio.duration + 1 / 30 < end) {
      pending.current = false;
      setFailed(true);
      setPlaying(false);
      return;
    }
    if (Math.abs(audio.currentTime - start) > 0.001) {
      audio.currentTime = start;
      return;
    }
    pending.current = false;
    void audio.play().catch((error) => {
      if (error.name === "AbortError") return;
      setFailed(true);
      setPlaying(false);
    });
  }
  function listen() {
    const audio = player.current!;
    document.dispatchEvent(new Event("heirloom:pause"));
    if (playing) return;
    setFailed(false);
    pending.current = true;
    setPlaying(true);
    if (!audio.getAttribute("src") || audio.error) {
      // Use a fragment as a seek hint. Only play from the approved export.
      audio.preload = "auto";
      audio.src =
        "/api/media/" +
        p.id +
        "/" +
        p.output!.id +
        "?view=1#t=" +
        start +
        "," +
        end;
    } else playFromStart();
  }
  return (
    <section className="recordingCheck" aria-label="Escucha sugerida">
      <div>
        <strong>
          <Headphones size={17} aria-hidden /> Escucha sugerida
        </strong>
        <p>
          {p.name} · Toma {cue.shot} · {timecode(cue.movieInFrame)} –{" "}
          {timecode(cue.movieOutFrame)}
        </p>
        <p>
          La grabación de cámara puede sonar fuerte. Escucha cómo entra y sale
          en la mezcla exportada. Si bajas su nivel, también bajarán las voces
          que contenga.
        </p>
      </div>
      <div className="actions">
        <button type="button" onClick={listen}>
          {playing ? "Detener escucha" : "Escuchar entrada y salida"}
        </button>
        <button
          type="button"
          onClick={() => {
            document.dispatchEvent(new Event("heirloom:pause"));
            choose();
          }}
        >
          {action}
        </button>
        <button
          type="button"
          onClick={() => {
            suggestion.dismiss();
            onDismiss();
          }}
        >
          Omitir sugerencia
        </button>
      </div>
      <audio
        ref={player}
        preload="none"
        onLoadedMetadata={playFromStart}
        onSeeked={playFromStart}
        onPause={() => {
          if (!pending.current) setPlaying(false);
        }}
        onEnded={() => setPlaying(false)}
        onError={() => {
          pending.current = false;
          setFailed(true);
          setPlaying(false);
        }}
      />
      {failed && (
        <small role="status">
          No se pudo reproducir la exportación. Puedes volver a intentarlo.
        </small>
      )}
    </section>
  );
}
