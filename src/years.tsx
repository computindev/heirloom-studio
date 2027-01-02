import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useBlocker } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Download,
  LockKeyhole,
  Plus,
  Trash2,
} from "lucide-react";
import type { Project } from "./schemas/commands";
import type { Catalog } from "./schemas/contracts";
import {
  isConfirmedNote,
  noteDateLabel,
  type ConfirmedNote,
} from "./year-date";
import type { YearIdea, YearNote, YearUpdate } from "./server/editorial/years";
import {
  albumAnotherYear,
  albumTradition,
  approveYearFilm,
  changeYears,
  familyProjectNotes,
  homeYears,
  projectYears,
  reviewYearDates,
} from "./server/functions/years";
import type { ReviewSide } from "./comparison";
import { CompareEdits } from "./compare";
import { mixedAlbumLimit } from "./album";
import { recoveryKey } from "./draft";
import { scoreFor } from "./scores";
import { choosingFirstFilm, photoFilm, savedPhotoPreview } from "./year-film";
import { Preview } from "./workbench";
import { PhotoAccountsPanel } from "./photo-accounts-panel";
import {
  announceNotebookChange,
  useNotebookChanges,
} from "./notebook-notifications";
import { PhraseTransfer } from "./phrase-transfer";
import { VoiceMarkEditor } from "./voice-mark-editor";
import type { VoiceMark } from "./server/editorial/years";
import { AlbumFilm } from "./album-film";
import "./years.css";

type Clip = Catalog["clips"][number];
const image = (p: Project, c: Clip) =>
  "/api/media/" + p.id + "/" + c.keyframeIds[1];
export const privateQuery = {
  gcTime: 0,
  retry: false,
  networkMode: "always",
} as const;
const ideaCopy = {
  event: {
    noun: "evento",
    field: "Evento",
    example: "La feria de otoño",
    home: "¿Una tradición que vuelve?",
    heading: "Posible tradición",
    reason: "El evento se repite en tus notas. ¿Podría ser una tradición?",
  },
  subject: {
    noun: "tema",
    field: "Tema",
    example: "La mesa del jardín",
    home: "Un tema a través del tiempo",
    heading: "Tema en común",
    reason:
      "Tus notas comparten un tema. La coincidencia no identifica a nadie ni demuestra parentesco.",
  },
  place: {
    noun: "lugar",
    field: "Lugar confirmado",
    example: "Patio del Olmo",
    home: "Un lugar a través del tiempo",
    heading: "Un lugar entre años",
    reason:
      "Tus notas sitúan estas tomas en el mismo lugar. Compara lo que ves en cada año.",
  },
};
const anchor = "#recuerdos-";

function useNotes(
  projectId: string,
  revision: number,
  refresh: () => Promise<unknown>,
) {
  const [busy, saving] = useState(false);
  const [error, warn] = useState("");
  const [notice, report] = useState("");
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  async function edit(
    action: YearUpdate["action"],
    success = "",
    expectedRevision = revision,
  ) {
    if (busy) return false;
    saving(true);
    warn("");
    report("");
    try {
      const result = await changeYears({
        data: { projectId, expectedRevision, action },
      });
      if (!result.ok) {
        await refresh();
        warn(result.error);
        return false;
      }
      announceNotebookChange();
      await refresh();
      report(success);
      return true;
    } catch {
      warn("Comprueba la conexión con el estudio y vuelve a intentarlo.");
      return false;
    } finally {
      saving(false);
    }
  }
  return {
    edit,
    busy,
    warn,
    status: error ? (
      <p ref={alert} role="alert">
        {error}
      </p>
    ) : notice ? (
      <small role="status">{notice}</small>
    ) : null,
  };
}

export function ReturnIdea({ projects }: { projects: Project[] }) {
  const query = useQuery({
    ...privateQuery,
    queryKey: ["privateIdeas"],
    queryFn: () => homeYears(),
  });
  const idea = query.data?.ok && query.data.value;
  const p = idea && projects.find((project) => project.id === idea.projectId);
  const { edit, busy, status } = useNotes(
    p ? p.id : "",
    idea ? idea.revision : 0,
    query.refetch,
  );
  if (!p || !idea || query.isError || query.isFetching) return null;
  const [first, last] = idea.sources.map((source) =>
    p.catalog?.clips.find((c) => c.sourceHash === source),
  );
  if (!first || !last) return null;
  return (
    <aside className="yearReturn" aria-label="Recuerdo entre años">
      <div className="yearPair">
        {[first, last].map((clip, i) => (
          <figure key={clip.clipId}>
            <img src={image(p, clip)} alt="" />
            <figcaption>
              {i === 0 ? idea.years[0] : idea.years.at(-1)}
            </figcaption>
          </figure>
        ))}
      </div>
      <div>
        <small>{p.name} · Solo en este estudio</small>
        <h2>{ideaCopy[idea.kind].home}</h2>
        <p>
          Tus notas repiten el mismo {ideaCopy[idea.kind].noun} en{" "}
          {idea.years.length} años. Al abrir esta idea, quedará en Clips.
        </p>
      </div>
      <div className="actions">
        <button
          disabled={busy}
          onClick={async () => {
            if (await edit({ kind: "open", id: idea.id }))
              location.assign(
                "/projects/" + p.id + "/catalog" + anchor + idea.id,
              );
          }}
        >
          Ver juntos <ArrowUpRight aria-hidden />
        </button>
        <button
          disabled={busy}
          onClick={() => void edit({ kind: "dismiss", id: idea.id })}
        >
          Descartar
        </button>
        {status}
      </div>
    </aside>
  );
}

type Support = { clip: Clip; note: ConfirmedNote; number: number };

function hasDraft(p: Project) {
  try {
    return sessionStorage.getItem(recoveryKey(p)) !== null;
  } catch {
    // Without access to the tab's checkpoint, don't displace an unseen draft.
    return true;
  }
}

