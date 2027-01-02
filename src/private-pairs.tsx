import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TVManager } from "./screening";
import { privatePairs } from "./server/functions/finder";

type Film = { id: string; number: number; frames: number };

const shelfChannel = "heirloom-private-copies";

// Announce only a change, never a movie, name, ID or phrase.
export function notifyPrivatePairs() {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(shelfChannel);
  channel.postMessage("changed");
  channel.close();
}

export function usePrivatePairs(open = false) {
  return useQuery({
    queryKey: ["privatePairs"],
    refetchInterval: open ? 2200 : false,
    queryFn: async ({ signal }): Promise<Film[]> => {
      const response = await privatePairs({ data: { action: "list" }, signal });
      if (!response.ok) throw Error();
      return response.json();
    },
    retry: false,
  });
}

export function PrivatePairs() {
  const client = useQueryClient();
  const [selected, select] = useState("");
  const [confirm, ask] = useState("");
  const [removing, pending] = useState(false);
  const [error, fail] = useState("");
  const [tv, openTV] = useState(false);
  const list = usePrivatePairs(!!selected);
  useEffect(() => {
    const changed = () => {
      void client.invalidateQueries({ queryKey: ["privatePairs"] });
    };
    const channel =
      typeof BroadcastChannel === "undefined"
        ? null
        : new BroadcastChannel(shelfChannel);
    if (channel) channel.onmessage = changed;
    window.addEventListener("pageshow", changed);
    return () => {
      window.removeEventListener("pageshow", changed);
      channel?.close();
    };
  }, [client]);
  useEffect(() => {
    if (selected && list.data && !list.data.some((f) => f.id === selected))
      select("");
    if (confirm && list.data && !list.data.some((f) => f.id === confirm))
      ask("");
  }, [selected, confirm, list.data]);
  async function remove(id: string) {
    fail("");
    pending(true);
    try {
      const response = await privatePairs({ data: { action: "remove", id } });
      if (response.status !== 204) throw Error();
      notifyPrivatePairs();
      await client.cancelQueries({ queryKey: ["privatePairs"] });
      client.setQueryData<Film[]>(["privatePairs"], (films) =>
        films?.filter((film) => film.id !== id),
      );
      ask("");
      if (selected === id) select("");
    } catch {
      void client.invalidateQueries({ queryKey: ["privatePairs"] });
      fail("No se pudo quitar la copia. Vuelve a intentarlo.");
    } finally {
      pending(false);
    }
  }
  if (list.isError)
    return (
      <p role="alert">
        No se pudieron abrir las películas privadas.{" "}
        <button type="button" onClick={() => void list.refetch()}>
          Volver a comprobar
        </button>
      </p>
    );
  if (!list.data?.length) return null;
  return (
    <section
      className="twoRecordings"
      id="peliculas-privadas"
      aria-label="Películas privadas en este Mac"
    >
      <h2>Películas privadas en este Mac</h2>
      <p>Fragmentos con voz que elegiste guardar.</p>
      <details onToggle={(e) => openTV(e.currentTarget.open)}>
        <summary>Ver en una TV</summary>
        <p>
          Comprueba el número de copia y elige una pantalla de la familia en
          Gestionar pantallas. Solo esa TV tendrá permiso, hasta 24 horas.
          Puedes retirarlo desde el gestor.
        </p>
        {tv && <TVManager />}
      </details>
      <ul className="memoryFinderResults">
        {list.data.map(({ id, number, frames }) => (
          <li key={id}>
            <strong>Dos grabaciones · Copia {number}</strong>
            <span>
              {(frames / 30).toLocaleString("es", { maximumFractionDigits: 1 })}{" "}
              s
            </span>
            <div className="actions">
              <button
                type="button"
                aria-expanded={selected === id}
                onClick={() => {
                  document.dispatchEvent(new Event("heirloom:pause"));
                  select(selected === id ? "" : id);
                }}
              >
                {selected === id
                  ? "Cerrar película privada"
                  : "Ver película privada"}
              </button>
              <button
                type="button"
                disabled={removing}
                onClick={() => {
                  document.dispatchEvent(new Event("heirloom:pause"));
                  ask(id);
                }}
              >
                Quitar copia
              </button>
            </div>
            {selected === id && <PrivatePlayer id={id} />}
            {confirm === id && (
              <div>
                <p>
                  ¿Quitar la copia {number} de este Mac? También se retirará el
                  permiso para verla en la TV. Los originales y sus marcas se
                  conservan.
                </p>
                <div className="actions">
                  <button
                    type="button"
                    disabled={removing}
                    onClick={() => ask("")}
                  >
                    Conservar copia
                  </button>
                  <button
                    type="button"
                    disabled={removing}
                    onClick={() => void remove(id)}
                  >
                    Sí, quitar esta copia
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function PrivatePlayer({ id }: { id: string }) {
  const player = useRef<HTMLVideoElement>(null);
  const [url, show] = useState("");
  const [error, fail] = useState(false);
  const client = useQueryClient();
  useEffect(() => {
    const video = player.current;
    return () => {
      if (video) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
    };
  }, [url, error]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let src = "";
    const pause = () => player.current?.pause();
    const hide = () => {
      if (document.hidden) pause();
    };
    document.addEventListener("heirloom:pause", pause);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", pause);
    void privatePairs({ data: { action: "watch", id }, signal })
      .then(async (response) => {
        if (
          !response.ok ||
          response.headers.get("content-type") !== "video/mp4"
        )
          throw Error();
        const blob = await response.blob();
        if (signal.aborted) return;
        src = URL.createObjectURL(blob);
        show(src);
      })
      .catch(() => {
        if (!signal.aborted) fail(true);
      });
    return () => {
      controller.abort();
      if (src) URL.revokeObjectURL(src);
      document.removeEventListener("heirloom:pause", pause);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", pause);
    };
  }, [id]);
  if (error)
    return (
      <p role="alert">La copia ya no está disponible o no se pudo verificar.</p>
    );
  return url ? (
    <video
      ref={player}
      controls
      playsInline
      preload="metadata"
      disableRemotePlayback
      disablePictureInPicture
      controlsList="nodownload noremoteplayback"
      src={url}
      aria-label="Película privada guardada"
      onPlay={() =>
        void client.invalidateQueries({ queryKey: ["privatePairs"] })
      }
      onError={() => fail(true)}
    />
  ) : (
    <p role="status">Comprobando la copia…</p>
  );
}
