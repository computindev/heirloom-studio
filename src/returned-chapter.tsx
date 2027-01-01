import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { ChapterFilm, ReturnedChapter } from "./chapters";
import { chapterDestinations } from "./server/functions/chapters";

declare module "@tanstack/react-router" {
  interface HistoryState {
    returnedChapter?: string;
  }
}

// Only the random token enters browser history. The choice lives in this tab
// until the intended preview takes it. A copied URL cannot replay it.
let pending: { token: string; choice: ReturnedChapter } | undefined;
export function takeReturnedChapter(projectId: string) {
  if (
    !pending ||
    pending.token !== history.state?.returnedChapter ||
    pending.choice.destination.projectId !== projectId
  )
    return;
  const { choice } = pending;
  pending = undefined;
  return choice;
}

export function ReturnedChapterPicker({ source }: { source: ChapterFilm }) {
  const [open, show] = useState(false);
  const [id, choose] = useState("");
  const [error, say] = useState("");
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ["chapter-destinations", source],
    queryFn: () => chapterDestinations({ data: source }),
    enabled: open,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const targets = query.data?.ok ? query.data.value : [];
  const chosen = targets.find((item) => item.projectId === id);
  async function go() {
    if (!chosen || query.isFetching) return;
    const { projectId, version, opening } = chosen;
    const token = crypto.randomUUID();
    pending = {
      token,
      choice: { source, destination: { projectId, version, opening } },
    };
    try {
      await navigate({
        to: "/projects/$projectId/preview",
        params: { projectId },
        state: { returnedChapter: token },
      });
    } catch {
      if (pending?.token === token) pending = undefined;
      say("No se pudo abrir la historia. Vuelve a intentarlo.");
    }
  }
  return (
    <div className="returnedChapter">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          if (!open) {
            choose("");
            say("");
          }
          show(!open);
        }}
      >
        Añadir este aporte a otra historia
      </button>
      {open && (
        <div className="chapterBody">
          {query.isFetching ? (
            <p role="status">Buscando historias…</p>
          ) : query.isError || query.data?.ok === false ? (
            <div className="chapterHelp">
              <p role="alert">
                {query.data?.ok === false
                  ? query.data.error
                  : "No se pudieron cargar las historias."}
              </p>
              <button onClick={() => void query.refetch()}>
                Volver a buscar
              </button>
            </div>
          ) : targets.length ? (
            <div className="chapterHelp">
              <label>
                Historia de destino
                <select
                  value={chosen ? id : ""}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">Elige una historia</option>
                  {targets.map((target, i) => (
                    <option key={target.projectId} value={target.projectId}>
                      {target.name}
                      {targets.some(
                        (other) =>
                          other !== target && other.name === target.name,
                      ) && " · Proyecto " + (i + 1)}
                    </option>
                  ))}
                </select>
              </label>
              <small>
                Revisa el título y el crédito del capítulo antes de preparar la
                propuesta.
              </small>
              {error && <p role="alert">{error}</p>}
              <button
                type="button"
                disabled={!chosen}
                onClick={() => void go()}
              >
                Revisar en esta historia
              </button>
            </div>
          ) : (
            <div className="chapterHelp">
              <p>No hay otra historia disponible para este aporte.</p>
              <small>
                Elige una historia que ya tenga una película exportada, sin
                propuestas pendientes y que aún no incluya este aporte.
              </small>
              <button onClick={() => void query.refetch()}>
                Volver a buscar
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