export function FilmProposal({
  p,
  sources,
  evidence,
  revision,
  busy,
  onApproving,
}: {
  p: Project;
  sources: readonly string[];
  onApproving?: (busy: boolean) => void;
  evidence:
    | { ideaId: string }
    | { day: string; positions: number[] }
    | { followup: { openingId: string; id: string; review: string } };
  revision: number;
  busy: boolean;
}) {
  const client = useQueryClient();
  const [slow, setSlow] = useState(false);
  const longVersion = useMemo(() => photoFilm(p, sources, true), [p, sources]);
  const standard = useMemo(() => photoFilm(p, sources), [p, sources]);
  const extended = slow && !!longVersion.acts;
  const identity = [
    revision,
    "ideaId" in evidence
      ? evidence.ideaId
      : "followup" in evidence
        ? evidence.followup.review
        : evidence.day,
    extended,
    p.revision,
    p.run.id,
    p.edl?.catalogHash,
    p.output?.id,
    p.grid?.musicHash,
  ].join("/");
  const first = choosingFirstFilm(p);
  const savedPreview = useMemo(
    () => (p.edl ? savedPhotoPreview(p) : undefined),
    [p],
  );
  const [at, jump] = useState(0);
  const [reviewed, review] = useState<{ id: string; side: ReviewSide }>();
  const reviewing = reviewed?.id === identity && reviewed.side !== "closed";
  const onProposal = reviewing && reviewed.side === "proposal";
  const [saving, save] = useState(false);
  const [error, warn] = useState("");
  const [approved, confirm] = useState<number>();
  const film = extended ? longVersion : standard;
  const preview = "/projects/" + p.id + "/preview";
  const draftWarning =
    "Hay un borrador pendiente o no se pudo comprobar. Revísalo en Montaje antes de crear otra versión.";
  if (approved)
    return (
      <p role="status">
        Versión {approved} aprobada. <a href={preview}>Ver la exportación</a>
      </p>
    );
  if (!film.acts) return <small>{film.error}</small>;
  if (hasDraft(p)) return <small>{draftWarning}</small>;
  const seconds = (f: number) => (f / 30).toFixed(1).replace(".", ",") + " s";
  async function approve() {
    if (saving || busy || !onProposal || !film.acts) return;
    if (hasDraft(p)) return warn(draftWarning);
    save(true);
    onApproving?.(true);
    warn("");
    document.dispatchEvent(new Event("heirloom:pause"));
    try {
      const result = await approveYearFilm({
        data: {
          projectId: p.id,
          revision: p.revision,
          notesRevision: revision,
          ...evidence,
          runId: p.run.id,
          outputId: p.output?.id ?? null,
          catalogHash: (p.edl ?? p.stories![0].edl).catalogHash,
          musicHash: p.grid!.musicHash,
          frames: film.frames,
          slow: extended,
          clips: sources.map(
            (hash) =>
              p.catalog!.clips.find((c) => c.sourceHash === hash)!.clipId,
          ),
        },
      });
      if (!result.ok) return warn(result.error);
      confirm(result.value.revision);
      void client.invalidateQueries({ queryKey: ["library"] });
    } catch {
      warn(
        "No se pudo confirmar la exportación. Recarga el proyecto antes de volver a intentarlo.",
      );
    } finally {
      save(false);
      onApproving?.(false);
    }
  }
  return (
    <section className="yearFilm" aria-label="Propuesta de película">
      <strong>
        {first ? "Tu primera película" : "Crear una versión"} con estas{" "}
        {sources.length} fotos · {seconds(film.frames)}
      </strong>
      <small>
        Solo estas fotos{" "}
        {"followup" in evidence
          ? "en el orden de la lista"
          : "en orden de " + ("day" in evidence ? "hora de cámara" : "fecha")}
        , con la música del proyecto y cortes directos. Sin audio de cámara,
        fechas impresas, títulos ni créditos. Las notas siguen privadas.
      </small>
      {longVersion.acts && (
        <label className="yearPace">
          <input
            type="checkbox"
            checked={extended}
            disabled={busy || saving}
            onChange={(event) => {
              document.dispatchEvent(new Event("heirloom:pause"));
              setSlow(event.currentTarget.checked);
              review(undefined);
              jump(0);
              warn("");
            }}
          />
          Dar más tiempo a cada foto · 6 s
        </label>
      )}
      {scoreFor(p.musicId) && film.frames !== p.musicFrames && (
        <small>
          Walzer adapta la música a esta duración en tu equipo. Puedes oírla
          antes de exportar.
        </small>
      )}
      {film.same ? (
        <small role="status">
          Ya es tu película actual. <a href={preview}>Ver la película</a>
        </small>
      ) : first ? (
        <details
          className="compareEdits"
          key={identity}
          onToggle={(e) => {
            const open = e.currentTarget.open;
            if (open) {
              document.dispatchEvent(new Event("heirloom:pause"));
              jump(0);
            }
            review({ id: identity, side: open ? "proposal" : "closed" });
          }}
        >
          <summary>Probar con música</summary>
          {reviewing && (
            <Preview
              p={p}
              draft={{ acts: film.preview, finish: film.finish }}
              at={at}
              jump={jump}
            />
          )}
        </details>
      ) : (
        <CompareEdits
          key={identity}
          p={p}
          acts={film.preview}
          savedPreview={savedPreview}
          finish={film.finish}
          onReview={(side) => review({ id: identity, side })}
        />
      )}
      {!film.same && reviewing && (
        <>
          {!onProposal && (
            <small role="status">
              Vuelve a Propuesta para aprobar los cambios.
            </small>
          )}
          {first ? (
            <small>
              Al aprobar, estas fotos serán tu primera película. Cierra la
              prueba para volver a las demás historias sin exportar.
            </small>
          ) : (
            <small>
              Al aprobar, se exportará la versión {p.revision + 1} en este
              equipo. Conservas la versión {p.revision} (
              {seconds(p.edl!.durationFrames)}) en el historial. Cierra la
              comparación para salir sin cambios.
            </small>
          )}
          <div className="actions">
            <button
              type="button"
              className="primary"
              disabled={busy || saving || !onProposal}
              onClick={() => void approve()}
            >
              {saving ? "Guardando…" : "Aprobar y exportar"}
            </button>
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function Connection({
  p,
  idea,
  sources,
  revision,
  correct,
  dismiss,
  busy,
}: {
  p: Project;
  idea: YearIdea;
  sources: Support[];
  revision: number;
  correct: (hash: string) => void;
  dismiss: () => void;
  busy: boolean;
}) {
  const [at, jump] = useState(0);
  const support = useRef<HTMLOListElement>(null);
  useEffect(() => {
    // Keep the active source visible without scrolling the page away from the player.
    const list = support.current!;
    const item = list.children[at].getBoundingClientRect();
    const bounds = list.getBoundingClientRect();
    if (item.top < bounds.top || item.bottom > bounds.bottom)
      list.scrollTop += item.top - bounds.top;
  }, [at]);
  const draft = useMemo(
    () => ({
      acts: [
        sources.map(({ clip }) => {
          const length = Math.min(clip.frames, clip.photo ? 108 : 135);
          const center = clip.focusFrame ?? clip.frames / 2;
          const start = clip.photo
            ? 0
            : Math.max(
                0,
                Math.min(clip.frames - length, Math.floor(center - length / 2)),
              );
          return {
            clipId: clip.clipId,
            inFrame: start,
            outFrame: start + length,
            keepOriginalAudio: false,
          };
        }),
      ],
      finish: {
        color: "natural" as const,
        title: "",
        credit: "",
        dissolve: false,
      },
    }),
    [sources],
  );
  const place = idea.kind === "place";
  const uncertainOrder = sources.some(({ note }, i) => {
    const next = sources[i + 1]?.note;
    return (
      note.year === next?.year &&
      (!note.month ||
        !next.month ||
        (note.month === next.month &&
          (!note.day || !next.day || note.day === next.day)))
    );
  });
  return (
    <section className="yearConnection" aria-label="Historia sugerida">
      <div className="yearIntro">
        <small>
          {ideaCopy[idea.kind].heading} · {idea.years.length} años
        </small>
        <h2>{idea.label}</h2>
        <p>{ideaCopy[idea.kind].reason}</p>
        {place && (
          <div
            className="yearPair yearPlacePair"
            aria-label="El lugar en dos años"
            role="group"
          >
            {[sources[0], sources[sources.length - 1]].map(
              ({ clip, note, number }) => (
                <figure key={note.sourceHash}>
                  <img src={image(p, clip)} alt={"Clip " + number} />
                  <figcaption>{noteDateLabel(note)}</figcaption>
                </figure>
              ),
            )}
          </div>
        )}
        {uncertainOrder && (
          <small>
            Las fechas de algunas tomas del mismo año no permiten saber cuál fue
            primero.
          </small>
        )}
      </div>
      <div className="yearWatch">
        <Preview p={p} draft={draft} at={at} jump={jump} />
        <time aria-label="Año de la toma">{sources[at].note.year}</time>
        <small>Prueba sin audio de cámara. Tu montaje no cambia.</small>
      </div>
      <div className="yearEvidence">
        <ol ref={support} aria-label="Fuentes de la idea">
          {sources.map(({ note, clip, number }, index) => (
            <li key={note.sourceHash}>
              <button
                type="button"
                aria-pressed={index === at}
                onClick={() => jump(index)}
              >
                <img src={image(p, clip)} alt="" loading="lazy" />
                <span>
                  {noteDateLabel(note)} · Clip {number}
                  <small>{note.evidence}</small>
                </span>
              </button>
              <button
                type="button"
                aria-label={"Corregir clip " + number}
                disabled={busy}
                onClick={() => correct(note.sourceHash)}
              >
                Corregir
              </button>
            </li>
          ))}
        </ol>
        <button type="button" onClick={dismiss} disabled={busy}>
          Descartar esta idea
        </button>
      </div>
      <FilmProposal
        p={p}
        sources={idea.sources}
        evidence={{ ideaId: idea.id }}
        revision={revision}
        busy={busy}
      />
    </section>
  );
}

function exportNotes(entries: readonly YearNote[]) {
  if (
    !window.confirm(
      "La copia incluye fechas, etiquetas y fuentes privadas sin cifrar. Guárdala en un lugar seguro. ¿Descargar el archivo JSON?",
    )
  )
    return;
  const blob = new Blob([JSON.stringify({ version: 1, entries }, null, 2)], {
    type: "application/json",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "heirloom-notas-privadas.json";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

type Editing = ReturnType<typeof useNotes>;
type DateReview = Awaited<ReturnType<typeof reviewYearDates>>;

function PhotoDates({
  p,
  entries,
  editing,
  addNote,
  placesOnly,
}: {
  p: Project;
  entries: readonly YearNote[];
  editing: Editing;
  addNote: () => void;
  placesOnly: boolean;
}) {
  const [review, show] = useState<DateReview | null>(null);
  const [loading, search] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const [selected, select] = useState<Set<string>>(new Set());
  const [name, label] = useState("");
  const saved = new Set(entries.map((n) => n.sourceHash));
  const photos = p
    .catalog!.clips.map((clip, index) => ({ clip, number: index + 1 }))
    .filter(({ clip }) => clip.photo && !saved.has(clip.sourceHash));
  if (!photos.length) return null;
  async function scan(after?: string) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    search(true);
    try {
      const page = await reviewYearDates({
        data: after ? { projectId: p.id, after } : { projectId: p.id },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (page.status === "scanned" && after && review?.status === "scanned") {
        const found = new Map(
          [...review.candidates, ...page.candidates].map((c) => [
            c.sourceHash,
            c,
          ]),
        );
        show({
          ...page,
          candidates: [...found.values()],
          limited: review.limited || page.limited,
        });
      } else {
        select(new Set());
        label("");
        show(page);
      }
    } catch {
      if (!controller.signal.aborted)
        editing.warn(
          "No se pudieron consultar las fotos. Vuelve a intentarlo.",
        );
    } finally {
      if (request.current === controller) {
        request.current = null;
        search(false);
      }
    }
  }
  if (p.archive?.originals === false || review?.status === "not-included")
    return (
      <div className="yearScan">
        <p>
          Esta copia se recuperó sin los originales. Puedes anotar las fechas a
          mano.
        </p>
        <button type="button" disabled={editing.busy} onClick={addNote}>
          Añadir nota a mano
        </button>
      </div>
    );

  if (!review || review.status === "unavailable" || review.status === "changed")
    return (
      <div className="yearScan">
        {review?.status === "changed" && (
          <p role="status">
            Las fotos cambiaron durante la búsqueda. Vuelve a empezar para
            revisar la carpeta actual.
          </p>
        )}
        {review?.status === "unavailable" && (
          <p role="status">
            No se pudo abrir la carpeta de originales. Vuelve a conectar el
            disco o devuelve la carpeta a su ubicación y reintenta la búsqueda.
          </p>
        )}
        <div className="actions">
          <button
            type="button"
            disabled={loading || editing.busy}
            onClick={() => void scan()}
          >
            {loading
              ? "Buscando fechas…"
              : review
                ? "Reintentar búsqueda"
                : "Buscar fechas en mis fotos"}
          </button>
          {review && (
            <button type="button" disabled={editing.busy} onClick={addNote}>
              Añadir nota a mano
            </button>
          )}
        </div>
        {!review && (
          <small>
            Consulta la fecha que guardó la cámara en los JPEG de este proyecto.
          </small>
        )}
      </div>
    );

  const byHash = new Map(review.candidates.map((c) => [c.sourceHash, c]));
  const rows = photos
    .flatMap((p) => {
      const candidate = byHash.get(p.clip.sourceHash);
      return candidate ? [{ ...p, candidate }] : [];
    })
    .sort(
      (a, b) =>
        a.candidate.month - b.candidate.month ||
        a.candidate.day - b.candidate.day ||
        a.candidate.year - b.candidate.year ||
        a.number - b.number,
    );
  const chosen = rows.filter(({ clip }) => selected.has(clip.sourceHash));
  const tooMany = chosen.length + entries.length > mixedAlbumLimit;
  const canSave =
    chosen.length > 0 && !!name.trim() && !tooMany && !loading && !editing.busy;
  const groups = new Map<number, typeof rows>();
  for (const row of rows) {
    const key = row.candidate.month * 100 + row.candidate.day;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const sections = [...groups]
    .map(([key, items]) => ({
      key,
      items,
      years: new Set(items.map(({ candidate }) => candidate.year)).size,
    }))
    .sort((a, b) => b.years - a.years || a.key - b.key);
  function close() {
    request.current?.abort();
    request.current = null;
    search(false);
    show(null);
    select(new Set());
    label("");
  }
  return (
    <section
      className="yearScan yearReview"
      aria-label="Revisión de fechas de cámara"
    >
      <div className="yearReviewHead">
        <h3>Fechas de la cámara</h3>
        <button type="button" disabled={editing.busy} onClick={close}>
          Cerrar revisión
        </button>
      </div>
      <p role="status">
        {review.checked}{" "}
        {review.checked === 1
          ? "archivo JPEG revisado"
          : "archivos JPEG revisados"}{" "}
        en esta carpeta.
        {review.next && " Quedan fotos por revisar."}
      </p>
      {review.limited && (
        <small>
          Algunos archivos superan el límite de lectura. Puedes anotar sus
          fechas a mano.
        </small>
      )}
      {!rows.length ? (
        <p>
          No quedan fechas de cámara por confirmar entre las fotos revisadas.
          Puedes añadir una nota si conoces la fecha.
        </p>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!canSave) return;
            const confirmed = chosen.map(({ candidate }) => ({
              ...candidate,
              [placesOnly ? "place" : "event"]: name.trim(),
              evidence:
                "Fecha de cámara del JPEG original (EXIF DateTimeOriginal). " +
                (placesOnly
                  ? "Lugar confirmado al revisar la foto."
                  : "Evento indicado al revisar la foto."),
            }));
            if (
              await editing.edit(
                {
                  kind: "import",
                  json: JSON.stringify({ version: 1, entries: confirmed }),
                },
                confirmed.length === 1 ? "Nota guardada." : "Notas guardadas.",
              )
            ) {
              select(new Set());
              label("");
            }
          }}
        >
          <p>
            El reloj de la cámara puede estar equivocado. En un escaneo,
            comprueba la fecha de la foto con otra fuente. Marca solo las fotos
            que{" "}
            {placesOnly
              ? "reconozcas como tomas del mismo lugar."
              : "reconozcas como parte del mismo evento."}
          </p>
          <div className="yearCandidates">
            {sections.map(({ key, items, years }) => (
              <div
                key={key}
                className={years > 1 ? "yearCoincidence" : undefined}
              >
                {years > 1 && (
                  <p>
                    <strong>Mismo día y mes en distintos años</strong> · {years}{" "}
                    años
                  </p>
                )}
                {items.map(({ clip, number, candidate }) => (
                  <label key={clip.sourceHash} className="yearCandidate">
                    <input
                      type="checkbox"
                      checked={selected.has(clip.sourceHash)}
                      disabled={editing.busy}
                      onChange={(e) => {
                        const next = new Set(selected);
                        if (e.target.checked) next.add(clip.sourceHash);
                        else next.delete(clip.sourceHash);
                        select(next);
                      }}
                    />
                    <img src={image(p, clip)} loading="lazy" alt="" />
                    <span>
                      {noteDateLabel(candidate)}
                      <small>Clip {number} · Fecha de cámara</small>
                    </span>
                  </label>
                ))}
              </div>
            ))}
          </div>
          <label>
            {placesOnly
              ? "Lugar confirmado de las fotos marcadas"
              : "Evento de las fotos marcadas"}
            <input
              value={name}
              onChange={(e) => label(e.target.value)}
              maxLength={100}
              disabled={editing.busy}
              list={placesOnly ? "year-place" : "year-event"}
              placeholder={
                placesOnly ? "¿Dónde se tomaron?" : "¿Qué estaba pasando?"
              }
            />
          </label>
          {tooMany && (
            <small>
              En este proyecto caben {mixedAlbumLimit} notas. Marca menos fotos
              o elimina una nota guardada.
            </small>
          )}
          <button className="primary" disabled={!canSave}>
            {chosen.length === 1
              ? "Guardar 1 nota"
              : "Guardar " + chosen.length + " notas"}
          </button>
        </form>
      )}
      {review.next && (
        <button
          type="button"
          disabled={loading || editing.busy}
          onClick={() => void scan(review.next)}
        >
          {loading ? "Buscando fechas…" : "Buscar en más fotos"}
        </button>
      )}
    </section>
  );
}

function noteFields(note?: YearNote) {
  const interval = typeof note?.year === "object" ? note.year : undefined;
  return {
    precision: interval
      ? "interval"
      : note?.approximate
        ? "approximate"
        : "single",
    year: typeof note?.year === "number" ? String(note.year) : "",
    from: interval ? String(interval.from) : "",
    to: interval ? String(interval.to) : "",
    month: note?.month ? String(note.month) : "",
    day: note?.day ? String(note.day) : "",
    event: note?.event ?? "",
    subject: note?.subject ?? "",
    place: note?.place ?? "",
    evidence: note?.evidence ?? "",
    exclude: note?.exclude ?? false,
  };
}

type NoteFields = ReturnType<typeof noteFields>;
type Drafts = Map<string, { base: string; fields: NoteFields }>;
type DraftEditor = {
  drafts: Drafts;
  setDrafts: Dispatch<SetStateAction<Drafts>>;
  source: string;
  select: (source: string) => void;
};

function NoteForm({
  p,
  entries,
  voiceMarks,
  voiceKeys,
  editor,
  editing,
}: {
  p: Project;
  entries: readonly YearNote[];
  voiceMarks: readonly VoiceMark[];
  voiceKeys: Record<string, string>;
  editor: DraftEditor;
  editing: Editing;
}) {
  const { drafts, setDrafts, source, select } = editor;
  const clips = p.catalog!.clips;
  const notes = new Map(entries.map((n) => [n.sourceHash, n]));
  const current =
    clips.find((clip) => clip.sourceHash === source) ??
    clips.find((clip) => !notes.has(clip.sourceHash)) ??
    clips[0];
  const { sourceHash } = current;
  const note = notes.get(sourceHash);
  const voiceMark = voiceMarks.find((m) => m.sourceHash === sourceHash);
  const saved = noteFields(note);
  const savedKey = JSON.stringify(saved);
  const draft = drafts.get(sourceHash);
  const fields = draft?.fields ?? saved;
  const conflict = !!draft && draft.base !== savedKey;
  const interval = fields.precision === "interval";
  const reversed =
    interval &&
    fields.from !== "" &&
    fields.to !== "" &&
    Number(fields.from) >= Number(fields.to);
  const { busy, edit } = editing;
  function discard() {
    setDrafts((previous) => {
      // A save can finish after the notebook reopens with newer edits.
      if (previous.get(sourceHash) !== draft) return previous;
      const next = new Map(previous);
      next.delete(sourceHash);
      return next;
    });
  }
  function update<K extends keyof NoteFields>(key: K, value: NoteFields[K]) {
    setDrafts((previous) => {
      const former = previous.get(sourceHash);
      const fields = { ...(former?.fields ?? saved), [key]: value };
      const next = new Map(previous);
      if (JSON.stringify(fields) === savedKey) next.delete(sourceHash);
      else next.set(sourceHash, { base: former?.base ?? savedKey, fields });
      return next;
    });
  }
  const noteForm = (
    <form
      className="yearNote"
      autoComplete="off"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!draft || conflict || busy) return;
        const event = fields.event.trim();
        const subject = fields.subject.trim();
        const place = fields.place.trim();
        const entry: YearNote = {
          sourceHash,
          year: interval
            ? { from: Number(fields.from), to: Number(fields.to) }
            : Number(fields.year),
          ...(!interval && fields.month && { month: Number(fields.month) }),
          ...(!interval && fields.day && { day: Number(fields.day) }),
          ...(event && { event }),
          ...(subject && { subject }),
          ...(place && { place }),
          ...(fields.precision === "approximate" && { approximate: true }),
          ...(fields.exclude && { exclude: true }),
          evidence: fields.evidence.trim(),
        };
        if (
          voiceMark &&
          !window.confirm(
            "Si modificas esta nota se quitará la frase marcada. ¿Guardar los cambios?",
          )
        )
          return;
        if (await edit({ kind: "save", entry }, "Nota guardada.")) discard();
      }}
    >
      <div className="yearSource">
        <img src={image(p, current)} alt="" />
        <label>
          Original
          <select
            value={current.sourceHash}
            disabled={busy}
            onChange={(e) => select(e.target.value)}
          >
            {clips.map((c, i) => {
              const n = notes.get(c.sourceHash);
              return (
                <option key={c.sourceHash} value={c.sourceHash}>
                  Clip {i + 1} · {n && noteDateLabel(n) + " · "}
                  {n?.exclude && "Excluido · "}
                  {drafts.has(c.sourceHash) && "Borrador · "}
                  {c.description || (c.photo ? "Foto" : "Vídeo")}
                </option>
              );
            })}
          </select>
        </label>
        {note && typeof note.year !== "number" && (
          <p>Fecha guardada · {noteDateLabel(note)}</p>
        )}
        <details>
          <summary>Huella SHA-256 del original</summary>
          <code>{current.sourceHash}</code>
        </details>
      </div>
      <div className="yearFields">
        {conflict && (
          <div className="yearConflict">
            <p role="alert">
              La nota guardada cambió. Tu borrador se conserva.
            </p>
            {note ? (
              <details>
                <summary>Ver nota guardada</summary>
                <small>
                  {noteDateLabel(note)}
                  {note.exclude && " · Excluida de las ideas"}
                </small>
                {note.event && <small>Evento · {note.event}</small>}
                {note.place && <small>Lugar confirmado · {note.place}</small>}
                {note.subject && <small>Tema · {note.subject}</small>}
                <small>{note.evidence}</small>
              </details>
            ) : (
              <small>Ya no hay una nota guardada para este original.</small>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setDrafts((previous) =>
                  new Map(previous).set(sourceHash, {
                    ...draft,
                    base: savedKey,
                  }),
                )
              }
            >
              Seguir con mi borrador
            </button>
          </div>
        )}
        <label>
          Precisión de la fecha
          <select
            name="precision"
            value={fields.precision}
            disabled={busy}
            onChange={(e) => update("precision", e.target.value)}
          >
            <option value="single">Fecha documentada</option>
            <option value="approximate">Fecha aproximada</option>
            <option value="interval">Intervalo probable de años</option>
          </select>
        </label>
        {interval ? (
          <>
            <div className="yearDate yearInterval">
              <label>
                Año inicial
                <input
                  type="number"
                  name="from"
                  required
                  min={1000}
                  max={9998}
                  value={fields.from}
                  disabled={busy}
                  onChange={(e) => update("from", e.target.value)}
                />
              </label>
              <label>
                Año final
                <input
                  type="number"
                  name="to"
                  required
                  min={Math.max(1001, Number(fields.from) + 1)}
                  max={9999}
                  aria-invalid={reversed || undefined}
                  aria-describedby={
                    reversed ? "year-interval-error" : undefined
                  }
                  value={fields.to}
                  disabled={busy}
                  onChange={(e) => update("to", e.target.value)}
                />
              </label>
            </div>
            {reversed && (
              <small id="year-interval-error">
                El año final debe ser posterior al inicial.
              </small>
            )}
          </>
        ) : (
          <div className="yearDate">
            <label>
              Año
              <input
                name="year"
                required
                type="number"
                min={1000}
                max={9999}
                placeholder="1998"
                value={fields.year}
                disabled={busy}
                onChange={(e) => update("year", e.target.value)}
              />
            </label>
            <label>
              Mes
              <input
                name="month"
                type="number"
                min={1}
                max={12}
                placeholder="MM"
                value={fields.month}
                disabled={busy}
                onChange={(e) => update("month", e.target.value)}
              />
            </label>
            <label>
              Día
              <input
                name="day"
                type="number"
                min={1}
                max={31}
                placeholder="DD"
                value={fields.day}
                disabled={busy}
                onChange={(e) => update("day", e.target.value)}
              />
            </label>
          </div>
        )}
        {fields.precision !== "single" && (
          <small>
            Las fechas inciertas se excluyen de las ideas entre años.
          </small>
        )}
        <p>
          Indica un evento, un tema o un lugar. Si reconoces el lugar, escribe
          el mismo nombre en las tomas de otros años y explica en la fuente cómo
          lo sabes.
        </p>
        {(["event", "subject", "place"] as const).map((field) => (
          <label key={field}>
            {ideaCopy[field].field}
            <input
              name={field}
              maxLength={100}
              value={fields[field]}
              disabled={busy}
              onChange={(e) => update(field, e.target.value)}
              list={"year-" + field}
              placeholder={ideaCopy[field].example}
            />
            <datalist id={"year-" + field}>
              {[...new Set(entries.map((n) => n[field]))].map(
                (value) => value && <option key={value} value={value} />,
              )}
            </datalist>
          </label>
        ))}
        <label>
          Fuente de la fecha y del contexto
          <textarea
            name="evidence"
            required
            maxLength={500}
            rows={2}
            value={fields.evidence}
            disabled={busy}
            onChange={(e) => update("evidence", e.target.value)}
            placeholder="Anotación al dorso de la foto, álbum 2, página 8"
          />
        </label>
        <label className="consent">
          <input
            type="checkbox"
            name="exclude"
            checked={fields.exclude}
            disabled={busy}
            onChange={(e) => update("exclude", e.target.checked)}
          />
          Excluir esta nota de las ideas y conservar su información
        </label>
        <div className="actions">
          <button className="primary" disabled={busy || !draft || conflict}>
            {note ? "Guardar cambios" : "Guardar nota"}
          </button>
          {draft ? (
            <button type="button" disabled={busy} onClick={discard}>
              Descartar borrador
            </button>
          ) : (
            note && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      voiceMark
                        ? "¿Eliminar la nota junto con su frase marcada?"
                        : "¿Eliminar esta nota y quitar el original de la idea?",
                    )
                  )
                    void edit(
                      { kind: "remove", sourceHash },
                      "Nota eliminada.",
                    );
                }}
              >
                Eliminar nota
              </button>
            )
          )}
        </div>
      </div>
    </form>
  );
  return (
    <>
      {noteForm}
      {!draft &&
        note &&
        isConfirmedNote(note) &&
        current.hasAudio &&
        !current.photo &&
        !current.reservedVoice?.length &&
        p.mode !== "fixture" &&
        p.evidence?.[current.clipId]?.provider !== "fixture" &&
        !Object.hasOwn(p.indexErrors ?? {}, current.clipId) && (
          <VoiceMarkEditor
            key={[voiceKeys[sourceHash], current.frames].join("/")}
            clip={current}
            saved={voiceMark}
            projectId={p.id}
            year={note.year}
            busy={busy}
            edit={edit}
          />
        )}
    </>
  );
}

