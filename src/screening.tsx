import { useEffect, useMemo, useRef, useState } from "react";
import { Airplay, Maximize2, Tv, X } from "lucide-react";
import { CaptionControls } from "./caption-controls";
import { OwnerCaptions } from "./owner-captions";
import {
  editableCaptionEdition,
  type CaptionEdition,
} from "./owner-caption-track";
import { captionsFor } from "./captions";
import { activateTV, screenFilm, tvManager } from "./server/functions/api";
import type { Manager } from "./tv/ports";
import type { Project } from "./schemas/commands";

const publicationKey = (edition: CaptionEdition) =>
  [
    edition.projectId,
    edition.revision,
    edition.artifactId,
    edition.sha256,
  ].join("/");

export function Screening({
  p,
  src,
  native,
  video: viewing,
  visible = true,
  inspect = false,
  children,
}: {
  p: Project;
  src: string;
  native: boolean;
  video?: React.RefObject<HTMLVideoElement | null>;
  visible?: boolean;
  inspect?: boolean;
  children?: React.ReactNode;
}) {
  const standalone = useRef<HTMLVideoElement>(null);
  const video = viewing ?? standalone;
  const output = p.output!;
  const current = editableCaptionEdition(p);
  const publication = [
    output.revision,
    output.id,
    output.receipt?.final.sha256,
  ].join("/");
  // Keep the editor (including an unfinished input) mounted during a job.
  // The movie and TV controls always follow the live publication.
  const [pin, setPin] = useState<{
    edition: CaptionEdition;
    frames: number;
  } | null>(null);
  const edition = pin?.edition ?? current;
  const detached = Boolean(
    pin &&
    (!current || publicationKey(pin.edition) !== publicationKey(current)),
  );
  const captions = useMemo(() => {
    const archived = p.archive?.films?.some(
      (f) => f.id === output.id && f.revision === output.revision,
    );
    if (
      archived &&
      !p.archive?.captionFilms?.includes(
        "r" + output.revision + "-" + output.id,
      )
    )
      return [];
    return captionsFor(p);
  }, [p, output]);
  return (
    <div className="stack currentScreening" hidden={!visible}>
      <video
        aria-label={"Exportación actual · Versión " + output.revision}
        key={publication}
        ref={video}
        controls={!inspect}
        playsInline
        preload="metadata"
        src={src}
      />
      {visible && children}
      {edition ? (
        <OwnerCaptions
          key={publicationKey(edition)}
          edition={edition}
          frames={pin?.frames ?? output.frames}
          studioCues={captions}
          studioLanguage={p.speechLanguage}
          video={video}
          detached={detached}
          hold={(active) =>
            setPin(active ? { edition, frames: output.frames } : null)
          }
        />
      ) : (
        captions.length > 0 && (
          <CaptionControls
            key={"cc-" + publication}
            cues={captions}
            language={p.speechLanguage}
            video={video}
            revision={output.revision}
          />
        )
      )}
      <ScreeningOptions
        key={publication + "-" + p.revision}
        p={p}
        native={native}
        video={video}
      />
    </div>
  );
}

function ScreeningOptions({
  p,
  native,
  video,
}: {
  p: Project;
  native: boolean;
  video: React.RefObject<HTMLVideoElement | null>;
}) {
  const output = p.output!;
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, say] = useState(""),
    [busy, wait] = useState(false);
  const [showManager, setShowManager] = useState(false);
  const verified = output.receipt?.final.passed;
  const ready = verified && output.revision === p.revision;
  useEffect(() => {
    const v = video.current!;
    const failed = () =>
      say("Revisa el archivo o vuelve a exportar la película.");
    if (v.error) failed();
    v.addEventListener("error", failed);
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
      v.removeEventListener("error", failed);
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
      if (!document.fullscreenElement) {
        dialog.current?.showModal();
        setShowManager(true);
      }
      say("Pulsa el control de pantalla completa del vídeo para continuar.");
    }
  }
  return (
    <>
      {verified ? (
        <button
          className="primary tvOpen"
          onClick={() => {
            video.current?.pause();
            say("");
            dialog.current?.showModal();
            setShowManager(true);
          }}
        >
          <Tv />
          {ready ? "Ver en TV" : "Ver versión " + output.revision + " en TV"}
        </button>
      ) : (
        <small>
          Exporta la versión actual y verifica el MP4 para verlo en TV.
        </small>
      )}
      <dialog
        ref={dialog}
        onClose={(event) => {
          // Fullscreen can be denied before the queued close event arrives.
          if (!event.currentTarget.open) setShowManager(false);
        }}
        aria-label="Ver en TV"
        className="tvSheet"
      >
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
        {ready ? (
          <small>
            Con HDMI, mueve esta ventana a la TV. Para duplicar por AirPlay, usa
            el Centro de control del Mac. La duplicación muestra todo el
            escritorio. Cierra otras ventanas y mantén el equipo despierto.
          </small>
        ) : (
          <small>
            Esta es la última película verificada. Los cambios posteriores no se
            compartirán.
          </small>
        )}
        {verified && showManager && (
          <TVManager projectId={p.id} output={output} />
        )}
        <p role="status">{status}</p>
      </dialog>
    </>
  );
}

