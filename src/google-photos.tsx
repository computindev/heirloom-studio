import { useEffect, useRef, useState } from "react";
import type { measureAlbum } from "./album";
import { Images } from "lucide-react";

type Album = Awaited<ReturnType<typeof measureAlbum>>;
type Reply = {
  album?: Album;
  albumVersion?: string;
  id?: string;
  url?: string;
  message?: string;
  error?: string;
  authorizing?: boolean;
  folderId?: string;
  photos?: boolean;
  count?: number;
};
async function request(
  action: string,
  id?: string,
  cancel?: AbortSignal,
): Promise<Reply> {
  const r = await fetch("/api/google-photos", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Heirloom-Import": "1" },
    body: JSON.stringify({ action, id }),
    signal: cancel
      ? AbortSignal.any([cancel, AbortSignal.timeout(30000)])
      : AbortSignal.timeout(30000),
  });
  if (!r.ok) throw Error();
  return r.json();
}

export function GooglePhotos({
  disabled,
  onBusy,
  onReady,
}: {
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onReady: (
    folder: string,
    photos: boolean,
    count: number,
    album?: Album,
    albumVersion?: string,
  ) => Promise<void>;
}) {
  const [status, setStatus] = useState(""),
    [error, setError] = useState(""),
    [url, setUrl] = useState("");
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  async function connect() {
    if (disabled || current.current) return;
    const controller = (current.current = new AbortController());
    const signal = controller.signal;
    onBusy(true);
    setError("");
    setStatus("Preparando Google Fotos…");
    let id: string | undefined;
    try {
      const start = await request("start");
      if (start.error) {
        setError(start.error);
        return;
      }
      if (!start.id || !start.url) throw Error();
      id = start.id;
      if (signal.aborted) return;
      setUrl(start.url);
      setStatus(
        "Copia en este equipo únicamente lo que elijas para tu película. Google entrega vídeos recodificados. Gemini requiere otra autorización.",
      );
      while (!signal.aborted) {
        await new Promise((r) => setTimeout(r, 1500));
        if (signal.aborted) return;
        const state = await request("status", id, signal);
        if (signal.aborted) return;
        if (state.error) {
          id = undefined;
          setError(state.error);
          return;
        }
        if (state.folderId) {
          id = undefined;
          await onReady(
            state.folderId,
            !!state.photos,
            state.count!,
            state.album,
            state.albumVersion,
          );
          return;
        }
        if (!state.authorizing) {
          setUrl("");
          setStatus(state.message ?? "Conectando…");
        }
      }
    } catch {
      if (!signal.aborted)
        setError(
          "Se interrumpió la conexión. Revisa tus carpetas antes de repetir la importación.",
        );
    } finally {
      if (id) {
        const end = await request("cancel", id).catch(() => undefined);
        if (end?.folderId)
          await onReady(
            end.folderId,
            !!end.photos,
            end.count!,
            end.album,
            end.albumVersion,
          ).catch(() =>
            setError(
              "La copia ya estaba lista. Revisa la carpeta de Google Fotos.",
            ),
          );
      }
      if (current.current === controller) {
        current.current = null;
        setUrl("");
        setStatus("");
        onBusy(false);
      }
    }
  }
  return (
    <section className="googlePhotos" aria-label="Google Fotos">
      {status ? (
        <>
          <p role="status">{status}</p>
          <div>
            {url && (
              <a href={url} target="_blank" rel="noopener noreferrer">
                Abrir Google Fotos ↗
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                current.current?.abort();
                setStatus("Cerrando la selección…");
                setUrl("");
              }}
            >
              Cancelar
            </button>
          </div>
        </>
      ) : (
        <button type="button" disabled={disabled} onClick={connect}>
          <Images size={17} />
          Importar desde Google Fotos
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