function AlbumComparison({
  projectId,
  revision,
  editing,
  correct,
}: {
  projectId: string;
  revision: number;
  editing: Editing;
  correct: (hash: string) => void;
}) {
  const [lookup, setLookup] = useState<{
    peer: string;
    id: string;
    review: string;
    after?: string;
  } | null>(null);
  const resultTarget = useRef<HTMLElement | null>(null);
  const trackResult = (element: HTMLElement | null) => {
    resultTarget.current = element;
  };
  const focusResult = useRef(false);
  const query = useQuery<Awaited<ReturnType<typeof albumAnotherYear>>>({
    ...privateQuery,
    queryKey: ["albumTradition", projectId, revision, lookup],
    queryFn: ({ signal }) =>
      lookup
        ? albumAnotherYear({ data: { projectId, ...lookup }, signal })
        : albumTradition({ data: projectId, signal }),
  });
  useEffect(() => {
    if (focusResult.current && !query.isFetching && resultTarget.current) {
      if (document.activeElement === document.body)
        resultTarget.current.focus();
      focusResult.current = false;
    }
  }, [query.isFetching, query.data, query.isError]);
  function search(next: typeof lookup) {
    focusResult.current = true;
    setLookup(next);
  }
  const back = (
    <button type="button" onClick={() => search(null)}>
      Volver a comparar dos álbumes
    </button>
  );
  if (query.isFetching)
    return <small role="status">Comparando las notas autorizadas…</small>;
  if (query.isError || !query.data?.ok)
    return (
      <p role="alert" ref={trackResult} tabIndex={-1}>
        No se pudo consultar el otro álbum.{" "}
        <button
          onClick={() => {
            focusResult.current = true;
            void query.refetch();
          }}
        >
          Reintentar comparación
        </button>
        {lookup && back}
      </p>
    );
  const idea = query.data.value;
  if (!idea)
    return (
      <div>
        <p role="status" ref={trackResult} tabIndex={-1}>
          {lookup
            ? "Las notas de la comparación original han cambiado."
            : "No hay comparaciones disponibles con las notas marcadas."}
        </p>
        {lookup && back}
      </div>
    );
  const looking = Boolean(lookup);
  const noThirdYear = looking && idea.sources.length === 2;
  const pairYears = idea.sources
    .filter((s) => s.projectId === projectId || s.projectId === idea.peer)
    .map((s) => s.year)
    .join(" y ");
  const nextAfter =
    "nextAfter" in idea && typeof idea.nextAfter === "string"
      ? idea.nextAfter
      : undefined;
  const dismissPair = async () => {
    const saved = await editing.edit(
      {
        kind: "dismissAlbumEvent",
        id: idea.id,
        peer: idea.peer,
        review: idea.review,
      },
      `Comparación de ${pairYears} descartada. Puedes restaurarla desde este álbum.`,
    );
    if (saved && lookup) search(null);
    else if (!saved) await query.refetch();
  };
  return (
    <section
      className="yearTradition"
      aria-label="Posible tradición entre álbumes"
    >
      <small>Posible tradición entre álbumes</small>
      <h3 tabIndex={-1} ref={noThirdYear ? undefined : trackResult}>
        {idea.label}
      </h3>
      <p>
        Las notas usan el mismo nombre en{" "}
        {idea.sources.length === 3 ? "tres" : "dos"} años distintos. ¿Podría ser
        una tradición?
      </p>
      <p>
        Las fechas proceden de las notas. En una foto escaneada, la fecha de
        cámara puede corresponder a la digitalización. Revisa la fuente de cada
        año.
      </p>
      <div
        className={
          idea.sources.length === 3
            ? "yearAlbumSources yearThreeSources"
            : "yearAlbumSources"
        }
      >
        {idea.sources.map((source) => (
          <figure key={source.projectId}>
            {source.thumbnail && (
              <img
                src={`/api/media/${source.projectId}/${source.thumbnail}`}
                alt={`Clip ${source.clipNumber} de ${source.album}`}
              />
            )}
            <figcaption>
              <strong>{noteDateLabel(source)}</strong>
              <small>
                {source.album} · Clip {source.clipNumber}
              </small>
              <p>{source.evidence}</p>
              {source.projectId === projectId ? (
                <button
                  type="button"
                  onClick={() => correct(source.sourceHash)}
                >
                  Revisar nota
                </button>
              ) : (
                <a
                  href={`/projects/${source.projectId}/catalog#nota-${source.sourceHash}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Revisar nota en {source.album} (otra pestaña)
                </a>
              )}
            </figcaption>
          </figure>
        ))}
      </div>
      {idea.film && lookup && (
        <AlbumFilm
          key={idea.film.filmReview}
          stamp={{
            projectId,
            peer: idea.peer,
            id: idea.id,
            review: idea.review,
            ...idea.film,
          }}
          sources={idea.sources}
          busy={editing.busy}
        />
      )}
      {noThirdYear && (
        <p role="status" ref={trackResult} tabIndex={-1}>
          {nextAfter
            ? "No se encontró otro año en este grupo de álbumes."
            : "No se encontró otro año en los álbumes consultados."}
        </p>
      )}
      <div className="actions">
        {lookup ? (
          <>
            {nextAfter && (
              <button
                type="button"
                onClick={() => search({ ...lookup, after: nextAfter })}
              >
                Buscar en más álbumes
              </button>
            )}
            {back}
          </>
        ) : (
          <button
            type="button"
            onClick={() =>
              search({ peer: idea.peer, id: idea.id, review: idea.review })
            }
          >
            Buscar un tercer año
          </button>
        )}
        <button
          type="button"
          disabled={editing.busy}
          onClick={() => void dismissPair()}
        >
          {lookup
            ? `Descartar solo la comparación de ${pairYears}`
            : "Descartar esta comparación"}
        </button>
      </div>
    </section>
  );
}

function AlbumTraditions({
  p,
  entries,
  allowed,
  revision,
  editing,
  correct,
}: {
  p: Project;
  entries: readonly YearNote[];
  allowed: readonly string[];
  revision: number;
  editing: Editing;
  correct: (hash: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const eligible = entries.flatMap((note) => {
    if (!note.event || !isConfirmedNote(note)) return [];
    const i = p.catalog!.clips.findIndex(
      (c) => c.sourceHash === note.sourceHash,
    );
    return i < 0 ? [] : [{ note, number: i + 1 }];
  });
  const enabled =
    open && eligible.some(({ note }) => allowed.includes(note.sourceHash));
  useNotebookChanges(
    () => client.resetQueries({ queryKey: ["albumTradition", p.id] }),
    open,
  );
  if (!eligible.length) return null;
  return (
    <details
      className="yearAlbums"
      open={open}
      onToggle={(e) => {
        if (e.currentTarget === e.target) setOpen(e.currentTarget.open);
      }}
    >
      <summary>Comparar un evento entre álbumes</summary>
      {open && (
        <>
          <p>
            Elige qué notas pueden mostrar su fecha, miniatura y fuente en otros
            álbumes de este estudio. Marca también una nota en el otro álbum. Si
            corriges una nota, tendrás que volver a marcarla. Si activas las
            ideas de Inicio en ambos álbumes, estas notas también pueden sugerir
            una continuación de una película.
          </p>
          <fieldset>
            <legend>Notas de este álbum</legend>
            {eligible.map(({ note, number }) => (
              <label className="consent" key={note.sourceHash}>
                <input
                  type="checkbox"
                  checked={allowed.includes(note.sourceHash)}
                  disabled={editing.busy}
                  onChange={(e) =>
                    void editing.edit({
                      kind: "albumEvent",
                      sourceHash: note.sourceHash,
                      enabled: e.target.checked,
                    })
                  }
                />
                {note.event} · {noteDateLabel(note)} · Clip {number}
              </label>
            ))}
          </fieldset>
          {enabled && (
            <AlbumComparison
              projectId={p.id}
              revision={revision}
              editing={editing}
              correct={correct}
            />
          )}
        </>
      )}
    </details>
  );
}

function YearNotebook({
  p,
  ideaId,
  placesOnly,
  choose,
  draftEditor,
}: {
  p: Project;
  ideaId: string;
  placesOnly: boolean;
  choose: (ideaId: string) => void;
  draftEditor: DraftEditor;
}) {
  const query = useQuery({
    ...privateQuery,
    queryKey: [
      "privateNotes",
      p.id,
      p.catalog!.clips.map((clip) => clip.sourceHash),
    ],
    queryFn: () => projectYears({ data: p.id }),
  });
  const data = query.data?.ok ? query.data.value : undefined;
  useNotebookChanges(() => query.refetch());
  const editing = useNotes(p.id, data?.revision ?? 0, query.refetch);
  const { busy, edit, status, warn } = editing;
  const { drafts, select } = draftEditor;
  const editor = useRef<HTMLDetailsElement>(null);
  const [missingSource, setMissingSource] = useState(false);
  const ready = !!data;
  useEffect(() => {
    if (!ready) return;
    function followNote() {
      const source = /^#nota-([a-f0-9]{64})$/.exec(location.hash)?.[1];
      const missing =
        !!source &&
        !p.catalog!.clips.some((clip) => clip.sourceHash === source);
      setMissingSource(missing);
      if (!source || !editor.current) return;
      if (missing) {
        editor.current.open = false;
        return;
      }
      select(source);
      editor.current.open = true;
      editor.current.scrollIntoView({ block: "nearest" });
      editor.current
        .querySelector<HTMLSelectElement>('[name="precision"]')
        ?.focus({ preventScroll: true });
    }
    followNote();
    window.addEventListener("hashchange", followNote);
    return () => window.removeEventListener("hashchange", followNote);
  }, [ready, p.catalog, select]);
  if (query.isError || query.data?.ok === false)
    return (
      <p role="alert">
        No se pudieron abrir las notas.{" "}
        <button onClick={() => void query.refetch()}>Reintentar</button>
      </p>
    );
  if (!data) return <small role="status">Consultando las notas…</small>;
  const { entries, home, discarded, revision } = data;
  const ideas = placesOnly
    ? data.ideas.filter((idea) => idea.kind === "place")
    : data.ideas;
  const idea = ideaId ? ideas.find((i) => i.id === ideaId) : ideas[0];
  const catalog = new Map(
    p.catalog!.clips.map((clip, i) => [
      clip.sourceHash,
      { clip, number: i + 1 },
    ]),
  );
  const notes = new Map(entries.map((n) => [n.sourceHash, n]));
  const sources = (idea?.sources ?? []).flatMap((key) => {
    const original = catalog.get(key);
    const note = notes.get(key);
    return original && note && isConfirmedNote(note)
      ? [{ ...original, note }]
      : [];
  });
  function correct(hash: string) {
    document.dispatchEvent(new Event("heirloom:pause"));
    select(hash);
    editor.current!.open = true;
    // Focus as part of the action. A deferred focus can steal the next
    // keystroke from someone already editing another field.
    editor.current!.scrollIntoView({ block: "nearest" });
    editor
      .current!.querySelector<HTMLSelectElement>('[name="precision"]')
      ?.focus();
  }
  return (
    <div className="yearBook">
      <div className="yearHeading">
        <div>
          <small>
            {entries.length}{" "}
            {entries.length === 1 ? "nota privada" : "notas privadas"} · Sin
            compartir con la IA
          </small>
          <p>
            <a href={placesOnly ? "#recuerdos" : "#lugares"}>
              {placesOnly
                ? "Ver todas las ideas"
                : "Comparar un lugar entre años"}
            </a>
          </p>
          {placesOnly && !ideas.length ? (
            <p>
              Para comparar un lugar, anota su nombre en «Lugar confirmado» en
              dos originales de años distintos. Indica cómo conoces el lugar y
              la fecha de cada toma.
            </p>
          ) : (
            !ideas.length && (
              <p>
                Anota el mismo evento, tema o lugar en dos años distintos para
                ver los recuerdos juntos. Usa la fecha de la toma. Si solo
                conoces la del escaneo, deja el original sin fechar.
              </p>
            )
          )}
        </div>
        <label className="consent">
          <input
            type="checkbox"
            checked={home}
            disabled={busy}
            onChange={(e) =>
              void edit({ kind: "home", show: e.target.checked })
            }
          />
          Sugerir en Inicio con fechas y miniaturas
        </label>
      </div>
      {!placesOnly && data.followups.length > 0 && (
        <section aria-label="Continuaciones de películas">
          <h3>Posibles continuaciones</h3>
          <ul>
            {data.followups.map((item) => (
              <li key={item.id}>
                <a href={`#continuacion-${item.openingId}.${item.id}`}>
                  Revisar la continuación de {item.openingName} ·{" "}
                  {item.olderYear} y {item.newerYear}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!placesOnly && (
        <AlbumTraditions
          p={p}
          entries={entries}
          allowed={data.albumEvents}
          revision={revision}
          editing={editing}
          correct={correct}
        />
      )}
      <PhotoDates
        key={[
          p.id,
          p.run.id,
          placesOnly,
          ...p
            .catalog!.clips.filter((clip) => clip.photo)
            .map((clip) => clip.sourceHash),
        ].join("/")}
        placesOnly={placesOnly}
        p={p}
        entries={entries}
        editing={editing}
        addNote={() => correct("")}
      />
      {ideaId && !idea && (
        <p role="status">Esta idea ya no está disponible en Clips.</p>
      )}
      {(ideas.length > 1 || (!idea && ideas.length > 0)) && (
        <label>
          Ideas para explorar
          <select
            value={idea?.id ?? ""}
            onChange={(e) => choose(e.target.value)}
          >
            {!idea && (
              <option value="" disabled>
                Elige otra idea
              </option>
            )}
            {ideas.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
                {item.kind === "place" ? " · lugar" : ""} · {item.years[0]}–
                {item.years.at(-1)}
              </option>
            ))}
          </select>
        </label>
      )}
      {idea &&
        (sources.length === idea.sources.length ? (
          <Connection
            key={idea.id + revision}
            revision={revision}
            p={p}
            idea={idea}
            sources={sources}
            correct={correct}
            busy={busy}
            dismiss={() =>
              void edit(
                { kind: "dismiss", id: idea.id },
                "Idea retirada de Clips e Inicio. Tus notas se conservan.",
              )
            }
          />
        ) : (
          <p role="alert">El catálogo cambió. Recarga el proyecto.</p>
        ))}
      <div className="actions">
        <button disabled={busy} onClick={() => correct("")}>
          <Plus aria-hidden />{" "}
          {entries.length < catalog.size ? "Añadir nota" : "Revisar notas"}
        </button>
        <label className="btn yearImport">
          Importar notas
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              if (file.size > 1024 * 1024)
                return warn("El archivo de notas supera 1 MB.");
              try {
                const json = await file.text();
                await edit({ kind: "import", json }, "Notas importadas.");
              } catch {
                warn("No se pudo leer el archivo de notas.");
              }
            }}
          />
        </label>
        {entries.length > 0 && (
          <button disabled={busy} onClick={() => exportNotes(entries)}>
            <Download aria-hidden /> Descargar notas
          </button>
        )}
        {discarded > 0 && (
          <button
            disabled={busy}
            onClick={() =>
              void edit({ kind: "restore" }, "Ideas restauradas en Clips.")
            }
          >
            Restaurar ideas descartadas ({discarded})
          </button>
        )}
      </div>
      <PhraseTransfer
        key={p.id}
        project={p}
        marks={data.voiceMarks}
        entries={entries}
        refresh={query.refetch}
      />
      {status}
      {missingSource && (
        <p role="status">
          El original de este enlace ya no está en el catálogo.
        </p>
      )}
      <details ref={editor} className="yearEditor">
        <summary>
          Fechas y fuentes de los originales <DraftCount drafts={drafts} />
        </summary>
        <NoteForm
          p={p}
          entries={entries}
          voiceMarks={data.voiceMarks}
          voiceKeys={data.voiceKeys}
          editing={editing}
          editor={draftEditor}
        />
        {entries
          .filter((n) => !catalog.has(n.sourceHash))
          .map((n) => (
            <div key={n.sourceHash} className="actions">
              <small>
                Fuera del catálogo · {noteDateLabel(n)} · {n.evidence}
              </small>
              <button
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "¿Eliminar esta nota sin original en el catálogo?",
                    )
                  )
                    void edit({ kind: "remove", sourceHash: n.sourceHash });
                }}
              >
                Eliminar nota
              </button>
            </div>
          ))}
      </details>
      <details className="yearPrivacy">
        <summary>Archivos JSON y privacidad</summary>
        <p>
          Las notas se guardan en este estudio. Quien tenga acceso al estudio
          podrá leerlas. La copia JSON contiene información privada sin cifrar.
          Al importar, cada huella debe coincidir con un original de este
          proyecto. Una nota distinta para la misma huella cancela la
          importación.
        </p>
        <p>Ejemplo · Sustituye la huella por la de la ficha del original.</p>
        <code>
          {JSON.stringify({
            version: 1,
            entries: [
              {
                sourceHash: "…",
                year: 1998,
                event: "Feria",
                evidence: "Álbum 2, página 8",
              },
            ],
          })}
        </code>
        <p>
          El mes (month) y el día (day) son opcionales. Puedes indicar un tema
          (subject) o un lugar confirmado (place), con o sin evento. Marca la
          fecha como aproximada con approximate en true. Para un intervalo
          probable, usa <code>{'"year": {"from": 1925, "to": 1927}'}</code>e
          indica la fuente en evidence. Omite month, day y approximate en ese
          caso.
        </p>
        {!!data.voiceMarks.length && (
          <p>
            Para llevarte las frases marcadas, elige «Copiar o recuperar frases
            marcadas». El JSON de notas y la copia del proyecto omiten ese
            texto. El audio original puede escucharse en las grabaciones y las
            películas.
          </p>
        )}
        {revision > 0 && (
          <button
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  "¿Eliminar todas las notas y preferencias de este proyecto? Las copias privadas y los JSON descargados se conservan.",
                )
              )
                void edit(
                  { kind: "clear" },
                  "Notas y preferencias eliminadas.",
                );
            }}
          >
            <Trash2 aria-hidden /> Borrar notas y preferencias
          </button>
        )}
      </details>
    </div>
  );
}

