import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Bookmark, Download, Play } from "lucide-react";
import type {
  ChapterProposal,
  ChapterWorkspace,
} from "./server/functions/chapters.server";
import {
  currentChapterFilm,
  sameChapterFilm,
  type ChapterFilm,
  type DecideChapter,
  type ReturnedChapter,
} from "./chapters";
import { ReturnedChapterPicker, takeReturnedChapter } from "./returned-chapter";
import type { Project } from "./schemas/commands";
import {
  openChapters,
  prepareChapter,
  reviewChapter,
} from "./server/functions/chapters";
import { ViewingCopyPanel } from "./story-viewing";
import { CopyApprovedStory } from "./portable";
import { useNotebookChanges } from "./notebook-notifications";
import { useProjectUpdates } from "./use-project-updates";
import "./story-chapters.css";

type Story = ChapterWorkspace["story"];
type Entry = Story["chapters"][number];
type Props = { projectId: string; title: string; projects: readonly Project[] };

export function StoryChapters(props: Props) {
  const [open, show] = useState(false);
  const [incoming, setIncoming] = useState<ReturnedChapter>();
  const project = props.projects.find((p) => p.id === props.projectId);
  const source = project?.familyLocal && currentChapterFilm(project);
  const container = useRef<HTMLElement>(null);
  useEffect(() => {
    const choice = takeReturnedChapter(props.projectId);
    if (choice) setIncoming(choice);
    if (choice || location.hash === "#historia-aprobada") {
      show(true);
      container.current?.scrollIntoView({ block: "start" });
    }
  }, [props.projectId]);
  return (
    <section
      className="chapters"
      ref={container}
      id="historia-aprobada"
      aria-label="Capítulos de la historia"
    >
      <div className="row chapterHeading">
        <div>
          <h2>Una historia en capítulos</h2>
          <p>
            Continúa esta película con otra que hayas exportado. Cada capítulo
            conserva la versión que elijas.
          </p>
        </div>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            if (open) setIncoming(undefined);
            show(!open);
          }}
        >
          <Bookmark aria-hidden="true" />
          {open ? "Cerrar capítulos" : "Abrir capítulos"}
        </button>
      </div>
      {source && !incoming && (
        <ReturnedChapterPicker
          key={source.revision + source.movieId + source.sha256}
          source={source}
        />
      )}
      {open && (
        <ChapterWorkspacePanel
          {...props}
          incoming={incoming}
          clearIncoming={() => setIncoming(undefined)}
        />
      )}
    </section>
  );
}

