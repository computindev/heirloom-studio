import { useLayoutEffect, useRef, useState } from "react";
import type { Project } from "./schemas/commands";
import { hearClosing } from "./server/functions/closing";
import { recoveryKey } from "./draft";

type Side = "saved" | "trial";
type Preview = { side: Side; url: string; lead: number; token?: string };

export function ClosingTrial({
  p,
  frames,
  apply,
}: {
  p: Project;
  frames: number;
  apply: (token: string) => void;
}) {
  const [preview, show] = useState<Preview>();
  const [ready, heard] = useState(false);
  const [waiting, wait] = useState(false);
  const [error, report] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const job = useRef<AbortController | null>(null);
  function stop() {
    job.current?.abort();
    job.current = null;
    video.current?.pause();
  }
  function reset(message = "") {
    stop();
    wait(false);
    show(undefined);
    heard(false);
    report(message);
  }
  useLayoutEffect(() => {
    if (!preview) return;
    const player = video.current!;
    if (!document.hidden) {
      player.focus();
      void player.play().catch(() => {});
    }
    return () => {
      player.pause();
      URL.revokeObjectURL(preview.url);
    };
  }, [preview]);
  useLayoutEffect(() => {
    function pause(e?: Event) {
      if (e instanceof CustomEvent && e.detail === video.current) return;
      if (job.current) reset();
      else video.current?.pause();
    }
    const leave = () => {
      if (document.hidden) pause();
    };
    document.addEventListener("heirloom:pause", pause);
    document.addEventListener("visibilitychange", leave);
    window.addEventListener("pagehide", pause);
    return () => {
      stop();
      document.removeEventListener("heirloom:pause", pause);
      document.removeEventListener("visibilitychange", leave);
      window.removeEventListener("pagehide", pause);
    };
  }, []);
  async function open(side: Side | "confirm") {
    if (job.current || (side === "confirm" && (!ready || !preview?.token)))
      return;
    document.dispatchEvent(new Event("heirloom:pause"));
    if (side !== "confirm") reset();
    const controller = new AbortController();
    job.current = controller;
    wait(true);
    try {
      const response = await hearClosing({
        signal: controller.signal,
        data: {
          side,
          projectId: p.id,
          revision: p.revision,
          catalog: p.edl!.catalogHash,
          runId: p.run.id,
          movie: p.output!.id,
          ...(side === "confirm" ? { token: preview!.token } : {}),
        },
      });
      controller.signal.throwIfAborted();
      if (!response.ok || sessionStorage.getItem(recoveryKey(p))) throw Error();
      if (side === "confirm") {
        if (response.status !== 204) throw Error();
        apply(preview!.token!);
        return;
      }
      const token = response.headers.get("X-Heirloom-Listen") ?? undefined;
      const lead = Number(response.headers.get("X-Heirloom-Lead"));
      if (
        response.headers.get("Content-Type") !== "video/mp4" ||
        !(lead > 0 && lead <= 45) ||
        (side === "trial" && !token)
      )
        throw Error();
      const blob = await response.blob();
      controller.signal.throwIfAborted();
      show({ side, token, lead, url: URL.createObjectURL(blob) });
    } catch {
      if (!controller.signal.aborted)
        reset(
          "No pude verificar este cierre. Revisa la versión guardada y los archivos. El montaje sigue igual.",
        );
    } finally {
      if (job.current === controller) {
        job.current = null;
        wait(false);
      }
    }
  }
  const trial = preview?.side === "trial";
  return (
    <section
      className="notice recordingTrial closingTrial"
      aria-label="Sonido de la última foto"
    >
      <div>
        <strong>Seguir escuchando la grabación</strong>
        <p>
          Al aparecer la última foto, puedes dejar que la grabación siga{" "}
          {(frames / 30).toFixed(2).replace(".", ",")} s más, sin música. El
          fundido del sonido pasa al final. La imagen y la duración se
          mantienen.
        </p>
        <small>
          No se detectó voz en ese tramo. Escúchalo antes de decidir.
        </small>
      </div>
      <div className="actions">
        <button
          type="button"
          disabled={waiting}
          onClick={() => void open("saved")}
        >
          Escuchar el cierre actual
        </button>
        <button
          type="button"
          ref={trigger}
          disabled={waiting}
          onClick={() => void open("trial")}
        >
          Escuchar la prueba
        </button>
      </div>
      {preview && (
        <>
          <b>{trial ? "Prueba · La grabación continúa" : "Cierre guardado"}</b>
          <video
            key={preview.url}
            controls
            playsInline
            ref={video}
            src={preview.url}
            aria-label={
              trial ? "Prueba de la grabación sobre la foto" : "Cierre guardado"
            }
            onPlay={(e) =>
              document.dispatchEvent(
                new CustomEvent("heirloom:pause", { detail: e.currentTarget }),
              )
            }
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (
                trial &&
                v === video.current &&
                !v.muted &&
                v.volume > 0 &&
                !v.paused &&
                !v.seeking &&
                !document.hidden &&
                v.currentTime > (preview.lead + 2) / 30
              )
                heard(true);
            }}
            onError={(e) => {
              if (e.currentTarget === video.current)
                reset("No se pudo reproducir este cierre.");
            }}
          />
          {trial && (
            <button
              type="button"
              className="primary"
              disabled={waiting || !ready}
              onClick={() => void open("confirm")}
            >
              Usar en el borrador
            </button>
          )}
        </>
      )}
      {waiting && <small role="status">Comprobando el cierre…</small>}
      {(preview || waiting) && (
        <button
          type="button"
          onClick={() => {
            reset();
            requestAnimationFrame(() => trigger.current?.focus());
          }}
        >
          Cerrar prueba
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