const tvInstructions = {
  off: "Heirloom TV funcionará solo en este equipo hasta que salgas de Studio. Se mantienen los permisos que ya diste.",
  ready:
    "Vincula una pantalla y elige si quieres compartir esta versión. Abrir el gestor no cambia los permisos.",
  blocked:
    "No se pudo confirmar que Heirloom TV use esta biblioteca. Cierra la otra sesión de TV y vuelve a comprobar.",
  failed:
    "No se pudo activar Heirloom TV. Comprueba que Studio siga abierto y que no haya otra sesión de TV activa.",
};

export function TVManager({
  projectId,
  output,
}:
  | {
      projectId: string;
      output: NonNullable<Project["output"]>;
    }
  | { projectId?: never; output?: never }) {
  const [manager, setManager] = useState<Manager>({ state: "off" });
  const [pending, setPending] = useState<"checking" | "starting" | null>(
    "checking",
  );
  const section = useRef<HTMLElement>(null);
  const requested = useRef(false);
  const checking = useRef(false);
  async function checkManager(activate = false) {
    // StrictMode replays the mount effect. A second response could replace
    // the result of a later explicit check after a library switch.
    if (checking.current) return;
    checking.current = true;
    setPending(activate ? "starting" : "checking");
    try {
      setManager(await (activate ? activateTV() : tvManager()));
    } catch {
      setManager({ state: "failed" });
    } finally {
      checking.current = false;
      setPending(null);
    }
  }
  useEffect(() => {
    void checkManager();
  }, []);
  useEffect(() => {
    if (pending || !requested.current) return;
    requested.current = false;
    section.current?.querySelector<HTMLElement>("a,button")?.focus();
  }, [pending]);
  return (
    <section
      ref={section}
      className="tvManager"
      aria-label="Gestionar pantallas"
      aria-live="polite"
    >
      <strong>
        {manager.state === "ready"
          ? "Heirloom TV está activo"
          : "Gestionar pantallas"}
      </strong>
      <small>
        {!output && manager.state === "ready"
          ? "Abrir el gestor no cambia los permisos. Elige una TV y busca Dos grabaciones."
          : tvInstructions[manager.state]}
      </small>
      {manager.state === "ready" && !pending ? (
        <>
          <a
            className="btn"
            target="_blank"
            rel="noreferrer"
            href={
              !output
                ? manager.address
                : manager.address +
                  "#" +
                  projectId +
                  "/" +
                  output.revision +
                  "/" +
                  output.id
            }
          >
            <Tv /> Gestionar pantallas
          </a>
          <button
            type="button"
            onClick={() => {
              requested.current = true;
              void checkManager();
            }}
          >
            Actualizar enlace
          </button>
        </>
      ) : (
        <button
          type="button"
          disabled={!!pending}
          onClick={() => {
            requested.current = true;
            void checkManager(manager.state !== "blocked");
          }}
        >
          <Tv />{" "}
          {pending === "starting"
            ? "Activando Heirloom TV…"
            : pending === "checking"
              ? "Buscando Heirloom TV…"
              : manager.state === "blocked"
                ? "Volver a comprobar"
                : "Activar Heirloom TV"}
        </button>
      )}
    </section>
  );
}
