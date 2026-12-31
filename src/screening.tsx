import { useEffect, useMemo, useRef, useState } from "react";
import { Airplay, Maximize2, Tv, X } from "lucide-react";
import { CaptionControls } from "./caption-controls";
import { captionsFor } from "./captions";
import { screenFilm } from "./server/functions/api";
import type { Project } from "./schemas/commands";

export function Screening({
  p,
  src,
  native,
}: {
  p: Project;
  src: string;
  native: boolean;
}) {
  const output = p.output!;
  const captions = useMemo(() => captionsFor(p), [p]);
  const dialog = useRef<HTMLDialogElement>(null),
    video = useRef<HTMLVideoElement>(null);
  const [status, say] = useState(""),
    [busy, wait] = useState(false);
  const ready = output.receipt?.final.passed && output.revision === p.revision;
  useEffect(() => {
    const v = video.current!;
    const stopped = () => {
      v.pause();
      say(
        "Se interrumpió la reproducción. Vuelve a conectar la pantalla y pulsa reproducir.",
      );
    };
    const route = () => {
      if (!document.fullscreenElement) v.pause();
    };
    window.addEventListener("offline", stopped);
    document.addEventListener("fullscreenchange", route);
    return () => {
      window.removeEventListener("offline", stopped);
      document.removeEventListener("fullscreenchange", route);
    };
  }, []);
  async function mac() {
    const v = video.current!;
    v.pause();
    wait(true);
    say("Comprobando la película…");
    try {
      const state = await screenFilm({
        data: {
          projectId: p.id,
          revision: output.revision,
          artifactId: output.id,
          seconds: v.ended ? 0 : v.currentTime,
        },
      });
      say(
        state === "airplay"
          ? "En Heirloom TV elige la pantalla AirPlay y pulsa reproducir. Si se desconecta, vuelve a elegirla en esa ventana."
          : state === "quicktime"
            ? "Se abrió QuickTime. En el Centro de control del Mac elige Duplicar pantalla y selecciona tu TV."
            : "No se pudo abrir la película. Revisa la versión exportada o utiliza pantalla completa.",
      );
    } catch {
      say("No se pudo conectar con Studio. Vuelve a intentarlo.");
    } finally {
      wait(false);
    }
  }
  async function fullscreen() {
    const v = video.current!;
    let entered = false;
    try {
      const position = v.ended ? 0 : v.currentTime;
      dialog.current?.close();
      v.currentTime = position;
      await v.requestFullscreen();
      entered = true;
      if (document.fullscreenElement !== v || v !== video.current) return;
      await v.play();
    } catch {
      // Exiting pauses the player and can reject a still-pending play().
      // The viewer explicitly left, so leave the rest of Studio available.
      if (v !== video.current || (entered && document.fullscreenElement !== v))
        return;
      if (!document.fullscreenElement) dialog.current?.showModal();
      say("Pulsa el control de pantalla completa del vídeo para continuar.");
    }
  }
  return (
    <>
      <video
        key={output.id}
        ref={video}
        controls
        playsInline
        preload="metadata"
        src={src}
        onError={() =>
          say("Revisa el archivo o vuelve a exportar la película.")
        }
      />
      {captions.length > 0 && (
        <CaptionControls
          key={"cc-" + output.id}
          cues={captions}
          language={p.speechLanguage}
          video={video}
          revision={output.revision}
        />
      )}
      {ready ? (
        <button
          className="primary tvOpen"
          onClick={() => {
            video.current?.pause();
            say("");
            dialog.current?.showModal();
          }}
        >
          <Tv />
          Ver en TV
        </button>
      ) : (
        <small>
          Exporta la versión actual y verifica el MP4 para verlo en TV.
        </small>
      )}
      <dialog ref={dialog} aria-label="Ver en TV" className="tvSheet">
        <div className="tvHeading">
          <span>HEIRLOOM TV</span>
          <button
            onClick={() => dialog.current?.close()}
            aria-label="Cerrar opciones de TV"
          >
            <X />
          </button>
        </div>
        <h2>{p.name}</h2>
        <p>
          Versión {output.revision} ·{" "}
          {(output.frames / 30).toLocaleString("es", {
            maximumFractionDigits: 1,
          })}{" "}
          s · {output.receipt?.final.width} × {output.receipt?.final.height}
        </p>
        {ready && native && (
          <button className="primary" onClick={mac} disabled={busy}>
            <Airplay /> Abrir en el Mac para AirPlay
          </button>
        )}
        {ready && (
          <button onClick={fullscreen} disabled={busy}>
            <Maximize2 /> Reproducir a pantalla completa
          </button>
        )}
        <small>
          Con HDMI, mueve esta ventana a la TV. Para duplicar por AirPlay, usa
          el Centro de control del Mac. La duplicación muestra todo el
          escritorio. Cierra otras ventanas y mantén el equipo despierto.
        </small>
        <p role="status">{status}</p>
      </dialog>
    </>
  );
}
