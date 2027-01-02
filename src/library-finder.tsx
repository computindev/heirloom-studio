import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useQuery } from "@tanstack/react-query";
import {
  announceVoiceChange,
  useVoiceChanges,
  useNotebookChanges,
} from "./notebook-notifications";
import { useNavigate } from "@tanstack/react-router";
import { AudioLines, ChevronDown, Play, Search } from "lucide-react";
import {
  clipForCue,
  canSuggestVoice,
  type MemoryCue,
  finderInput,
  finderLimits,
  hasFinderCatalog,
  type FinderResult,
  type MemoryMatch,
  type YearPhraseMatch,
  type MemoryReason,
} from "./library-finder-contract";
import {
  sendMemoryCue,
  takeMemoryCue,
  sendVoiceReply,
  takeVoiceReply,
} from "./library-finder-handoff";
import {
  searchLibrary,
  checkMarkedSource,
  voiceIdea,
  changeVoiceIdea,
} from "./server/functions/finder";
import { ClipPreview } from "./clip-explorer";
import { cueTime, previewNeedsReview } from "./clip-search";
import type { Project } from "./schemas/commands";
import { TwoRecordings } from "./two-recordings";
import "./library-finder.css";

const reasons: Record<MemoryReason, string> = {
  transcript: "Frase transcrita",
  ownerVoice: "Frase marcada por ti",
  description: "Descripción del clip",
  voice: "Posible voz",
  laughter: "Risa detectada",
  sonrisa: "Sonrisa señalada",
  abrazo: "Abrazo señalado",
  note: "Nota privada de año",
};

function pauseOnDetach(video: HTMLVideoElement | null) {
  if (video) return () => video.pause();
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
  const [listening, setListening] = useState<"voice" | "search">();
  return (
    <>
      <section
        className="memoryFinder"
        aria-label="Buscar recuerdos en mis proyectos"
      >
        <button
          className="memoryFinderToggle"
          type="button"
          aria-expanded={open}
          aria-controls="memory-finder-form"
          onClick={() => {
            setOpen(!open);
            setListening(undefined);
          }}
        >
          <Search aria-hidden />
          Buscar recuerdos en mis proyectos
          <ChevronDown aria-hidden className="memoryFinderChevron" />
        </button>
        <div id="memory-finder-form" hidden={!open}>
          {open && (
            <FinderForm
              projects={projects}
              active={listening === "search"}
              onListen={() => setListening("search")}
            />
          )}
        </div>
      </section>
      <VoiceSuggestion
        projects={projects}
        active={listening === "voice"}
        onListen={() => setListening("voice")}
      />
    </>
  );
}

