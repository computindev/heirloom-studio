import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Project } from "./schemas/commands";
import type { FollowupKey } from "./server/editorial/years";
import type { reviewFollowup } from "./server/functions/notebook-followup.server";
import {
  hideFollowup,
  homeFollowup,
  notebookFollowup,
  prepareFollowup,
} from "./server/functions/years";
import { editionLabel } from "./export-state";
import { noteDateLabel } from "./year-date";
import { announceNotebookChange, FilmProposal, privateQuery } from "./years";

const queryRoot = ["notebookFollowup"] as const;
const bookmark = "#continuacion-";
type Evidence = NonNullable<ReturnType<typeof reviewFollowup>>;

function useFreshNotebook() {
  const client = useQueryClient();
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("heirloom-year-notes");
    channel.onmessage = () => {
      void client.resetQueries({ queryKey: queryRoot });
    };
    return () => channel.close();
  }, [client]);
}

export function FollowupCard({ projects }: { projects: readonly Project[] }) {
  useFreshNotebook();
  const query = useQuery({
    ...privateQuery,
    queryKey: [...queryRoot, "home", projects.map((p) => [p.id, p.updated])],
    queryFn: ({ signal }) => homeFollowup({ signal }),
    refetchInterval: (q) =>
      q.state.data?.ok && q.state.data.value ? 10000 : false,
  });
  const idea = query.data?.ok && query.data.value;
  const [notice, report] = useState("");
  const hide = useMutation({
    mutationFn: hideFollowup,
    onSuccess: async (reply) => {
      report(
        reply.ok
          ? "Idea descartada. Puedes restaurarla en el cuaderno del álbum de fotos."
          : reply.error,
      );
      if (reply.ok) announceNotebookChange();
      await query.refetch();
    },
    onError: () => report("No se pudo descartar la idea. Vuelve a intentarlo."),
  });
  if (!idea || query.isError)
    return notice ? <p role="status">{notice}</p> : null;
  return (
    <aside className="yearReturn" aria-label="Posible continuación">
      <div className="yearPair">
        {[
          [idea.openingId, idea.olderThumbnail, idea.olderYear],
          [idea.projectId, idea.newerThumbnail, idea.newerYear],
        ].map(([album, thumb, year]) => (
          <figure key={album}>
            <img src={`/api/media/${album}/${thumb}`} alt="" />
            <figcaption>{year}</figcaption>
          </figure>
        ))}
      </div>
      <div>
        <small>Solo en este estudio</small>
        <h2>¿Otro capítulo de {idea.openingName}?</h2>
        <p>
          Una toma de {idea.olderYear} en la película y {idea.count} fotos de{" "}
          {idea.newerYear} en «{idea.albumName}» comparten un evento en tus
          notas. ¿Cuentan la misma historia?
        </p>
      </div>
      <div className="actions">
        <a
          className="btn"
          href={`/projects/${idea.projectId}/catalog${bookmark}${idea.openingId}.${idea.id}`}
        >
          Revisar las {idea.count} fotos
        </a>
        <button
          disabled={hide.isPending}
          onClick={() =>
            hide.mutate({
              data: {
                openingId: idea.openingId,
                projectId: idea.projectId,
                id: idea.id,
                review: idea.review,
              },
            })
          }
        >
          Descartar idea
        </button>
        {notice && <small role="status">{notice}</small>}
      </div>
    </aside>
  );
}

