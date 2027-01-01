import { useId, useRef, useState, type RefObject } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useBlocker } from "@tanstack/react-router";
import { CaptionControls, downloadCaptions } from "./caption-controls";
import { captionTimestamp, type FilmCue } from "./captions";
import {
  captionProblem,
  captionIssue,
  publishedCaptionEdition,
  maxCaptionLines,
  maxCaptionText,
  type CaptionEdition,
  type OwnerCaptionTrack,
  type OwnerCaptionState,
} from "./owner-caption-track";
import {
  openOwnerCaptions,
  saveOwnerCaptions,
} from "./server/functions/owner-captions";

import type { Project } from "./schemas/commands";

type Player = RefObject<HTMLVideoElement | null>;
function seek(video: Player, frame: number) {
  const player = video.current;
  if (!player) return;
  player.pause();
  player.currentTime = Math.ceil((frame * 1000) / 30) / 1000;
}

function useSavedCaptions(
  edition: CaptionEdition | undefined,
  enabled: boolean,
  focus: boolean,
) {
  const queryKey = [
    "owner-captions",
    edition?.projectId,
    edition?.revision,
    edition?.artifactId,
    edition?.sha256,
  ];
  const data = useQuery({
    queryKey,
    enabled: !!edition && enabled,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: focus,
    queryFn: async ({ signal }) => {
      if (!edition) throw Error("Falta una edición verificada.");
      const response = await openOwnerCaptions({ data: edition, signal });
      if (!response.ok) throw Error(response.error);
      return response.value;
    },
  });
  return { data, queryKey };
}

export function HistoricalCaptionPlayer({
  projectId,
  output,
  src,
  video,
  visible,
  onCue,
  ready,
  inspect,
  children,
  archivedTrack,
}: {
  projectId: string;
  output: NonNullable<Project["output"]>;
  src: string;
  video: Player;
  visible: boolean;
  onCue: () => boolean;
  ready: boolean;
  inspect: boolean;
  children?: React.ReactNode;
  archivedTrack?: string;
}) {
  const edition = publishedCaptionEdition(projectId, output);
  const [opened, setOpened] = useState(false);
  const { data } = useSavedCaptions(edition, opened, true);
  const track = opened && !data.isError && data.data?.track;
  return (
    <>
      <video
        aria-label={"Otra exportación · Versión " + output.revision}
        ref={video}
        controls={!inspect}
        playsInline
        preload="metadata"
        hidden={!visible}
        src={src}
      >
        {archivedTrack && !track && (
          <track
            kind="captions"
            src={archivedTrack}
            label="Subtítulos guardados"
          />
        )}
      </video>
      {visible && children}
      {edition && (
        <details
          className="localCaptions"
          open={opened}
          onToggle={(e) => {
            if (e.target === e.currentTarget) setOpened(e.currentTarget.open);
          }}
        >
          <summary>Subtítulos locales de la versión {output.revision}</summary>
          {opened &&
            (data.isPending ? (
              <small role="status">Abriendo pista…</small>
            ) : data.isError ? (
              <div>
                <small role="alert">{data.error.message}</small>
                <button onClick={() => void data.refetch()}>
                  Volver a intentar
                </button>
              </div>
            ) : track ? (
              <CaptionControls
                video={video}
                revision={output.revision}
                cues={track.cues}
                language={track.language}
                source="local"
                onCue={onCue}
                ready={ready}
                film={edition.sha256}
              />
            ) : (
              <small role="status">
                Esta exportación no tiene pista local.
              </small>
            ))}
        </details>
      )}
    </>
  );
}