function ChapterWorkspacePanel({
  projectId,
  title,
  projects,
  incoming,
  clearIncoming,
}: Props & {
  incoming?: ReturnedChapter;
  clearIncoming: () => void;
}) {
  // Studio already refreshes its library as renders finish. An export can
  // change bytes without a revision bump or reuse an MP4 in a new revision.
  const publications = projects.map((p) => [
    p.id,
    p.output?.revision,
    p.output?.id,
    p.output?.receipt?.final.sha256,
    !!currentChapterFilm(p),
  ]);
  const query = useQuery({
    queryKey: ["chapter-workspace", projectId, publications],
    // Preserve the reviewed player's position and unfinished form fields
    // until the refreshed inventory arrives. Actions wait for that response.
    placeholderData: keepPreviousData,
    queryFn: () => openChapters({ data: projectId }),
    gcTime: 0,
    retry: false,
    refetchInterval: (q) =>
      q.state.data?.ok && q.state.data.value.notebook === "active"
        ? 5000
        : false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const workspace = query.data?.ok ? query.data.value : null;
  useNotebookChanges(() => query.refetch(), !!workspace?.notebook);
  const [note, notify] = useState<ReactNode>("");
  const [opened, expand] = useState(
    () =>
      typeof window !== "undefined" &&
      window.location.hash === "#historia-aprobada",
  );
  const save = useMutation({
    retry: false,
    mutationFn: (request: ChapterProposal | DecideChapter) =>
      "decision" in request
        ? reviewChapter({ data: request })
        : prepareChapter({ data: request }),
    onMutate() {
      notify("");
    },
    async onSuccess(reply, request) {
      if (!reply.ok) return;
      if ("decision" in request) {
        const approved = request.decision === "approve";
        // A replay of the old approval must not open next to the proposal
        // during a slow inventory read. Wait for the committed story.
        const refreshed = await query.refetch();
        if (refreshed.isError || !refreshed.data?.ok) return;
        expand(approved);
        const expired =
          !approved &&
          workspace?.notebook === "expired" &&
          workspace.story.proposal;
        notify(
          expired ? (
            <>
              Vista previa caducada descartada.{" "}
              <a href={`/projects/${expired.next.projectId}/catalog#recuerdos`}>
                Volver al cuaderno de fotos
              </a>
            </>
          ) : approved ? (
            "Capítulo aprobado."
          ) : (
            "Propuesta descartada."
          ),
        );
      } else {
        expand(false);
        clearIncoming();
        await query.refetch();
      }
    },
  });
  const busy = query.isFetching || save.isPending;
  const error =
    query.isError || save.isError
      ? "No se pudo confirmar el estado de la historia. Vuelve a cargar los capítulos antes de continuar."
      : query.data && !query.data.ok
        ? query.data.error
        : save.data && !save.data.ok
          ? save.data.error
          : null;
  const story = workspace?.story;
  const stale =
    incoming &&
    workspace &&
    (workspace.story.projectId !== incoming.destination.projectId ||
      workspace.story.version !== incoming.destination.version ||
      !!workspace.story.proposal ||
      (incoming.destination.opening &&
        !workspace.opening.some(
          (f) => f.current && sameChapterFilm(incoming.destination.opening, f),
        )) ||
      !workspace.available
        .find((p) => p.projectId === incoming.source.projectId)
        ?.choices.some((f) => sameChapterFilm(incoming.source, f)));
  const staleNotice = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (stale) staleNotice.current?.focus();
  }, [stale]);
  const draft = story?.proposal;
  // The hash target first mounts with a loading indicator. Wait for the
  // approved entry to exist before positioning a newly restored story.
  const landing = useRef(opened);
  const approvedTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const title = approvedTitle.current;
    if (!landing.current || !title || !opened) return;
    landing.current = false;
    title.focus({ preventScroll: true });
    title.scrollIntoView({ block: "start" });
  }, [opened, story?.chapters.length]);
  const review = (decision: DecideChapter["decision"]) => {
    if (draft && story)
      save.mutate({
        decision,
        proposalId: draft.id,
        expectedVersion: story.version,
        projectId,
      });
  };
  // Avoid two local soundtracks competing when playback moves from the
  // project to a chapter (or back). Other parts of Studio keep their players.
  useEffect(() => {
    const silence = (event: Event) => {
      const playing = event.target;
      if (!(playing instanceof HTMLVideoElement)) return;
      for (const v of document.querySelectorAll<HTMLVideoElement>(
        ".chapters video,.summary video",
      ))
        if (v !== playing && !v.paused) v.pause();
    };
    document.addEventListener("play", silence, true);
    return () => document.removeEventListener("play", silence, true);
  }, []);
  return (
    <div className="chapterBody">
      {note && <p role="status">{note}</p>}
      {error && (
        <div className="actions">
          <p role="alert">{error}</p>
          <button
            disabled={busy}
            onClick={() => {
              save.reset();
              notify("");
              void query.refetch();
            }}
          >
            Volver a cargar capítulos
          </button>
        </div>
      )}
      {query.isPending && <p role="status">Cargando capítulos…</p>}
      {save.isPending && <p role="status">Comprobando las películas…</p>}
      {stale && incoming && (
        <div className="chapterHelp">
          <p role="alert" ref={staleNotice} tabIndex={-1}>
            La historia o la exportación cambió. Vuelve al aporte y elige la
            historia de nuevo.
          </p>
          <a href={`/projects/${incoming.source.projectId}/preview`}>
            Volver a la película del aporte
          </a>
          <button onClick={clearIncoming}>
            Ver los capítulos de esta historia
          </button>
        </div>
      )}
      {workspace && story && !stale && (
        <>
          {draft && (
            <div className="chapterReview" key={draft.id}>
              <ReviewHeading />
              {workspace.notebook === "expired" ||
              (workspace.notebook && query.isError) ? (
                <p role="alert">
                  Cambiaron las notas o los permisos de los cuadernos. Descarta
                  esta propuesta y vuelve a revisar las fotos.
                </p>
              ) : (
                <>
                  <p>
                    Escucha la continuación junto a las películas anteriores.
                    Solo tú puedes verla aquí. Aprobarla fija estas versiones y
                    sus créditos en la historia.
                  </p>
                  <ChapterPlayer
                    projectId={projectId}
                    proposalId={draft.id}
                    entries={[
                      ...story.chapters,
                      ...(draft.first ? [draft.first] : []),
                      draft.next,
                    ]}
                  />
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => review("approve")}
                  >
                    Aprobar capítulo
                  </button>
                </>
              )}
              <div className="actions">
                <button disabled={busy} onClick={() => review("dismiss")}>
                  Descartar propuesta
                </button>
              </div>
            </div>
          )}
          {story.chapters.length > 0 && (
            <div className="chapterApproved">
              <div className="row chapterHeading">
                <div>
                  <h3 tabIndex={-1} ref={approvedTitle}>
                    Historia aprobada
                  </h3>
                  <p>{story.chapters.length} capítulos</p>
                </div>
                <button aria-expanded={opened} onClick={() => expand(!opened)}>
                  {opened ? "Ocultar reproductor" : "Ver historia aprobada"}
                </button>
              </div>
              {opened && (
                <ApprovedVersions
                  key={"play-" + story.chapters.length}
                  story={story}
                />
              )}
              <CopyApprovedStory
                key={"backup-" + story.version}
                projectId={projectId}
                version={story.version}
                count={story.chapters.length}
              />
            </div>
          )}
          {!draft &&
            (workspace.available.length ? (
              <ChapterForm
                key={story.version}
                workspace={workspace}
                incoming={incoming}
                projects={projects}
                title={title}
                disabled={busy}
                submit={(proposal) => save.mutate(proposal)}
                refresh={() => void query.refetch()}
              />
            ) : (
              <div className="chapterHelp">
                <p>
                  {workspace.opening.length
                    ? "Exporta otra película en un proyecto distinto para añadirla como capítulo."
                    : "Exporta una película en este proyecto para añadir capítulos."}
                </p>
                <a href="/">Mis proyectos</a>
                <button disabled={busy} onClick={() => void query.refetch()}>
                  Actualizar películas
                </button>
              </div>
            ))}
        </>
      )}
    </div>
  );
}

