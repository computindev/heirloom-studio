import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ChevronDown, Play, Search } from "lucide-react";
import {
  clipForCue,
  finderInput,
  finderLimits,
  hasFinderCatalog,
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

const scopeUnavailable =
  "Este proyecto ya no tiene clips disponibles para la búsqueda. Elige otro.";

function projectChoices(projects: readonly Project[]) {
  const eligible = projects.filter(hasFinderCatalog);
  const byName = new Map<string, number>();
  for (const { name } of eligible)
    byName.set(name, (byName.get(name) ?? 0) + 1);
  const duplicates = new Map<string, number>();
  return eligible.map((project) => {
    const { name, catalog, updated } = project;
    if (byName.get(name) === 1) return { project, label: name };
    const date = new Date(updated).toLocaleDateString("es-ES", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    const count = catalog.clips.length;
    const detail = `${name} · ${count} ${count === 1 ? "clip" : "clips"} · ${date}`;
    const occurrence = (duplicates.get(detail) ?? 0) + 1;
    duplicates.set(detail, occurrence);
    return {
      project,
      label: occurrence > 1 ? `${detail} (${occurrence})` : detail,
    };
  });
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
  const [projectId, setProjectId] = useState("");
  const [searchedCatalog, setSearchedCatalog] = useState<Project["catalog"]>();
  const [includeYearNotes, setIncludeYearNotes] = useState(false);
  const [searchResult, setResult] = useState<FinderResult>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController>(null);
  const navigate = useNavigate();
  const choices = useMemo(() => projectChoices(projects), [projects]);
  const catalog = choices.find(({ project }) => project.id === projectId)
    ?.project.catalog;
  const scopeMissing = !!projectId && !catalog;
  const input = scopeMissing
    ? undefined
    : finderInput({ query, includeYearNotes, ...(projectId && { projectId }) });
  const current = !scopeMissing && catalog === searchedCatalog;
  const result = current ? searchResult : undefined;

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!current) resetResult();
  }, [catalog, current]);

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
    setSearchedCatalog(catalog);
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const response = await searchLibrary({
        data: input,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        if (!response)
          setError("Escribe una palabra, un año o una pista del recuerdo.");
        else if ("scopeUnavailable" in response) setError(scopeUnavailable);
        else setResult(response);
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
        {!!(choices.length || scopeMissing) && (
          <label className="memoryFinderScope">
            Buscar en
            <select
              value={projectId}
              onChange={(event) => {
                setProjectId(event.currentTarget.value);
                resetResult();
              }}
            >
              <option value="">Todos los proyectos</option>
              {scopeMissing && (
                <option value={projectId} disabled>
                  Proyecto no disponible
                </option>
              )}
              {choices.map(({ project, label }) => (
                <option key={project.id} value={project.id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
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
        {current && busy && (
          <p>
            {projectId
              ? "Buscando en este proyecto…"
              : "Buscando en tus proyectos…"}
          </p>
        )}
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
                {projectId
                  ? "Se consultó una parte de los clips de este proyecto."
                  : "Se consultó una parte de los proyectos recientes con clips guardados. Elige un proyecto para buscar solo allí."}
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
      {scopeMissing && <p role="alert">{scopeUnavailable}</p>}
      {current && error && <p role="alert">{error}</p>}
      {!!result?.matches.length && (
        <ul className="memoryFinderResults" aria-label="Recuerdos encontrados">
          {result.matches.map((hit) => {
            const projectLabel =
              choices.find(({ project }) => project.id === hit.projectId)
                ?.label ?? hit.projectName;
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
                  <strong>{projectLabel}</strong>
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
                    aria-label={`${action}: ${projectLabel}, ${source}${cue}`}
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
                      {projectLabel} · {source}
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