function DraftCount({ drafts }: { drafts: Drafts }) {
  if (!drafts.size) return null;
  return (
    <small className="yearDraftCount">
      {" "}
      · {drafts.size}{" "}
      {drafts.size === 1 ? "borrador sin guardar" : "borradores sin guardar"}
    </small>
  );
}

export function FamilyCredits({ p }: { p: Project }) {
  const clips = p.catalog?.clips ?? [];
  const [open, toggle] = useState(false);
  const [draft, setDraft] = useState<{
    hash: string;
    revision: number;
    credit: string;
    reuseCredit: boolean;
    folderCredit?: string;
    text: string;
  }>();
  const query = useQuery({
    ...privateQuery,
    queryKey: ["familyNotes", p.id, clips.map((c) => c.sourceHash)],
    enabled: open,
    queryFn: () => familyProjectNotes({ data: p.id }),
  });
  const data = query.data?.ok ? query.data.value : undefined;
  useNotebookChanges(() => query.refetch(), open);
  const previousPhotos = [
    ...new Set(data?.photoAccounts.map((r) => r.sourceHash)),
  ].filter((sum) => !clips.some((c) => c.photo && c.sourceHash === sum));
  const editing = useNotes(p.id, draft?.revision ?? 0, query.refetch);
  return (
    <details
      className="familyPanel"
      onToggle={(e) => {
        toggle(e.currentTarget.open);
        if (!e.currentTarget.open) setDraft(undefined);
      }}
    >
      <summary>Aportes familiares</summary>
      {open && (
        <section aria-label="Créditos y relatos familiares">
          {query.isError || query.data?.ok === false ? (
            <p role="alert">
              No se pudieron leer los aportes.{" "}
              <button type="button" onClick={() => void query.refetch()}>
                Reintentar
              </button>
            </p>
          ) : !data ? (
            <small role="status">Consultando los aportes…</small>
          ) : previousPhotos.length === 0 &&
            data.contributions.length === 0 &&
            !(p.familyLocal && clips.some((c) => c.photo)) ? (
            <p>
              Este proyecto no tiene créditos familiares guardados para los
              clips disponibles.
            </p>
          ) : (
            <>
              {data.contributions.length > 0 && (
                <p>
                  Puedes corregir un crédito o añadir una aclaración a la ficha
                  del original.
                </p>
              )}
              {clips.some((c) => c.photo) && p.archive?.originals !== false && (
                <p>
                  Para reunir otros recuerdos, envía la invitación de la foto a
                  quien tenga una copia del original. Cada persona podrá
                  devolverte su relato.
                </p>
              )}
              {clips.map((clip, index) => {
                const entry = data.contributions.find(
                  (r) => r.sourceHash === clip.sourceHash,
                );
                if (!entry && !(p.familyLocal && clip.photo)) return null;
                return (
                  <div key={clip.sourceHash} className="familyRow">
                    {clip.keyframeIds[0] && (
                      <img
                        width="96"
                        height="54"
                        alt={`Clip ${index + 1}`}
                        src={`/api/media/${p.id}/${clip.keyframeIds[0]}`}
                      />
                    )}
                    <strong>
                      Clip {index + 1}
                      {entry && " · " + entry.credit}
                    </strong>
                    {entry && (
                      <>
                        {entry.submittedCredit && (
                          <small>
                            Crédito recibido originalmente ·{" "}
                            {entry.submittedCredit}
                          </small>
                        )}
                        {entry.context && <p>{entry.context}</p>}
                        {entry.clarification && (
                          <p>Aclaración familiar · {entry.clarification}</p>
                        )}
                        {draft?.hash === entry.sourceHash ? (
                          <>
                            <label>
                              Crédito del aporte
                              <input
                                type="text"
                                maxLength={80}
                                disabled={editing.busy}
                                value={draft.credit}
                                onChange={(e) =>
                                  setDraft({ ...draft, credit: e.target.value })
                                }
                              />
                            </label>
                            <label>
                              Aclaración familiar
                              <input
                                type="text"
                                maxLength={400}
                                disabled={editing.busy}
                                value={draft.text}
                                onChange={(e) =>
                                  setDraft({ ...draft, text: e.target.value })
                                }
                              />
                            </label>
                            {data.canReuseCredit && (
                              <>
                                <label className="familyChoice">
                                  <input
                                    type="checkbox"
                                    disabled={editing.busy}
                                    checked={draft.reuseCredit}
                                    onChange={(e) =>
                                      setDraft({
                                        ...draft,
                                        reuseCredit: e.target.checked,
                                      })
                                    }
                                  />
                                  Usar también este crédito en proyectos nuevos
                                  de esta carpeta
                                </label>
                                <small>
                                  En proyectos nuevos figura «
                                  {data.folderCredits[entry.sourceHash]}». Las
                                  aclaraciones quedan en este proyecto. Las
                                  películas ya creadas conservan sus créditos.
                                  Para restablecer el crédito recibido en
                                  proyectos nuevos, escríbelo y marca esta
                                  opción.
                                </small>
                              </>
                            )}
                            {(draft.revision !== data.revision ||
                              (draft.reuseCredit &&
                                draft.folderCredit !==
                                  data.folderCredits[entry.sourceHash])) && (
                              <p role="status">
                                Las notas o el crédito cambiaron. Cancela y
                                vuelve a editar con la versión actual.
                              </p>
                            )}
                            <button
                              type="button"
                              disabled={
                                editing.busy ||
                                !draft.credit.trim() ||
                                (draft.reuseCredit &&
                                  draft.folderCredit !==
                                    data.folderCredits[entry.sourceHash]) ||
                                draft.revision !== data.revision
                              }
                              onClick={async () => {
                                if (
                                  await editing.edit(
                                    {
                                      kind: "clarify",
                                      sourceHash: entry.sourceHash,
                                      text: draft.text,
                                      credit: draft.credit,
                                      reuseCredit: draft.reuseCredit,
                                      ...(draft.reuseCredit &&
                                      draft.folderCredit
                                        ? {
                                            expectedFolderCredit:
                                              draft.folderCredit,
                                          }
                                        : {}),
                                    },
                                    "Corrección guardada.",
                                  )
                                )
                                  setDraft(undefined);
                              }}
                            >
                              Guardar corrección
                            </button>
                            <button
                              type="button"
                              disabled={editing.busy}
                              onClick={() => setDraft(undefined)}
                            >
                              Cancelar corrección
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={!!draft}
                            onClick={() =>
                              setDraft({
                                hash: entry.sourceHash,
                                revision: data.revision,
                                text: entry.clarification ?? "",
                                credit: entry.credit,
                                reuseCredit: false,
                                folderCredit:
                                  data.folderCredits[entry.sourceHash],
                              })
                            }
                          >
                            Corregir el aporte del clip {index + 1}
                          </button>
                        )}
                      </>
                    )}
                    {p.familyLocal && clip.photo && (
                      <PhotoAccountsPanel
                        key={data.revision}
                        projectId={p.id}
                        sourceHash={clip.sourceHash}
                        number={index + 1}
                        records={data.photoAccounts.filter(
                          (r) => r.sourceHash === clip.sourceHash,
                        )}
                        revision={data.revision}
                        hasOriginals={p.archive?.originals !== false}
                        busy={editing.busy}
                        edit={editing.edit}
                      />
                    )}
                  </div>
                );
              })}
              {previousPhotos.length > 0 && (
                <>
                  <p>
                    Estas fotos están fuera del catálogo actual. Puedes leer sus
                    relatos y atender una petición de retirada.
                  </p>
                  {previousPhotos.map((sourceHash, index) => (
                    <PhotoAccountsPanel
                      key={sourceHash + data.revision}
                      projectId={p.id}
                      sourceHash={sourceHash}
                      number={index + 1}
                      historical
                      records={data.photoAccounts.filter(
                        (r) => r.sourceHash === sourceHash,
                      )}
                      revision={data.revision}
                      hasOriginals={false}
                      busy={editing.busy}
                      edit={editing.edit}
                    />
                  ))}
                </>
              )}
              {editing.status}
            </>
          )}
        </section>
      )}
    </details>
  );
}