function ReviewHeading() {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <h3 ref={ref} tabIndex={-1}>
      Vista previa del capítulo
    </h3>
  );
}

function ChapterForm({
  workspace,
  incoming,
  projects,
  title,
  disabled,
  submit,
  refresh,
}: {
  workspace: ChapterWorkspace;
  incoming?: ReturnedChapter;
  projects: readonly Project[];
  title: string;
  disabled: boolean;
  submit: (v: ChapterProposal) => void;
  refresh: () => void;
}) {
  const { story, opening, available } = workspace;
  // Exporting an unchanged edit can reuse a movie from a different revision.
  const keyOf = (film: ChapterFilm) => film.revision + "-" + film.movieId;
  const initial =
    opening.find((film) => film.current) ??
    (opening.length === 1 ? opening[0] : undefined);
  const [pickedOpening, setOpening] = useState(
    incoming?.destination.opening && keyOf(incoming.destination.opening),
  );
  const first =
    pickedOpening === undefined
      ? initial
      : opening.find((x) => keyOf(x) === pickedOpening);
  const openingKey = first ? keyOf(first) : "";
  const fresh = story.chapters.length === 0;
  const [next, change] = useState(incoming?.source.projectId ?? "");
  // The opening may be idle while this continuation publishes in another tab.
  useProjectUpdates(projects.find((project) => project.id === next));
  const [pickedEdition, choose] = useState(incoming && keyOf(incoming.source));
  const item = available.find((x) => x.projectId === next);
  const sole = item?.choices.length === 1 ? item.choices[0] : undefined;
  const selected =
    pickedEdition === undefined
      ? sole
      : item?.choices.find((f) => keyOf(f) === pickedEdition);
  const landing = useRef(!!incoming);
  const formHeading = useRef<HTMLLegendElement>(null);
  useEffect(() => {
    if (!landing.current || !formHeading.current) return;
    landing.current = false;
    formHeading.current.focus({ preventScroll: true });
    formHeading.current.scrollIntoView({ block: "center" });
  }, []);
  const [error, say] = useState("");
  const read = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const field = (k: string) => String(data.get(k) ?? "").trim();
    const edited = (k: string) => ({
      title: field(k),
      ...(field(k + "-credit") ? { credit: field(k + "-credit") } : {}),
    });
    if (
      (fresh && (!first || !field("start"))) ||
      !item ||
      !selected ||
      !field("next")
    ) {
      say("Elige las exportaciones y completa los títulos de los capítulos.");
      return;
    }
    say("");
    submit({
      projectId: story.projectId,
      expectedVersion: story.version,
      ...(fresh && first
        ? {
            first: {
              projectId: story.projectId,
              revision: first.revision,
              movieId: first.movieId,
              expectedSha256: first.sha256,
              ...edited("start"),
            },
          }
        : {}),
      next: {
        projectId: item.projectId,
        revision: selected.revision,
        movieId: selected.movieId,
        expectedSha256: selected.sha256,
        ...edited("next"),
      },
    });
  };
  return (
    <form className="chapterForm" onSubmit={read}>
      {fresh && (
        <fieldset disabled={disabled}>
          <legend>Película de apertura</legend>
          <label>
            Exportación de apertura
            <select
              name="first"
              value={openingKey}
              onChange={(e) => setOpening(e.target.value)}
              required
            >
              {!first && <option value="">Elige una exportación</option>}
              {opening.map((x) => (
                <option key={keyOf(x)} value={keyOf(x)}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Título de apertura
            <input
              name="start"
              defaultValue={title.slice(0, 120)}
              maxLength={120}
              required
            />
          </label>
          <label>
            Atribución (opcional)
            <input name="start-credit" maxLength={120} />
          </label>
        </fieldset>
      )}
      <fieldset disabled={disabled}>
        <legend ref={formHeading} tabIndex={-1}>
          Nuevo capítulo
        </legend>
        <label>
          Película de otro proyecto
          <select
            value={item ? next : ""}
            required
            onChange={(e) => {
              change(e.target.value);
              choose(undefined);
            }}
          >
            <option value="">Elige una película</option>
            {available.map((x, i) => (
              <option key={x.projectId} value={x.projectId}>
                {x.name}
                {available.some((y) => y !== x && y.name === x.name)
                  ? " · Proyecto " + (i + 1)
                  : ""}
              </option>
            ))}
          </select>
        </label>
        {item && (
          <label>
            Exportación del capítulo
            <select
              value={selected ? keyOf(selected) : ""}
              required
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Elige una exportación</option>
              {item.choices.map((film) => (
                <option key={keyOf(film)} value={keyOf(film)}>
                  {film.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Título del capítulo
          <input
            key={next}
            name="next"
            defaultValue={item?.name.slice(0, 120) ?? ""}
            maxLength={120}
            required
          />
        </label>
        <label>
          Atribución (opcional)
          <input
            key={next}
            name="next-credit"
            maxLength={120}
            aria-describedby={
              incoming?.source.projectId === next
                ? "chapter-return-credit"
                : undefined
            }
          />
        </label>
        {incoming?.source.projectId === next && (
          <small id="chapter-return-credit">
            El crédito de la ficha queda en tu cuaderno. El nombre que escribas
            aquí aparecerá en las copias de la historia.
          </small>
        )}
      </fieldset>
      <div className="chapterSubmit">
        <small>
          La historia es privada. Tendrás que aprobar cada capítulo. Añadirlo no
          da acceso a otras pantallas.
        </small>
        {error && <p role="alert">{error}</p>}
        <button type="button" disabled={disabled} onClick={refresh}>
          Actualizar películas
        </button>
        <button className="primary" type="submit" disabled={disabled}>
          Preparar vista previa
        </button>
      </div>
    </form>
  );
}

function ApprovedVersions({ story }: { story: Story }) {
  const [count, prefix] = useState(story.chapters.length);
  return (
    <>
      <label>
        Versión de la historia
        <select value={count} onChange={(e) => prefix(Number(e.target.value))}>
          {story.chapters.map((_, i) => (
            <option value={i + 1} key={i}>
              {i === 0
                ? "Película de apertura"
                : "Historia con " + (i + 1) + " capítulos"}
            </option>
          ))}
        </select>
      </label>
      <ChapterPlayer
        key={count}
        projectId={story.projectId}
        entries={story.chapters.slice(0, count)}
      />
      <ViewingCopyPanel
        key={story.version + "-" + count}
        story={story}
        count={count}
      />
    </>
  );
}

function ChapterPlayer({
  entries,
  projectId,
  proposalId,
}: {
  entries: Entry[];
  projectId: string;
  proposalId?: string;
}) {
  const [at, position] = useState(proposalId ? entries.length - 1 : 0);
  const [message, say] = useState("");
  const player = useRef<HTMLVideoElement>(null);
  const sequence = useRef(0);
  const path = (i: number) =>
    "/api/chapters/" +
    projectId +
    "/" +
    i +
    (proposalId ? "?propuesta=" + proposalId : "");
  const play = (index: number) => {
    const v = player.current;
    if (!v) return;
    say("");
    const turn = ++sequence.current;
    // Commit the source once, before play(). Writing src again on React's
    // next render would abort the next chapter at time zero.
    if (index !== at) flushSync(() => position(index));
    else if (v.error) v.load();
    else v.currentTime = 0;
    void v.play().catch(() => {
      if (
        sequence.current === turn &&
        player.current === v &&
        !v.error &&
        v.paused
      )
        say("Pulsa reproducir en el vídeo para continuar.");
    });
  };
  const current = entries[at];
  return (
    <div className="chapterPlayer">
      <div>
        <video
          ref={player}
          aria-label={"Capítulo " + (at + 1) + " · " + current.title}
          src={path(at)}
          controls
          playsInline
          disableRemotePlayback
          preload="metadata"
          controlsList={
            proposalId ? "nodownload noremoteplayback" : "noremoteplayback"
          }
          onPlaying={() => say("")}
          onError={() =>
            say(
              "No se puede abrir este capítulo. Comprueba la película y vuelve a seleccionarla.",
            )
          }
          onEnded={() => {
            if (at + 1 < entries.length) play(at + 1);
          }}
        />
        {message && <p role="status">{message}</p>}
        <button type="button" onClick={() => play(0)}>
          <Play aria-hidden="true" />
          Reproducir desde el inicio
        </button>
      </div>
      <ol
        aria-label={
          proposalId ? "Orden de la propuesta" : "Orden de reproducción"
        }
      >
        {entries.map((entry, i) => (
          <li key={entry.projectId}>
            <button
              type="button"
              aria-current={i === at ? "true" : undefined}
              onClick={() => play(i)}
            >
              <span>{i + 1}</span>
              <span>
                {entry.title}
                <small>
                  {entry.edition}
                  {entry.credit && " · Aporte de " + entry.credit}
                </small>
              </span>
            </button>
            {!proposalId && (
              <a
                download={
                  String(i + 1).padStart(2, "0") +
                  " - " +
                  entry.title.replace(/[\\/:*?"<>|]/g, "-") +
                  " - v" +
                  entry.revision +
                  ".mp4"
                }
                aria-label={
                  "Descargar capítulo " +
                  (i + 1) +
                  " · MP4 · " +
                  entry.title +
                  " · Versión " +
                  entry.revision
                }
                href={path(i)}
              >
                <Download aria-hidden="true" />
                Descargar capítulo {i + 1} · MP4
              </a>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
