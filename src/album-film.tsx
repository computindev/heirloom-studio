import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Play, Pause } from "lucide-react";
import { useAudition } from "./music/audition";
import type { Approval } from "./server/functions/album-film.server";
import { checkAlbumSelection, makeAlbumFilm } from "./server/functions/years";

type Props = {
  stamp: Omit<Approval, "slow">;
  sources: readonly {
    projectId: string;
    year: number;
  }[];
  busy: boolean;
};
export function AlbumFilm(props: Props) {
  const [open, show] = useState(false);
  const [slow, hold] = useState(false);
  const [saving, save] = useState(false);
  const [failure, fail] = useState("");
  const [saved, done] = useState<Record<string, string>>({});
  const client = useQueryClient();
  const pace = slow ? "18" : "10,8";
  async function keep() {
    document.dispatchEvent(new Event("heirloom:pause"));
    save(true);
    fail("");
    try {
      const result = await makeAlbumFilm({ data: { ...props.stamp, slow } });
      if (!result.ok) return fail(result.error);
      done((previous) => ({ ...previous, [pace]: result.value.projectId }));
      void client.invalidateQueries({ queryKey: ["library"] });
    } catch {
      fail(
        "No se pudo confirmar la película. Revisa Mis proyectos o vuelve a intentarlo.",
      );
    } finally {
      save(false);
    }
  }
  return (
    <details
      className="threeYearFilm"
      onToggle={(e) => {
        if (e.currentTarget !== e.target) return;
        if (e.currentTarget.open)
          document.dispatchEvent(new Event("heirloom:pause"));
        show(e.currentTarget.open);
      }}
    >
      <summary>Ver las tres fotos con música</summary>
      {open && (
        <>
          <label className="yearPace">
            <input
              type="checkbox"
              checked={slow}
              disabled={saving}
              onChange={(e) => {
                fail("");
                hold(e.target.checked);
              }}
            />
            Dar más tiempo a cada foto · 6 s
          </label>
          <Film
            key={pace}
            {...props}
            slow={slow}
            saving={saving}
            saved={saved[pace]}
            keep={keep}
          />
          {failure && <p role="alert">{failure}</p>}
        </>
      )}
    </details>
  );
}

function Film({
  stamp,
  sources,
  slow,
  busy,
  saving,
  saved,
  keep,
}: Props & {
  slow: boolean;
  saving: boolean;
  saved?: string;
  keep: () => void;
}) {
  const selection = useQuery({
    queryKey: ["threeYearPreview", stamp.filmReview, slow],
    queryFn: ({ signal }) =>
      checkAlbumSelection({ data: { ...stamp, slow }, signal }),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    networkMode: "always",
  });
  const posters =
    selection.data?.ok && !selection.isError ? selection.data.value : undefined;
  const frames = slow ? 540 : 324;
  const score = useAudition("walzer-tender", frames, "new", true);
  const sound = useRef<HTMLAudioElement>(null);
  const [loaded, show] = useState(0);
  const [error, warn] = useState("");
  const [at, seek] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [checking, wait] = useState(false);

  const generation = useRef(0);
  const ready = !!posters && loaded === 7 && score.ready;
  function follow(audio: HTMLAudioElement) {
    seek(Math.min(2, Math.floor((audio.currentTime * 90) / frames)));
  }
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const sync = () => {
      const audio = sound.current;
      if (!audio || audio.paused) return;
      follow(audio);
      frame = requestAnimationFrame(sync);
    };
    sync();
    return () => cancelAnimationFrame(frame);
  }, [playing, frames]);
  useEffect(() => {
    const audio = sound.current!;
    const stop = () => {
      generation.current++;
      audio.pause();
      wait(false);
    };
    const hide = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hide);
    document.addEventListener("heirloom:pause", stop);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      document.removeEventListener("heirloom:pause", stop);
      generation.current++;
      audio.pause();
    };
  }, []);
  async function toggle() {
    const audio = sound.current!;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    document.dispatchEvent(new Event("heirloom:pause"));
    const version = ++generation.current;
    wait(true);
    warn("");
    try {
      const checked = await selection.refetch();
      if (version !== generation.current || document.hidden) return;
      if (checked.isError || !checked.data?.ok) return;
      if (audio.ended) audio.currentTime = 0;
      await audio.play();
    } catch {
      if (version === generation.current)
        warn("No se pudo iniciar la prueba. Vuelve a intentarlo.");
    } finally {
      if (version === generation.current) wait(false);
    }
  }
  return (
    <section className="threeYearWatch" aria-label="Película de tres años">
      {!posters &&
        (selection.isPending ? (
          <small role="status">Comprobando las tres fotos…</small>
        ) : (
          <div>
            <p role="alert">
              {selection.data && !selection.data.ok
                ? selection.data.error
                : "No se pudieron comprobar las fotos."}
            </p>
            <button
              type="button"
              disabled={selection.isFetching}
              onClick={() => {
                show(0);
                void selection.refetch();
              }}
            >
              Volver a comprobar las fotos
            </button>
          </div>
        ))}
      <div className="threeYearStill">
        {posters &&
          sources.map((s, i) => (
            <img
              key={s.projectId}
              src={posters[i]}
              alt={"Foto de " + s.year}
              aria-hidden={at !== i}
              onLoad={() => show((n) => n | (1 << i))}
              onError={() => {
                warn(
                  "Falta una foto. Recupera la copia de edición y vuelve a comparar.",
                );
                show((n) => n & ~(1 << i));
                sound.current?.pause();
              }}
            />
          ))}
      </div>
      <audio
        ref={sound}
        src={score.url}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => follow(e.currentTarget)}
        onEnded={() => {
          seek(2);
          setPlaying(false);
        }}
      />
      <div className="actions">
        <button
          type="button"
          onClick={toggle}
          disabled={!ready || checking || saving}
        >
          {playing ? (
            <Pause size={16} aria-hidden />
          ) : (
            <Play size={16} aria-hidden />
          )}
          {playing
            ? "Pausar película"
            : checking
              ? "Comprobando…"
              : "Reproducir los tres años"}
        </button>
        <span>
          {sources[at].year} · {at + 1} de 3
        </span>
      </div>
      <small>
        {slow ? "18" : "10,8"} s · Ternura de Walzer. Las fechas solo se ven
        aquí. La película usa cortes directos y conserva el encuadre.
      </small>
      {score.preparing && (
        <small role="status">Preparando la música en este equipo…</small>
      )}
      {score.failed && (
        <button type="button" onClick={score.retry}>
          Reintentar la música
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {saved ? (
        <a href={"/projects/" + saved}>
          Abrir Tres años · {slow ? "18" : "10,8"} s en Mis proyectos
        </a>
      ) : (
        <>
          <small>
            Al aprobar, se guarda «Tres años · {slow ? "18" : "10,8"} s» con
            copias de edición de estas fotos. Tus álbumes y notas quedan
            intactos. Quitar un permiso después no borra esta película.
          </small>
          <div className="actions">
            <button
              type="button"
              className="primary"
              onClick={keep}
              disabled={!ready || checking || busy || saving}
            >
              {saving ? "Guardando…" : "Crear película independiente"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
