import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ChevronDown, Play, Search } from "lucide-react";
import {
  clipForCue,
  finderInput,
  finderLimits,
  type FinderResult,
  type MemoryMatch,
  type MemoryReason,
} from "./library-finder-contract";
import { sendMemoryCue, takeMemoryCue } from "./library-finder-handoff";
import { searchLibrary } from "./server/functions/finder";
import { ClipPreview } from "./clip-explorer";
import { previewNeedsReview } from "./clip-search";
import type { Project } from "./schemas/commands";
import "./library-finder.css";

const reasons: Record<MemoryReason, string> = {
  transcript: "Frase transcrita",
  description: "Descripción del clip",
  voice: "Posible voz",
  laughter: "Risa detectada",
  sonrisa: "Sonrisa señalada",
  abrazo: "Abrazo señalado",
  note: "Nota privada de año",
};

function cueTime(frame: number) {
  const seconds = frame / 30;
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(2).padStart(5, "0").replace(".", ",")}`;
}

type LibraryProps = { projects: readonly Project[] };

export function LibraryFinder({ projects }: LibraryProps) {
  const [open, setOpen] = useState(false);
  return (
    <section
      className="memoryFinder"
      aria-label="Buscar recuerdos en mis proyectos"
    >
      <button
        className="memoryFinderToggle"
        type="button"
        aria-expanded={open}
        aria-controls="memory-finder-form"
        onClick={() => setOpen(!open)}
      >
        <Search aria-hidden />
        Buscar recuerdos en mis proyectos
        <ChevronDown aria-hidden className="memoryFinderChevron" />
      </button>
      <div id="memory-finder-form" hidden={!open}>
        {open && <FinderForm projects={projects} />}
      </div>
    </section>
  );
}

function FinderForm({ projects }: LibraryProps) {
  const [preview, setPreview] = useState<MemoryMatch>();
  const [query, setQuery] = useState("");
  const [includeYearNotes, setIncludeYearNotes] = useState(false);
  const [result, setResult] = useState<FinderResult>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController>(null);
  const navigate = useNavigate();
  const input = finderInput({ query, includeYearNotes });

  useEffect(() => () => request.current?.abort(), []);

  function resetResult() {
    request.current?.abort();
    request.current = null;
    setPreview(undefined);
    setResult(undefined);
    setError("");
    setBusy(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!input || request.current) return;
    resetResult();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const response = await searchLibrary({
        data: input,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        if (response) setResult(response);
        else setError("Escribe una palabra, un año o una pista del recuerdo.");
      }
    } catch {
      if (!controller.signal.aborted)
        setError("No se pudo buscar en tus proyectos. Prueba de nuevo.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  function openMatch({
    projectId,
    clipId,
    inFrame,
    outFrame,
    reviewAudio,
    clipSnapshot,
  }: MemoryMatch) {
    setPreview(undefined);
    sendMemoryCue({
      projectId,
      clipId,
      inFrame,
      outFrame,
      reviewAudio,
      clipSnapshot,
    });
    void navigate({
      to: "/projects/$projectId/catalog",
      params: { projectId },
      search: { escuchar: undefined },
    }).catch(() => {
      takeMemoryCue(projectId);
      setError("No se pudo abrir el clip. Prueba de nuevo.");
    });
  }

  return (
    <div className="memoryFinderBody">
      <form
        role="search"
        aria-label="Buscar en la biblioteca local"
        method="post"
        onSubmit={(event) => void submit(event)}
      >
        <p id="memory-finder-hint">
          Busca en los clips guardados, por ejemplo, «risas en el lago».
        </p>
        <div className="memoryFinderFields">
          <input
            type="search"
            aria-label="Pista del recuerdo"
            aria-describedby="memory-finder-hint"
            placeholder="Una frase, un lugar o un momento"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={finderLimits.query}
            value={query}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              resetResult();
            }}
          />
          <button type="submit" disabled={!input || busy}>
            Buscar
          </button>
        </div>
        <label className="memoryFinderOptIn">
          <input
            type="checkbox"
            checked={includeYearNotes}
            onChange={(event) => {
              setIncludeYearNotes(event.currentTarget.checked);
              resetResult();
            }}
          />
          Incluir notas privadas de año en esta búsqueda
        </label>
      </form>
      <div role="status" aria-live="polite" aria-atomic="true">
        {busy && <p>Buscando en tus proyectos…</p>}
        {result && (
          <>
            <p>
              {result.suggestionsNeeded
                ? "Prueba con un lugar, una palabra de la frase o un momento, como «risas»."
                : result.matches.length
                  ? `${result.matches.length} ${result.matches.length === 1 ? "coincidencia" : "coincidencias"}${result.resultLimit ? " mostradas" : ""}`
                  : "No encontramos coincidencias en los clips consultados. Prueba con otra palabra."}
            </p>
            {result.scanLimit && (
              <p>
                Se consultó una parte de los proyectos recientes con clips
                guardados.
              </p>
            )}
            {result.resultLimit && (
              <p>Añade una pista para acotar los resultados.</p>
            )}
            {result.notesUnavailable && (
              <p>No se pudieron consultar todas las notas privadas.</p>
            )}
            {result.mediaUnavailable && (
              <p>
                Algunos archivos coincidentes ya no están disponibles en el
                estudio.
              </p>
            )}
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {!!result?.matches.length && (
        <ul className="memoryFinderResults" aria-label="Recuerdos encontrados">
          {result.matches.map((hit) => {
            const source = `${hit.photo ? "Foto" : "Clip"} ${hit.clipNumber}`;
            const cue =
              hit.outFrame === undefined ? "" : ` · ${cueTime(hit.inFrame)}`;
            const action =
              !hit.reviewAudio && hit.hasAudio && hit.outFrame !== undefined
                ? "Escuchar en Clips"
                : "Abrir en Clips";
            return (
              <li
                key={`${hit.projectId}:${hit.clipId}:${hit.inFrame}:${hit.outFrame}`}
              >
                <div>
                  <strong>{hit.projectName}</strong>
                  <p>
                    {source}
                    {cue}
                  </p>
                  <p>
                    {hit.reasons.map((reason) => reasons[reason]).join(" · ")}
                  </p>
                  {hit.reviewAudio && (
                    <small>
                      Audio reservado o delicado. Tú decides si reproducirlo en
                      Clips.
                    </small>
                  )}
                </div>
                <div className="actions">
                  {result.matches.length > 1 && !hit.reviewAudio && (
                    <button
                      type="button"
                      aria-expanded={preview === hit}
                      onClick={() => setPreview(hit)}
                    >
                      {hit.hasAudio ? "Escuchar aquí" : "Ver aquí"}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`${action}: ${hit.projectName}, ${source}${cue}`}
                    onClick={() => openMatch(hit)}
                  >
                    <Play aria-hidden /> {action}
                  </button>
                </div>
                {preview === hit && (
                  <section
                    className="memoryPreview"
                    aria-label="Vista previa del recuerdo"
                  >
                    <strong>
                      {hit.projectName} · {source}
                      {cue}
                    </strong>
                    <InlinePreview
                      project={projects.find((p) => p.id === hit.projectId)}
                      hit={hit}
                    />
                    <button type="button" onClick={() => setPreview(undefined)}>
                      Cerrar vista previa
                    </button>
                  </section>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function InlinePreview({
  project,
  hit,
}: {
  project?: Project;
  hit: MemoryMatch;
}) {
  const clip = clipForCue(project, hit);
  if (!clip)
    return (
      <p role="alert">Este momento ya no está disponible. Vuelve a buscarlo.</p>
    );
  if (previewNeedsReview(clip, hit.inFrame, hit.outFrame))
    return (
      <p>
        Este fragmento contiene audio reservado o delicado. Ábrelo en Clips para
        revisarlo.
      </p>
    );
  return (
    <ClipPreview
      clip={clip}
      src={`/api/media/${hit.projectId}/${clip.proxyId}`}
      frame={hit.inFrame}
      outFrame={hit.outFrame}
      clipSnapshot={hit.clipSnapshot}
      excerptOnly
    />
  );
}