export function OwnerCaptions({
  edition,
  frames,
  studioCues,
  studioLanguage,
  video,
  hold,
  detached,
}: {
  edition: CaptionEdition;
  frames: number;
  studioCues: readonly FilmCue[];
  studioLanguage?: "en" | "es";
  hold: (active: boolean) => void;
  detached: boolean;
  video: Player;
}) {
  const [opened, setOpened] = useState(false);
  const [requested, request] = useState(false);
  const [source, setSource] = useState("local");
  const [draft, setDraft] = useState<{
    generation: number;
    track: OwnerCaptionTrack;
    newTrack: boolean;
  } | null>(null);
  const [review, setReview] = useState<OwnerCaptionTrack | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const client = useQueryClient();
  const { data, queryKey: key } = useSavedCaptions(
    edition,
    requested && !detached,
    !draft && deleting === null,
  );
  const save = useMutation({
    onMutate: () => client.cancelQueries({ queryKey: key }),
    mutationFn: async (state: OwnerCaptionState) => {
      const response = await saveOwnerCaptions({ data: { edition, ...state } });
      if (!response.ok) throw Error(response.error);
      return response.value;
    },
    retry: false,
    onSuccess: (state) => {
      client.setQueryData(key, state);
      hold(false);
      setDraft(null);
      setDeleting(null);
      setReview(null);
      setSource("local");
      setNotice(
        state.track ? "Pista local guardada." : "Pista local eliminada.",
      );
    },
  });
  function start(track: OwnerCaptionTrack) {
    if (!data.data) return;
    save.reset();
    setNotice("");
    hold(true);
    setDraft({
      generation: data.data.generation,
      track,
      newTrack: !data.data.track,
    });
  }
  function cancel(refresh = true) {
    hold(false);
    setDraft(null);
    setReview(null);
    setDeleting(null);
    save.reset();
    setNotice("");
    if (refresh && !detached) void data.refetch();
  }
  async function openSaved() {
    if (!window.confirm("¿Descartar este borrador y abrir la pista guardada?"))
      return;
    const latest = await data.refetch();
    if (!latest.isSuccess) return;
    cancel(false);
    setSource("local");
    setNotice(
      latest.data.track
        ? "Pista guardada abierta."
        : "Esta edición ya no tiene pista local.",
    );
  }
  const stored = data.isError ? null : data.data?.track;
  const local = review ?? (source === "local" ? stored : null);
  const cues = local?.cues ?? studioCues;
  return (
    <div className="localCaptions">
      {detached && (
        <p role="status">
          Tu borrador sigue en esta pestaña. La exportación de la versión{" "}
          {edition.revision} ya no está disponible para editar. Revisa las
          frases y conserva el SRT antes de cancelar la edición.
        </p>
      )}
      {!detached && stored && studioCues.length > 0 && !review && (
        <label>
          Pista de subtítulos
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="studio">Subtítulos de Studio</option>
            <option value="local">Pista local</option>
          </select>
        </label>
      )}
      {!detached && cues.length > 0 && (
        <CaptionControls
          cues={cues}
          video={video}
          revision={edition.revision}
          language={local ? local.language : studioLanguage}
          source={review ? "draft" : local ? "local" : "studio"}
          film={local ? edition.sha256 : undefined}
        />
      )}
      <details
        open={opened}
        onToggle={(e) => {
          if (e.target !== e.currentTarget) return;
          const open = e.currentTarget.open;
          setOpened(open);
          if (open && requested && !detached) void data.refetch();
          if (open) request(true);
        }}
      >
        <summary>Subtítulos locales</summary>
        <div className="localCaptionBody">
          <small>
            Escribe el diálogo y los sonidos de esta versión. Para llevar la
            pista a otro equipo, selecciona la pista local si hay dos, abre
            Diálogo y descarga el SRT o WebVTT junto al MP4. La copia privada
            del proyecto omite esta pista. Guardar en Studio mantiene tus
            permisos de TV.
          </small>
          {draft?.track ? (
            <TrackEditor
              video={video}
              frames={frames}
              detached={detached}
              initial={draft.track}
              newTrack={draft.newTrack}
              review={review}
              setReview={setReview}
              busy={save.isPending}
              cancel={() => cancel()}
              requestDelete={
                !detached && stored
                  ? () => {
                      hold(false);
                      setDeleting(draft.generation);
                      setDraft(null);
                      setReview(null);
                    }
                  : undefined
              }
              commit={(track) =>
                save.mutate({ generation: draft.generation, track })
              }
            />
          ) : data.isPending ? (
            <small role="status">Abriendo pista…</small>
          ) : data.isError ? (
            <>
              <small role="alert">{data.error.message}</small>
              <button onClick={() => void data.refetch()}>
                Volver a intentar
              </button>
            </>
          ) : deleting !== null ? (
            <div>
              <p>¿Eliminar todas las frases de la pista local?</p>
              <div className="captionActions">
                <button disabled={save.isPending} onClick={() => cancel()}>
                  Cancelar
                </button>
                <button
                  disabled={save.isPending}
                  onClick={() =>
                    save.mutate({ generation: deleting, track: null })
                  }
                >
                  Confirmar eliminación
                </button>
              </div>
            </div>
          ) : stored ? (
            <div className="captionActions">
              <button disabled={data.isFetching} onClick={() => start(stored)}>
                Editar pista local
              </button>
              <button
                disabled={data.isFetching}
                onClick={() => {
                  save.reset();
                  setNotice("");
                  setDeleting(data.data!.generation);
                }}
              >
                Eliminar pista local
              </button>
            </div>
          ) : (
            <div className="captionActions">
              <button
                disabled={data.isFetching}
                onClick={() => start({ cues: [] })}
              >
                Empezar en blanco
              </button>
              {studioCues.length > 0 && (
                <button
                  disabled={data.isFetching}
                  onClick={() =>
                    start({
                      cues: studioCues.map(({ inFrame, outFrame, text }) => ({
                        inFrame,
                        outFrame,
                        text,
                      })),
                      ...(studioLanguage ? { language: studioLanguage } : {}),
                    })
                  }
                >
                  Copiar subtítulos de Studio
                </button>
              )}
            </div>
          )}
          {data.isError && draft && (
            <small role="alert">
              No se pudo actualizar la pista guardada. Tu borrador sigue
              abierto.
            </small>
          )}
          {(save.isError || detached) && review && (
            <div className="captionActions">
              <button
                onClick={() =>
                  downloadCaptions(
                    review.cues,
                    "srt",
                    edition.revision,
                    review.language,
                    "draft",
                    edition.sha256,
                  )
                }
              >
                Conservar borrador en SRT
              </button>
              {!detached && (
                <button
                  disabled={data.isFetching}
                  onClick={() => void openSaved()}
                >
                  Abrir pista guardada
                </button>
              )}
            </div>
          )}
          {save.isError && <small role="alert">{save.error.message}</small>}
          {notice && <small role="status">{notice}</small>}
        </div>
      </details>
    </div>
  );
}

