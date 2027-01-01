import { useEffect, useRef, useState } from "react";
import type { Project } from "./schemas/commands";
import { cameraDays, type CameraPhoto } from "./one-day";
import { reviewDayDates } from "./server/functions/years";
import { FilmProposal } from "./years";

type Result = Extract<
  Awaited<ReturnType<typeof reviewDayDates>>,
  { ok: true }
>["value"];
const dayLabel = (day: string) =>
  new Intl.DateTimeFormat("es", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(day + "T12:00:00Z"));

function DaySearch({
  p,
  close,
  approving,
  setApproving,
}: {
  p: Project;
  close: () => void;
  approving: boolean;
  setApproving: (busy: boolean) => void;
}) {
  const [page, setPage] = useState<Result>();
  const [choice, choose] = useState("");
  const [omitted, omit] = useState(new Set<string>());
  const [progress, setProgress] = useState<number>();
  const loading = progress !== undefined;
  const [error, warn] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function scan() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setProgress(0);
    warn("");
    try {
      let after: string | undefined;
      let limited = false;
      const candidates: CameraPhoto[] = [];
      do {
        const reply = await reviewDayDates({
          data: { projectId: p.id, ...(after ? { after } : {}) },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!reply.ok) throw Error();
        const next = reply.value;
        if (next.status !== "scanned") return setPage(next);
        if (next.candidates.some((c) => !clips.has(c.sourceHash)))
          return setPage({ status: "changed" });
        candidates.push(...next.candidates);
        limited ||= next.limited;
        setProgress(next.checked);
        after = next.next;
        if (!after) setPage({ ...next, candidates, limited });
      } while (after);
    } catch {
      if (!controller.signal.aborted)
        warn("No se pudo completar la búsqueda. Inténtalo de nuevo.");
    } finally {
      if (!controller.signal.aborted) setProgress(undefined);
      request.current = null;
    }
  }
  if (p.archive?.originals === false || page?.status === "not-included")
    return (
      <p>
        Esta copia se recuperó sin los originales. Para buscar un día necesitas
        los JPEG de la cámara.
      </p>
    );
  const result = page?.status === "scanned" && page;
  const days = result ? cameraDays(result.candidates) : [];
  const group = days.find((g) => g.day === choice) ?? days[0];
  const selected =
    group?.photos.filter((photo) => !omitted.has(photo.sourceHash)) ?? [];
  const clips = new Map(
    p.catalog!.clips.map((clip, i) => [
      clip.sourceHash,
      { clip, number: i + 1 },
    ]),
  );
  return (
    <section className="oneDay" aria-label="Fotos de un mismo día">
      {!result ? (
        <>
          <p>
            Compara la fecha y la hora que guardó la cámara en los JPEG de este
            proyecto. La búsqueda se hace en este equipo.
          </p>
          {page?.status === "changed" && (
            <p role="status">
              Las fotos o las notas cambiaron. Vuelve a buscar en la carpeta
              actual.
            </p>
          )}
          {page?.status === "unavailable" && (
            <p role="status">
              No se pudo abrir la carpeta de originales. Comprueba que el disco
              está conectado.
            </p>
          )}
          <button type="button" disabled={loading} onClick={() => void scan()}>
            {loading ? "Buscando días…" : "Buscar días en mis fotos"}
          </button>
          {loading && (
            <>
              <small role="status">{progress} JPEG revisados</small>
              <button type="button" onClick={close}>
                Cancelar búsqueda
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <small role="status">
            {result.checked} JPEG revisados.{" "}
            {result.limited &&
              "Algunos archivos superan el límite de lectura. "}
          </small>
          {group ? (
            <>
              {days.length > 1 ? (
                <label>
                  Elige un día
                  <select
                    disabled={approving || loading}
                    value={group.day}
                    onChange={(e) => choose(e.target.value)}
                  >
                    {days.map((g) => (
                      <option key={g.day} value={g.day}>
                        {dayLabel(g.day)} · {g.photos.length} fotos
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <h3>{dayLabel(group.day)}</h3>
              )}
              <p>
                Estas fotos tienen la misma fecha de cámara. Podrían ser de
                momentos distintos o de un escaneo. Desmarca las que no
                correspondan a tu historia.
              </p>
              <fieldset
                className="oneDayPhotos"
                disabled={loading || approving}
              >
                <legend>{dayLabel(group.day)} · hora de la cámara</legend>
                {group.photos.map((photo) => {
                  const entry = clips.get(photo.sourceHash)!;
                  return (
                    <label key={photo.sourceHash}>
                      <input
                        type="checkbox"
                        checked={!omitted.has(photo.sourceHash)}
                        onChange={(e) => {
                          const next = new Set(omitted);
                          if (e.currentTarget.checked)
                            next.delete(photo.sourceHash);
                          else next.add(photo.sourceHash);
                          omit(next);
                        }}
                      />
                      <img
                        src={
                          "/api/media/" + p.id + "/" + entry.clip.keyframeIds[1]
                        }
                        loading="lazy"
                        alt=""
                      />
                      <span>
                        {photo.clock}
                        <small>Clip {entry.number}</small>
                      </span>
                    </label>
                  );
                })}
              </fieldset>
              {group.photos.length > 12 && (
                <button
                  type="button"
                  disabled={approving}
                  onClick={() => {
                    const next = new Set(omitted);
                    for (const photo of group.photos) {
                      if (selected.length) next.add(photo.sourceHash);
                      else next.delete(photo.sourceHash);
                    }
                    omit(next);
                  }}
                >
                  {selected.length
                    ? "Desmarcar todas las de este día"
                    : "Marcar todas las de este día"}
                </button>
              )}
              {selected.length >= 2 ? (
                <FilmProposal
                  key={selected.map((c) => c.sourceHash).join("/")}
                  p={p}
                  sources={selected.map((c) => c.sourceHash)}
                  evidence={{
                    day: group.day,
                    positions: selected.map((c) => c.position),
                  }}
                  revision={result.revision}
                  busy={loading}
                  onApproving={setApproving}
                />
              ) : (
                <p role="status">
                  Marca al menos dos fotos de este día para probar la película.
                </p>
              )}
            </>
          ) : (
            <p>
              No se han encontrado dos fotos distintas con la misma fecha de
              cámara entre los JPEG revisados.
            </p>
          )}
          <small>
            Solo se incluyen fotos con fecha original de captura (EXIF). Se
            omiten los vídeos y las fotos cuya fecha contradice una nota, es
            aproximada o está excluida.
          </small>
          <div className="actions">
            <button type="button" disabled={approving} onClick={close}>
              Cerrar la búsqueda
            </button>
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export function OneDayReview({ p }: { p: Project }) {
  const [open, setOpen] = useState(false);
  const [approving, setApproving] = useState(false);
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function follow() {
      if (location.hash !== "#un-dia") return;
      setOpen(true);
      panel.current?.scrollIntoView({ block: "start" });
      panel.current?.querySelector("summary")?.focus({ preventScroll: true });
    }
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  return (
    <details
      ref={panel}
      className="years"
      id="un-dia"
      open={open}
      onToggle={(e) => {
        if (e.target === e.currentTarget) setOpen(e.currentTarget.open);
      }}
    >
      <summary
        aria-disabled={approving}
        onClick={(e) => {
          if (approving) e.preventDefault();
        }}
      >
        Fotos de un mismo día
      </summary>
      {open && (
        <DaySearch
          p={p}
          approving={approving}
          setApproving={setApproving}
          key={p.catalog!.clips.map((c) => c.sourceHash).join("/")}
          close={() => {
            setOpen(false);
            panel.current?.querySelector("summary")?.focus();
          }}
        />
      )}
    </details>
  );
}