export function ProjectYears({ p }: { p: Project }) {
  const [ideaId, choose] = useState("");
  const [placesOnly, setPlacesOnly] = useState(false);
  const [open, toggle] = useState(false);
  const [source, select] = useState("");
  const [drafts, setDrafts] = useState<Drafts>(() => new Map());
  useEffect(() => {
    function followBookmark() {
      const bookmark = location.hash.startsWith(anchor)
        ? location.hash.slice(anchor.length)
        : "";
      const places = location.hash === "#lugares";
      setPlacesOnly(places);
      choose(bookmark);
      if (
        bookmark ||
        places ||
        /^#nota-[a-f0-9]{64}$/.test(location.hash) ||
        location.hash === "#recuerdos"
      )
        toggle(true);
      if (places) {
        const notebook = document.getElementById("recuerdos");
        notebook?.scrollIntoView();
        notebook?.querySelector("summary")?.focus({ preventScroll: true });
      }
    }
    followBookmark();
    window.addEventListener("hashchange", followBookmark);
    return () => window.removeEventListener("hashchange", followBookmark);
  }, []);
  useBlocker({
    disabled: !drafts.size,
    shouldBlockFn: ({ current, next }) =>
      current.pathname !== next.pathname &&
      !window.confirm(
        "Tienes borradores de notas sin guardar. ¿Salir y descartarlos?",
      ),
  });
  return (
    <details
      className="years"
      id="recuerdos"
      open={open}
      onToggle={(e) => {
        if (e.target === e.currentTarget) toggle(e.currentTarget.open);
      }}
    >
      <summary>
        Recuerdos entre años <LockKeyhole size={15} aria-hidden />
        {!open && <DraftCount drafts={drafts} />}
      </summary>
      {open && (
        <YearNotebook
          p={p}
          ideaId={ideaId}
          placesOnly={placesOnly}
          choose={choose}
          draftEditor={{ drafts, setDrafts, source, select }}
        />
      )}
    </details>
  );
}