export function FollowupBookmark({ p }: { p: Project }) {
  const [key, setKey] = useState<FollowupKey>();
  useEffect(() => {
    const follow = () => {
      const match =
        /^#continuacion-([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.([a-f0-9]{64})$/.exec(
          location.hash,
        );
      setKey(
        match
          ? { projectId: p.id, openingId: match[1], id: match[2] }
          : undefined,
      );
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [p.id]);
  return key ? <PhotoReview p={p} lookup={key} /> : null;
}

function Source({ source }: { source: Evidence["older"] }) {
  return (
    <figure>
      <img
        src={`/api/media/${source.projectId}/${source.thumbnail}`}
        alt={`Clip ${source.clipNumber} de ${source.album}`}
      />
      <figcaption>
        <strong>{noteDateLabel(source)}</strong>
        <small>
          {source.album} · Clip {source.clipNumber}
        </small>
        <p>{source.evidence}</p>
        <a
          href={`/projects/${source.projectId}/catalog#nota-${source.sourceHash}`}
          target="_blank"
          rel="noreferrer"
        >
          Revisar nota del clip {source.clipNumber} (otra pestaña)
        </a>
      </figcaption>
    </figure>
  );
}

function PhotoReview({ p, lookup }: { p: Project; lookup: FollowupKey }) {
  useFreshNotebook();
  const query = useQuery({
    ...privateQuery,
    queryKey: [
      ...queryRoot,
      "review",
      lookup,
      p.run.id,
      p.run.status,
      p.output?.id,
    ],
    queryFn: ({ signal }) => notebookFollowup({ data: lookup, signal }),
    refetchInterval: 5000,
  });
  const idea = query.data?.ok && query.data.value;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [lookup]);
  const preparing = useMutation({
    mutationFn: prepareFollowup,
    onSuccess: (reply) => {
      if (reply.ok)
        location.assign(`/projects/${reply.value}/preview#historia-aprobada`);
      else void query.refetch();
    },
  });
  return (
    <section
      className="years yearBook"
      aria-label="Revisión de la continuación"
    >
      <h2 ref={heading} tabIndex={-1}>
        Posible continuación
      </h2>
      {query.isPending ? (
        <p role="status">Consultando los dos cuadernos…</p>
      ) : query.isError || !query.data?.ok ? (
        <p role="alert">
          No se pudo consultar la idea.{" "}
          <button onClick={() => void query.refetch()}>Reintentar</button>
        </p>
      ) : !idea ? (
        <p role="status">
          {p.run.status === "running" || p.run.status === "queued"
            ? "La película se está preparando. Podrás revisar el capítulo cuando termine la exportación."
            : "Esta idea ya no está disponible. Revisa los permisos, las notas y la edición actual en ambos álbumes."}{" "}
          <a href="/">Mis proyectos</a>
        </p>
      ) : (
        <>
          <div>
            <h3>{idea.label}</h3>
            <p>
              Tus cuadernos usan el mismo nombre de evento. Compara las imágenes
              y sus fuentes para decidir si pertenecen a la misma historia.
            </p>
          </div>
          <div>
            <h4>En la película «{idea.older.album}»</h4>
            <small>
              {editionLabel(
                idea.openingFilm.revision,
                idea.openingFilm.movieId,
              )}
            </small>
            <div className="yearAlbumSources">
              <Source source={idea.older} />
            </div>
          </div>
          <div>
            <h4>Las {idea.photos.length} fotos para la continuación</h4>
            <div className="yearAlbumSources">
              {idea.photos.map((source) => (
                <Source key={source.sourceHash} source={source} />
              ))}
            </div>
          </div>
          {idea.proposal ? (
            <div className="yearFilm">
              <strong>
                {p.name} ·{" "}
                {editionLabel(
                  idea.proposal.next.revision,
                  idea.proposal.next.movieId,
                )}
              </strong>
              <p>
                Reproduce las dos películas en orden antes de decidir si
                apruebas este capítulo.
              </p>
              <button
                disabled={preparing.isPending}
                onClick={() =>
                  preparing.mutate({ data: { ...lookup, review: idea.review } })
                }
              >
                {preparing.isPending
                  ? "Comprobando las películas…"
                  : "Preparar vista previa del capítulo"}
              </button>
            </div>
          ) : (
            <FilmProposal
              key={idea.review}
              p={p}
              evidence={{
                followup: {
                  openingId: lookup.openingId,
                  id: lookup.id,
                  review: idea.review,
                },
              }}
              sources={idea.photos.map((s) => s.sourceHash)}
              revision={idea.notesRevision}
              busy={false}
            />
          )}
        </>
      )}
      {preparing.data?.ok === false && (
        <p role="alert">{preparing.data.error}</p>
      )}
      {preparing.isError && (
        <p role="alert">
          No se pudo preparar el capítulo. Comprueba las películas y vuelve a
          intentarlo.
        </p>
      )}
    </section>
  );
}
