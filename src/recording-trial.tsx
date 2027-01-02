import { useLayoutEffect, useRef, useState } from "react";
import { clipTime, previewClock } from "./clip-search";
import { recoveryKey } from "./draft";
import type { FirstRecording } from "./first-recording";
import { reviewFirstRecording } from "./server/functions/first-recording";
import type { Project } from "./schemas/commands";

export function RecordingTrial({
  p,
  plan,
  origin,
  focusOnOpen,
  apply,
}: {
  p: Project;
  plan: FirstRecording;
  origin: string;
  focusOnOpen: boolean;
  apply: () => void;
}) {
  const [preview, show] = useState<{ url: string; token: string }>();
  const [ready, heard] = useState(false);
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const job = useRef<AbortController | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const stop = () => {
    job.current?.abort();
    job.current = null;
    video.current?.pause();
  };
  const reset = (issue = "") => {
    stop();
    wait(false);
    heard(false);
    show(undefined);
    warn(issue);
  };
  const changed =
    "No se pudo comprobar la versión o su grabación. Vuelve al resumen para revisar los archivos. Tu montaje sigue igual.";
  const back = useRef(false);
  const initial = useRef(focusOnOpen);
  useLayoutEffect(() => {
    if (preview) {
      const player = video.current!;
      if (!document.hidden) {
        player.focus();
        void player.play().catch(() => {});
      }
    }
    return () => {
      if (preview) URL.revokeObjectURL(preview.url);
    };
  }, [preview]);
  useLayoutEffect(() => {
    if (!busy && !preview && (initial.current || back.current)) {
      initial.current = false;
      back.current = false;
      start.current?.focus();
    }
  }, [preview, busy]);
  useLayoutEffect(() => {
    const pause = (event?: Event) => {
      if (
        video.current &&
        event instanceof CustomEvent &&
        event.detail === video.current
      )
        return;
      // The most recent playback gesture wins, even when a reply to the
      // earlier request or its file checks are still on the way.
      if (job.current) reset();
      else video.current?.pause();
    };
    const leave = () => {
      if (document.hidden) pause();
    };
    const close = () => reset();
    document.addEventListener("heirloom:pause", pause);
    document.addEventListener("visibilitychange", leave);
    window.addEventListener("pagehide", close);
    return () => {
      stop();
      document.removeEventListener("heirloom:pause", pause);
      document.removeEventListener("visibilitychange", leave);
      window.removeEventListener("pagehide", close);
    };
  }, []);
  async function review(confirm?: string) {
    if (job.current || (confirm && !ready)) return;
    document.dispatchEvent(new Event("heirloom:pause"));
    const request = new AbortController();
    job.current = request;
    warn("");
    wait(true);
    try {
      const response = await reviewFirstRecording({
        data: {
          projectId: p.id,
          origin,
          catalog: p.edl!.catalogHash,
          receipt: p.editingDigests![plan.clip.clipId],
          ...(confirm && { confirm }),
        },
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      if (!response.ok) throw Error();
      if (sessionStorage.getItem(recoveryKey(p))) {
        reset("Hay un borrador pendiente. Recarga el proyecto para revisarlo.");
        return;
      }
      if (confirm) {
        if (response.status !== 204) throw Error();
        apply();
        return;
      }
      const token = response.headers.get("X-Heirloom-Listen");
      if (
        !token ||
        !response.headers.get("Content-Type")?.startsWith("video/mp4")
      )
        throw Error();
      const bytes = await response.blob();
      if (request.signal.aborted) return;
      if (!bytes.size || bytes.size > 48 * 1024 * 1024) throw Error();
      show({ url: URL.createObjectURL(bytes), token });
    } catch {
      if (!request.signal.aborted) {
        back.current = true;
        reset(changed);
      }
    } finally {
      if (job.current === request) {
        job.current = null;
        wait(false);
      }
    }
  }
  const { first, last, inFrame, outFrame, before, after, added } = plan;
  return (
    <section
      className="recordingTrial recovery"
      aria-label="Recuperar el sonido original"
    >
      <div>
        <strong>Escucha la grabación sin música</strong>
        <p>
          {first === last
            ? "Toma " + (first + 1)
            : "Tomas " + (first + 1) + " a " + (last + 1)}{" "}
          · {previewClock(inFrame, outFrame)} del original.
        </p>
        <p>
          {added ? (
            <>
              Para incluir la voz detectada, se añadirán{" "}
              {before > 0 && clipTime(before) + " al principio"}
              {before > 0 && after > 0 && " y "}
              {after > 0 && clipTime(after) + " al final"} de este tramo. La
              película durará {clipTime(p.edl!.durationFrames + added)}.
            </>
          ) : (
            "Conserva las mismas imágenes y la duración."
          )}
        </p>
        <small>
          {plan.earlierOnly &&
            "Este tramo incluye la voz anterior al salto. El final de la grabación queda fuera. "}
          Escucha el tramo antes de usarlo. Solo se guarda al exportar otra
          versión.
        </small>
      </div>
      {preview && (
        <video
          ref={video}
          src={preview.url}
          aria-label="Prueba de sonido original"
          controls
          playsInline
          disablePictureInPicture
          disableRemotePlayback
          controlsList="nodownload noremoteplayback"
          onPlay={(e) =>
            document.dispatchEvent(
              new CustomEvent("heirloom:pause", { detail: e.currentTarget }),
            )
          }
          onPlaying={(e) => {
            if (
              e.currentTarget === video.current &&
              !e.currentTarget.muted &&
              e.currentTarget.volume > 0
            )
              heard(true);
          }}
          onVolumeChange={(e) => {
            if (
              e.currentTarget === video.current &&
              !e.currentTarget.paused &&
              !e.currentTarget.muted &&
              e.currentTarget.volume > 0
            )
              heard(true);
          }}
          onError={(e) => {
            if (e.currentTarget === video.current) {
              back.current = true;
              reset(
                "No se pudo reproducir esta grabación. Tu montaje sigue igual.",
              );
            }
          }}
        />
      )}
      {error && <p role="alert">{error}</p>}
      {busy && (
        <small role="status">
          {preview ? "Comprobando el montaje…" : "Preparando la grabación…"}
        </small>
      )}
      {preview ? (
        <button
          type="button"
          disabled={busy || !ready}
          className="primary"
          onClick={() => void review(preview.token)}
        >
          Usar en el borrador
        </button>
      ) : (
        !busy && (
          <button type="button" ref={start} onClick={() => void review()}>
            Escuchar la prueba
          </button>
        )
      )}
      {(busy || preview) && (
        <button
          type="button"
          onClick={() => {
            back.current = true;
            reset();
          }}
        >
          {busy ? "Cancelar" : "Cerrar prueba"}
        </button>
      )}
    </section>
  );
}