type ListenProps = LibraryProps & { active: boolean; onListen: () => void };
function FinderForm({ projects, active, onListen }: ListenProps) {
  const [preview, setPreview] = useState<MemoryMatch | YearPhraseMatch>();
  const [film, setFilm] = useState<YearPhraseMatch>();
  const [failedFilms, setFailedFilms] = useState<string[]>([]);
  useEffect(() => {
    if (!active) {
      setPreview(undefined);
      setFilm(undefined);
    }
  }, [active]);
  const [query, setQuery] = useState("");
  const [projectId, setProjectId] = useState("");
  const [searchedCatalog, setSearchedCatalog] = useState<Project["catalog"]>();
  const [mode, setMode] = useState<"clips" | "notes" | "marks" | "years">(
    "clips",
  );
  const markedPhrases = mode === "marks";
  const compareYears = mode === "years";
  const includeYearNotes = mode === "notes";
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
    : finderInput({
        query,
        includeYearNotes,
        ...(markedPhrases && { markedPhrases: true }),
        ...(compareYears && { compareYears: true }),
        ...(projectId && { projectId }),
      });
  const current = !scopeMissing && catalog === searchedCatalog;
  const result = current ? searchResult : undefined;

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!current) resetResult();
  }, [catalog, current]);

  useEffect(() => {
    if (!markedPhrases) return;
    function leave() {
      resetResult();
      setQuery("");
      setMode("clips");
    }
    const hide = () => {
      if (document.hidden) leave();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", leave);
    };
  }, [markedPhrases]);

  useNotebookChanges(() => {
    if (markedPhrases) setQuery("");
    if (searchResult || request.current) {
      resetResult();
      setError("Han cambiado las notas de año. Vuelve a buscar la frase.");
    }
  }, compareYears || markedPhrases);

  function unavailable() {
    resetResult();
    if (markedPhrases) setQuery("");
    setError(
      markedPhrases
        ? "Este momento ha cambiado o ya no está disponible. Vuelve a buscar la frase."
        : "La comparación ya no está disponible. Vuelve a buscar la frase.",
    );
  }

  function changeMode(next: typeof mode) {
    if (markedPhrases) setQuery("");
    setMode(next);
    resetResult();
  }

  function resetResult() {
    request.current?.abort();
    request.current = null;
    setPreview(undefined);
    setFilm(undefined);
    setFailedFilms([]);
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
          {compareYears || markedPhrases
            ? "Escribe las palabras que recuerdas, por ejemplo, «te quiero»."
            : "Busca en los clips guardados, por ejemplo, «risas en el lago»."}
        </p>
        <div className="memoryFinderFields">
          <input
            type="search"
            aria-label="Pista del recuerdo"
            aria-describedby="memory-finder-hint"
            placeholder={
              compareYears || markedPhrases
                ? "Las palabras de la frase"
                : "Una frase, un lugar o un momento"
            }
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
                if (markedPhrases) setQuery("");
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
        {!compareYears && !markedPhrases && (
          <label className="memoryFinderOptIn">
            <input
              type="checkbox"
              checked={includeYearNotes}
              onChange={(event) => {
                changeMode(event.currentTarget.checked ? "notes" : "clips");
              }}
            />
            Incluir notas privadas de año en esta búsqueda
          </label>
        )}
        <label className="memoryFinderOptIn">
          <input
            type="checkbox"
            checked={markedPhrases}
            aria-describedby={markedPhrases ? "memory-finder-marks" : undefined}
            onChange={(event) => {
              changeMode(event.currentTarget.checked ? "marks" : "clips");
            }}
          />
          Buscar en mis frases marcadas
        </label>
        {markedPhrases && (
          <p id="memory-finder-marks">
            Esta búsqueda muestra las palabras y el fragmento que guardaste en
            tus notas privadas.
          </p>
        )}
        <label className="memoryFinderOptIn">
          <input
            type="checkbox"
            checked={compareYears}
            aria-describedby="memory-finder-years"
            onChange={(event) => {
              changeMode(event.currentTarget.checked ? "years" : "clips");
            }}
          />
          Escuchar la misma frase en distintos años
        </label>
        <p id="memory-finder-years">
          Esta opción consulta las transcripciones y las frases que marcaste en
          tus notas privadas. Solo muestra el año confirmado de cada grabación.
        </p>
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
              {compareYears
                ? result.matches.length
                  ? `La frase aparece en ${result.matches.length} años${result.resultLimit ? " mostrados" : ""}. Elige un año para escucharla.`
                  : "No encontramos la frase en grabaciones distintas de al menos dos años confirmados."
                : markedPhrases
                  ? result.matches.length
                    ? `${result.matches.length} ${result.matches.length === 1 ? "frase marcada" : "frases marcadas"}`
                    : "No encontramos esas palabras en tus frases marcadas."
                  : result.suggestionsNeeded
                    ? "Prueba con un lugar, una palabra de la frase o un momento, como «risas»."
                    : result.matches.length
                      ? `${result.matches.length} ${result.matches.length === 1 ? "coincidencia" : "coincidencias"}${result.resultLimit ? " mostradas" : ""}`
                      : "No encontramos coincidencias en los clips consultados. Prueba con otra palabra."}
            </p>
            {compareYears && !result.matches.length && (
              <p>
                Si falta una palabra en la transcripción, abre Clips y entra en
                «Recuerdos entre años». Puedes marcar una frase junto a una nota
                con fecha confirmada.
              </p>
            )}
            {result.scanLimit && (
              <p>
                {projectId
                  ? "Se consultó una parte de los clips de este proyecto."
                  : "Se consultó una parte de los proyectos recientes con clips guardados. Elige un proyecto para buscar solo allí."}
              </p>
            )}
            {result.resultLimit && (
              <p>
                {compareYears
                  ? "Se muestran los primeros años encontrados en orden cronológico."
                  : "Añade una pista para acotar los resultados."}
              </p>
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
            const year =
              "documentedYear" in hit ? hit.documentedYear : undefined;
            const marked =
              "documentedYear" in hit && hit.markedWords ? hit : undefined;
            const failedFilm =
              !!marked?.savedFilm &&
              failedFilms.includes(marked.savedFilm.review);
            const source = `${hit.photo ? "Foto" : "Clip"} ${hit.clipNumber}`;
            const cue =
              hit.outFrame === undefined ? "" : ` · ${cueTime(hit.inFrame)}`;
            const action =
              !hit.reviewAudio && hit.hasAudio && hit.outFrame !== undefined
                ? "Escuchar en Clips"
                : "Abrir en Clips";
            return (
              <li
                key={`${hit.projectId}:${hit.clipNumber}:${hit.inFrame}:${hit.outFrame}`}
              >
                <div>
                  <strong>
                    {year && `${year} · `}
                    {projectLabel}
                  </strong>
                  <p>
                    {source}
                    {cue}
                    {marked && ` – ${cueTime(marked.outFrame)}`}
                  </p>
                  <p>
                    {hit.reasons.map((reason) => reasons[reason]).join(" · ")}
                  </p>
                  {marked && <p>«{marked.markedWords}»</p>}
                  {"documentedYear" in hit && hit.unverifiedSource && (
                    <p>Esta copia no conserva la verificación del original.</p>
                  )}
                  {hit.reviewAudio && (
                    <small>
                      Audio reservado o delicado. Tú decides si reproducirlo en
                      Clips.
                    </small>
                  )}
                </div>
                <div className="actions">
                  {(marked || result.matches.length > 1) &&
                    !hit.reviewAudio && (
                      <button
                        type="button"
                        aria-expanded={preview === hit}
                        disabled={
                          "documentedYear" in hit && hit.unverifiedSource
                        }
                        onClick={() => {
                          onListen();
                          setFilm(undefined);
                          setPreview(hit);
                        }}
                      >
                        {marked
                          ? "Escuchar el original"
                          : year
                            ? `Escuchar ${year}`
                            : hit.hasAudio
                              ? "Escuchar aquí"
                              : "Ver aquí"}
                      </button>
                    )}
                  {marked?.savedFilm && (
                    <button
                      type="button"
                      aria-expanded={film === hit}
                      disabled={failedFilm}
                      onClick={() => {
                        onListen();
                        setPreview(undefined);
                        setFilm(marked);
                      }}
                    >
                      Ver en la película
                    </button>
                  )}
                  {!("documentedYear" in hit) && (
                    <button
                      type="button"
                      aria-label={`${action}: ${projectLabel}, ${source}${cue}`}
                      onClick={() => openMatch(hit)}
                    >
                      <Play aria-hidden /> {action}
                    </button>
                  )}
                </div>
                {failedFilm && (
                  <p role="status">
                    No se pudo abrir esta película. Puedes escuchar el original.
                  </p>
                )}
                {active && film === hit && marked?.savedFilm && (
                  <section
                    className="memoryPreview"
                    aria-label="Frase en la película"
                  >
                    <strong>
                      {projectLabel} · {cueTime(marked.savedFilm.frame)}
                    </strong>
                    <MarkedFilmPlayer
                      hit={marked}
                      edition={marked.savedFilm}
                      onChecked={(available) => {
                        if (!available) return unavailable();
                        setFailedFilms((failed) => [
                          ...failed,
                          marked.savedFilm!.review,
                        ]);
                        setFilm(undefined);
                      }}
                    />
                    <button type="button" onClick={() => setFilm(undefined)}>
                      Cerrar película
                    </button>
                  </section>
                )}
                {active && preview === hit && (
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
                      onUnavailable={year ? unavailable : undefined}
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
      {input?.compareYears && result && result.matches.length > 1 && (
        <TwoRecordings
          input={input}
          result={result}
          active={active && !preview}
          onReview={() => {
            onListen();
            setPreview(undefined);
          }}
          onUnavailable={unavailable}
        />
      )}
    </div>
  );
}

function MarkedFilmPlayer({
  hit,
  edition,
  onChecked,
}: {
  hit: YearPhraseMatch;
  edition: NonNullable<YearPhraseMatch["savedFilm"]>;
  onChecked: (sourceAvailable: boolean) => void;
}) {
  const [failed, setFailed] = useState(false);
  const checked = useEffectEvent(onChecked);
  useEffect(() => {
    if (!failed || !hit.yearReview) return;
    const controller = new AbortController();
    void checkMarkedSource({
      data: {
        projectId: hit.projectId,
        clipNumber: hit.clipNumber,
        review: hit.yearReview,
      },
      signal: controller.signal,
    })
      .catch(() => false)
      .then((available) => {
        if (!controller.signal.aborted) checked(available);
      });
    return () => controller.abort();
  }, [failed, hit]);
  if (failed) return <p role="status">Comprobando el original…</p>;
  return (
    <video
      controls
      controlsList="nodownload noremoteplayback"
      disableRemotePlayback
      disablePictureInPicture
      playsInline
      preload="auto"
      aria-label="Película en la frase marcada"
      src={`/api/media/${hit.projectId}/${edition.movieId}?markedFilm=${edition.review}&source=${hit.clipNumber}`}
      ref={pauseOnDetach}
      onLoadedMetadata={(e) => {
        e.currentTarget.currentTime = edition.frame / 30;
      }}
      onError={() => setFailed(true)}
    />
  );
}

function InlinePreview({
  project,
  hit,
  homeVoice,
  onUnavailable,
}: {
  project?: Project;
  hit: MemoryCue | YearPhraseMatch;
  homeVoice?: string;
  onUnavailable?: () => void;
}) {
  const clipId =
    "documentedYear" in hit
      ? project?.catalog?.clips[hit.clipNumber - 1]?.clipId
      : hit.clipId;
  const clip = clipId && clipForCue(project, { ...hit, clipId });
  if (!clip || ("documentedYear" in hit && !hit.yearReview))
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
      homeVoice={homeVoice}
      yearReview={"documentedYear" in hit ? hit.yearReview : undefined}
      onUnavailable={onUnavailable}
      excerptOnly
    />
  );
}
function VoiceSuggestion({ projects, active, onListen }: ListenProps) {
  const [open, setOpen] = useState(false);
  const settings = useRef<HTMLButtonElement>(null);
  const prompt = useRef<HTMLElement>(null);
  const requested = useRef<{ token: string; opener: Element | null } | null>(
    null,
  );
  const navigate = useNavigate();
  const [heard, setHeard] = useState<string>();
  const audibleFrom = useRef<number | undefined>(undefined);
  function restartListeningClock() {
    audibleFrom.current = undefined;
  }
  const choices = useMemo(
    () => projectChoices(projects).filter((c) => canSuggestVoice(c.project)),
    [projects],
  );
  const query = useQuery({
    queryKey: ["unheard", projects.map((p) => [p.id, p.updated])],
    gcTime: 0,
    retry: false,
    networkMode: "always",
    queryFn: ({ signal }) => voiceIdea({ signal }),
    refetchInterval: (q) => (q.state.data?.suggestion ? 15000 : false),
  });
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState<string>();
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController>(null);
  const data = query.isError ? undefined : query.data;
  const selected = choices.find(
    ({ project: p }) =>
      p.id === data?.project && p.edl?.catalogHash === data.catalog,
  );
  const hit = data?.suggestion;
  const current =
    selected &&
    hit &&
    selected.project.output?.id === hit.movieId &&
    selected.project.revision === hit.revision
      ? hit
      : null;
  const token = current?.playback;
  const visible = active && !!token && playing === token;
  useEffect(() => {
    if (busy || !requested.current) return;
    const { token: next, opener } = requested.current;
    requested.current = null;
    if (
      next === token &&
      (document.activeElement === document.body ||
        document.activeElement === opener)
    )
      prompt.current?.focus();
  }, [busy, token]);
  useVoiceChanges(() => {
    setPlaying(undefined);
    void query.refetch({ cancelRefetch: !request.current });
  });
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!active || playing !== token) setPlaying(undefined);
  }, [active, token, playing]);
  function listen() {
    if (!token) return;
    setError("");
    onListen();
    setPlaying(visible ? undefined : token);
  }
  async function act(change: Parameters<typeof changeVoiceIdea>[0]["data"]) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const opener = document.activeElement;
    setPlaying(undefined);
    setError("");
    setBusy(true);
    try {
      const saved = await changeVoiceIdea({
        data: change,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!saved) {
        setError("La sugerencia cambió. Revisa la selección actual.");
        await query.refetch();
      } else if ("missingEdit" in saved) {
        setError(
          "Falta la edición verificada. Recupera una copia completa del proyecto o elige otra película.",
        );
      } else {
        if (change.kind === "dismiss") {
          setOpen(true);
          if (
            document.activeElement === document.body ||
            document.activeElement === opener
          )
            settings.current?.focus({ preventScroll: true });
        }
        if (
          (change.kind === "another" || change.kind === "restore") &&
          saved.suggestion
        )
          requested.current = { token: saved.suggestion.playback, opener };
        announceVoiceChange();
        await query.refetch();
      }
    } catch {
      if (!controller.signal.aborted)
        setError(
          "No se pudo actualizar la sugerencia local. Inténtalo de nuevo.",
        );
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  if (!choices.length && !data?.project && !query.isError) return null;
  return (
    <section
      className="memoryFinder voiceSettings"
      aria-label="Voces de mis películas"
    >
      <button
        type="button"
        ref={settings}
        aria-expanded={open}
        aria-controls="voice-idea-settings"
        className="memoryFinderToggle"
        onClick={() => setOpen(!open)}
      >
        <AudioLines aria-hidden />
        Voces fuera del montaje
        <ChevronDown aria-hidden className="memoryFinderChevron" />
      </button>
      {current && selected && data && (
        <section
          aria-label="Una voz fuera del montaje"
          className="voiceIdea memoryFinderBody"
        >
          <strong tabIndex={-1} ref={prompt}>
            ¿Reconoces este momento?
          </strong>
          <p>
            {selected.label} · Clip {current.clipNumber}
          </p>
          <p>
            En {cueTime(current.at)} se detectó una posible voz que quedó fuera
            de la película. Puede ser sonido ambiente.
          </p>
          {visible && (
            <div
              className="memoryPreview"
              onPlayingCapture={restartListeningClock}
              onSeekingCapture={restartListeningClock}
              onVolumeChangeCapture={restartListeningClock}
              onTimeUpdateCapture={(event) => {
                const media = event.target;
                if (
                  heard === current.playback ||
                  !(media instanceof HTMLVideoElement)
                )
                  return;
                if (
                  media.paused ||
                  media.seeking ||
                  media.muted ||
                  media.volume <= 0 ||
                  document.hidden
                )
                  return restartListeningClock();
                const at = media.currentTime;
                if (
                  audibleFrom.current === undefined ||
                  at < audibleFrom.current
                )
                  audibleFrom.current = at;
                if (at - audibleFrom.current >= 0.15)
                  setHeard(current.playback);
              }}
            >
              <InlinePreview
                project={selected.project}
                hit={current}
                homeVoice={current.playback}
              />
            </div>
          )}
          <div className="actions">
            <button type="button" disabled={busy} onClick={listen}>
              {!visible && <Play aria-hidden />}
              {visible ? "Cerrar fragmento" : "Escuchar el fragmento"}
            </button>
            {visible && heard === token && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPlaying(undefined);
                  sendVoiceReply(current.projectId, current.playback);
                  void navigate({
                    to: "/projects/$projectId/director",
                    params: { projectId: current.projectId },
                  }).catch(() => {
                    takeVoiceReply(current.projectId);
                    setError(
                      "No se pudo abrir Montaje. Vuelve a escuchar el fragmento.",
                    );
                  });
                }}
              >
                Probar en Montaje
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void act({
                  kind: "dismiss",
                  version: data.version,
                  key: current.key,
                })
              }
            >
              Descartar esta sugerencia
            </button>
          </div>
        </section>
      )}
      {error && (
        <p role="alert" className="memoryFinderBody">
          {error}
        </p>
      )}
      <div id="voice-idea-settings" hidden={!open}>
        {open && query.isError && (
          <div className="memoryFinderBody">
            <p role="alert">No se pudo comprobar la preferencia de voz.</p>
            <button onClick={() => void query.refetch()}>
              Volver a comprobar
            </button>
          </div>
        )}
        {open && data && (
          <div className="memoryFinderBody voiceChoice">
            <label className="memoryFinderScope">
              Película para buscar voces
              <select
                disabled={busy}
                value={
                  selected?.project.id ?? (data.project ? "unavailable" : "")
                }
                onChange={(e) => {
                  const p = choices.find(
                    (c) => c.project.id === e.currentTarget.value,
                  )?.project;
                  void act({
                    kind: "choose",
                    version: data.version,
                    album: p
                      ? {
                          projectId: p.id,
                          catalog: p.edl!.catalogHash,
                          movieId: p.output!.id,
                        }
                      : null,
                  });
                }}
              >
                <option value="">Desactivado</option>
                {data.project && !selected && (
                  <option disabled value="unavailable">
                    Proyecto sin edición disponible
                  </option>
                )}
                {choices.map(({ project, label }) => (
                  <option value={project.id} key={project.id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Elige una película terminada para ver en Inicio un fragmento que
              quedó fuera. Tú decides cuándo escuchar. Si cambias de película o
              desactivas esta opción, se olvidarán los descartes.
            </p>
            {data.paused && selected ? (
              <>
                <p role="status">
                  {!data.hidden
                    ? data.another
                      ? "Ya no se puede recuperar ese fragmento. Puedes buscar otro sin reproducirlo."
                      : "Ya no se puede recuperar ese fragmento. Para borrar los descartes, elige Desactivado."
                    : data.another
                      ? "Ocultamos este fragmento. Puedes recuperar la última sugerencia o buscar otra sin reproducirla."
                      : "Por ahora no hay otro fragmento disponible. Puedes recuperar la última sugerencia."}
                </p>
                <div className="actions">
                  {data.another && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void act({
                          kind: "another",
                          version: data.version,
                          key: data.another!,
                        })
                      }
                    >
                      Buscar otro fragmento
                    </button>
                  )}
                  {data.hidden && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void act({
                          kind: "restore",
                          version: data.version,
                          key: data.hidden!,
                        })
                      }
                    >
                      Recuperar sugerencia
                    </button>
                  )}
                </div>
              </>
            ) : (
              data.project &&
              !current && (
                <p role="status">Por ahora no hay otro fragmento disponible.</p>
              )
            )}
          </div>
        )}
      </div>
    </section>
  );
}