const blank = { start: "", end: "", text: "" };
function TrackEditor({
  video,
  frames,
  initial,
  detached,
  newTrack,
  review,
  setReview,
  busy,
  cancel,
  requestDelete,
  commit,
}: {
  video: Player;
  frames: number;
  initial: OwnerCaptionTrack;
  detached: boolean;
  newTrack: boolean;
  review: OwnerCaptionTrack | null;
  setReview: (value: OwnerCaptionTrack | null) => void;
  busy: boolean;
  cancel: () => void;
  requestDelete?: () => void;
  commit: (value: OwnerCaptionTrack) => void;
}) {
  const [cues, setCues] = useState(initial.cues);
  const [language, setLanguage] = useState(initial.language);
  const [firstIssue] = useState(() =>
    initial.cues.length ? captionIssue(initial.cues, frames) : undefined,
  );
  const first = firstIssue?.index ?? null;
  const fields = (c: FilmCue) => ({
    start: String(c.inFrame),
    end: String(c.outFrame),
    text: c.text,
  });
  const [line, setLine] = useState(() =>
    first === null ? blank : fields(initial.cues[first]),
  );
  const [selected, setSelected] = useState<number | null>(first);
  const [error, setError] = useState(firstIssue?.message ?? "");
  const listId = useId();
  const textInput = useRef<HTMLInputElement>(null);
  const editing =
    selected !== null ||
    line.start !== "" ||
    line.end !== "" ||
    line.text !== "";
  const dirty =
    editing ||
    cues !== initial.cues ||
    language !== initial.language ||
    (newTrack && cues.length > 0);
  useBlocker({
    disabled: !dirty,
    enableBeforeUnload: dirty,
    shouldBlockFn: ({ current, next }) =>
      current.pathname !== next.pathname &&
      !window.confirm(
        "Tienes subtítulos sin guardar. ¿Salir y descartar el borrador?",
      ),
  });
  function editLine(index: number) {
    const c = cues[index];
    setSelected(index);
    setLine(fields(c));
    if (!detached) seek(video, c.inFrame);
    textInput.current?.focus();
  }
  function clear() {
    setLine(blank);
    setSelected(null);
    setError("");
  }
  function mark(field: "start" | "end") {
    const player = video.current;
    if (!player || player.readyState < 1) {
      setError("Espera a que cargue la película.");
      return;
    }
    const frame = Math.max(
      0,
      Math.min(frames, Math.round(player.currentTime * 30)),
    );
    if (field === "end") player.pause();
    setLine({ ...line, [field]: String(frame) });
    setError("");
  }
  function apply() {
    const cue: FilmCue = {
      inFrame: line.start === "" ? NaN : Number(line.start),
      outFrame: line.end === "" ? NaN : Number(line.end),
      text: line.text.trim(),
    };
    const remaining = cues.filter((_, i) => i !== selected);
    const problem = captionProblem([cue], frames);
    if (problem) {
      setError(problem);
      return;
    }
    const prior = selected === null ? undefined : cues[selected];
    const timingChanged =
      cue.inFrame !== prior?.inFrame || cue.outFrame !== prior.outFrame;
    if (
      timingChanged &&
      remaining.some(
        (other) => other.inFrame < cue.outFrame && cue.inFrame < other.outFrame,
      )
    ) {
      setError("Esta frase se solapa con otra. Ajusta el inicio o el fin.");
      return;
    }
    setCues([...remaining, cue].sort((a, b) => a.inFrame - b.inFrame));
    clear();
  }
  const controls = (
    <div className="captionActions">
      {!cues.length && requestDelete && !editing && (
        <button onClick={requestDelete}>Eliminar pista vacía</button>
      )}
      <button disabled={busy} onClick={cancel}>
        Cancelar edición
      </button>
      {review ? (
        <>
          <button disabled={busy} onClick={() => setReview(null)}>
            Volver a editar
          </button>
          <button
            disabled={busy || detached}
            className="primary"
            onClick={() => commit(review)}
          >
            {busy ? "Guardando…" : "Guardar pista"}
          </button>
        </>
      ) : (
        <button
          disabled={!cues.length || editing}
          onClick={() => {
            const problem = captionIssue(cues, frames);
            if (problem) {
              if (problem.index !== null) editLine(problem.index);
              setError(problem.message);
              return;
            }
            setReview({ cues, ...(language ? { language } : {}) });
            setError("");
          }}
        >
          Revisar pista
        </button>
      )}
    </div>
  );
  return (
    <section
      className="localCaptionEditor"
      aria-label={review ? "Revisión de subtítulos" : "Editor de subtítulos"}
    >
      {review ? (
        <strong>Revisa la pista antes de guardarla</strong>
      ) : (
        <>
          <label>
            Idioma de la pista
            <select
              value={language ?? ""}
              onChange={(e) =>
                setLanguage(
                  e.target.value === "en"
                    ? "en"
                    : e.target.value === "es"
                      ? "es"
                      : undefined,
                )
              }
            >
              <option value="">Sin identificar</option>
              <option value="es">Español</option>
              <option value="en">Inglés</option>
            </select>
          </label>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              apply();
            }}
          >
            {selected !== null && <strong>Editar frase {selected + 1}</strong>}
            <small>
              {detached
                ? "Escribe los fotogramas de la película anterior (30 por segundo)."
                : "Marca los tiempos mientras ves la película o escribe el fotograma (30 por segundo)."}
            </small>
            <div className="localCaptionTimes">
              {(["start", "end"] as const).map((field) => (
                <div key={field}>
                  <label>
                    {field === "start"
                      ? "Inicio (fotograma)"
                      : "Fin (fotograma)"}
                    <input
                      type="number"
                      inputMode="numeric"
                      min={field === "start" ? 0 : 1}
                      max={field === "start" ? frames - 1 : frames}
                      step="1"
                      value={line[field]}
                      onChange={(e) =>
                        setLine({ ...line, [field]: e.target.value })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    disabled={detached}
                    onClick={() => mark(field)}
                  >
                    {field === "start" ? "Marcar inicio" : "Marcar fin"}
                  </button>
                </div>
              ))}
            </div>
            <label>
              Sonido o diálogo
              <input
                ref={textInput}
                type="text"
                value={line.text}
                maxLength={maxCaptionText}
                autoComplete="off"
                onChange={(e) => setLine({ ...line, text: e.target.value })}
              />
            </label>
            <div className="captionActions">
              <button
                type="submit"
                disabled={
                  !editing ||
                  (selected === null && cues.length >= maxCaptionLines)
                }
              >
                {selected === null ? "Añadir frase" : "Aplicar cambios"}
              </button>
              {editing && (
                <button type="button" onClick={clear}>
                  Descartar frase
                </button>
              )}
            </div>
          </form>
        </>
      )}
      {error && <small role="alert">{error}</small>}
      {cues.length > 0 && (
        <div>
          <small id={listId}>
            {cues.length === 1 ? "1 frase" : cues.length + " frases"}
          </small>
          <ol aria-labelledby={listId} className="localCaptionLines">
            {cues.map((c, i) => (
              <li key={i}>
                <span>
                  {captionTimestamp(c.inFrame)} – {captionTimestamp(c.outFrame)}
                </span>
                <p>{c.text}</p>
                {review ? (
                  <button
                    disabled={detached}
                    onClick={() => seek(video, c.inFrame)}
                  >
                    Ir a la frase {i + 1}
                  </button>
                ) : (
                  <div className="captionActions">
                    <button
                      disabled={editing}
                      aria-label={"Editar frase " + (i + 1)}
                      onClick={() => {
                        setError("");
                        editLine(i);
                      }}
                    >
                      Editar
                    </button>
                    <button
                      disabled={editing}
                      aria-label={"Quitar frase " + (i + 1)}
                      onClick={() => {
                        setCues(cues.filter((_, n) => n !== i));
                        setError("");
                      }}
                    >
                      Quitar
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
      {controls}
    </section>
  );
}
