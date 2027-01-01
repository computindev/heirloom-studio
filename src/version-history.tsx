import { archivalSilence } from "./archival-silence";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import type { Project } from "./schemas/commands";
import { versionHistory } from "./server/functions/versions";

export function VersionHistory({
  p,
  disabled,
  propose,
}: {
  p: Project;
  disabled: boolean;
  propose: (revision: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [revision, select] = useState<number>();
  const available = !!p.edl && p.revision > 1;
  const pending = p.run.status === "queued" || p.run.status === "running";
  const versions = useQuery({
    queryKey: [
      "editVersions",
      p.id,
      p.revision,
      p.edl?.catalogHash,
      p.musicFrames,
      p.run.id,
    ],
    queryFn: () =>
      versionHistory({
        data: { projectId: p.id, expectedRevision: p.revision },
      }),
    enabled: available && open && !pending,
    retry: false,
  });
  if (!available) return null;
  const selected =
    versions.data?.find((v) => v.revision === revision) ?? versions.data?.[0];
  const canWatch =
    selected?.protectedConflict &&
    [...(p.history ?? []), ...(p.archive?.films ?? [])].some(
      (f) => f.revision === selected.revision,
    );
  return (
    <details className="act" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Historial de edición</summary>
      <div className="stack" style={{ marginTop: 12, gap: 12 }}>
        {pending ? (
          <small>
            Espera a que termine el trabajo para consultar el historial.
          </small>
        ) : versions.isError ? (
          <div className="actions">
            <small>No se pudo consultar el historial.</small>
            <button type="button" onClick={() => void versions.refetch()}>
              Reintentar
            </button>
          </div>
        ) : versions.isPending ? (
          <small role="status">Buscando versiones…</small>
        ) : !selected ? (
          <small>
            No hay versiones anteriores compatibles con esta edición.
          </small>
        ) : (
          <>
            <label>
              Versión anterior
              <select
                value={selected.revision}
                onChange={(e) => select(Number(e.target.value))}
              >
                {versions.data.map((v) => (
                  <option key={v.revision} value={v.revision}>
                    Versión {v.revision} ·{" "}
                    {v.protectedConflict
                      ? "Protección en conflicto"
                      : v.cuts +
                        " cortes · " +
                        (v.frames / 30).toFixed(1) +
                        " s"}
                  </option>
                ))}
              </select>
            </label>
            <small>
              {
                {
                  natural: "Color natural",
                  sun: "Color cálido",
                  silver: "Blanco y negro",
                }[selected.color]
              }
              {selected.hasTitles ? " · Con rótulos" : " · Sin rótulos"}
              {selected.differentMusic &&
                " · La versión anterior usaba otra pista"}
            </small>
            {selected.protectedConflict ? (
              <small role="status">
                {p.edl?.keptMoment?.answer
                  ? "Esta versión cambia la respuesta protegida o su mezcla."
                  : "Esta versión cambia la toma protegida o su sonido."}{" "}
                {canWatch && "Puedes verla en Vista previa. "}
                Para proponerla, quita la protección en Montaje y guarda la
                edición.
              </small>
            ) : (
              <small>
                La propuesta recupera los cortes y el acabado{" "}
                {p.musicId === archivalSilence
                  ? "con el silencio original"
                  : "con la pista actual"}
                . Podrás revisarla antes de exportar una nueva versión.
              </small>
            )}
            <div className="actions">
              <button
                type="button"
                disabled={
                  disabled ||
                  selected.protectedConflict ||
                  !!p.proposal ||
                  versions.isFetching
                }
                onClick={() => propose(selected.revision)}
              >
                <History aria-hidden="true" /> Proponer versión{" "}
                {selected.revision}
              </button>
              {p.proposal && (
                <small>Primero acepta o descarta la propuesta pendiente.</small>
              )}
            </div>
          </>
        )}
      </div>
    </details>
  );
}
