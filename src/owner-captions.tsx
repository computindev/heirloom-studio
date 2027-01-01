import { useId, useRef, useState, type RefObject } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CaptionControls } from "./caption-controls";
import { captionTimestamp, type FilmCue } from "./captions";
import {
  captionProblem,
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

type Player = RefObject<HTMLVideoElement | null>;
function seek(video: Player, frame: number) {
  const player = video.current;
  if (!player) return;
  player.pause();
  player.currentTime = Math.ceil((frame * 1000) / 30) / 1000;
}

export function OwnerCaptions({
  edition,
  frames,
  studioCues,
  studioLanguage,
  video,
}: {
  edition: CaptionEdition;
  frames: number;
  studioCues: readonly FilmCue[];
  studioLanguage?: "en" | "es";
  video: Player;
}) {
  const [opened, setOpened] = useState(false);
  const [source, setSource] = useState("local");
  const [draft, setDraft] = useState<OwnerCaptionState | null>(null);
  const [review, setReview] = useState<OwnerCaptionTrack | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const client = useQueryClient();
  const key = [
    "owner-captions",
    edition.projectId,
    edition.revision,
    edition.artifactId,
    edition.sha256,
  ];
  const data = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const response = await openOwnerCaptions({ data: edition, signal });
      if (!response.ok) throw Error(response.error);
      return response.value;
    },
    enabled: opened,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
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
    setDraft({ generation: data.data.generation, track });
  }
  function cancel() {
    setDraft(null);
    setReview(null);
    setDeleting(null);
    save.reset();
    setNotice("");
    void data.refetch();
  }
  const stored = data.data?.track;
  const local = review ?? (source === "local" ? stored : null);
  const cues = local?.cues ?? studioCues;
  return (
    <div className="localCaptions">
      {stored && studioCues.length > 0 && !review && (
        <label>
          Pista de subtítulos
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="studio">Subtítulos de Studio</option>
            <option value="local">Pista local</option>
          </select>
        </label>
      )}
      {cues.length > 0 && (
        <CaptionControls
          cues={cues}
          video={video}
          revision={edition.revision}
          language={local ? local.language : studioLanguage}
          local={!!local}
        />
      )}
      <details open={opened} onToggle={(e) => setOpened(e.currentTarget.open)}>
        <summary>Subtítulos locales</summary>
        <div className="localCaptionBody">
          <small>
            Escribe el diálogo y los sonidos de esta versión. Para llevar la
            pista a otro equipo, selecciona la pista local si hay dos, abre
            Diálogo y descarga el SRT o WebVTT junto al MP4. La copia privada
            del proyecto omite esta pista.
          </small>
          {data.isPending ? (
            <small role="status">Abriendo pista…</small>
          ) : data.isError ? (
            <>
              <small role="alert">{data.error.message}</small>
              <button onClick={() => void data.refetch()}>
                Volver a intentar
              </button>
            </>
          ) : draft?.track ? (
            <TrackEditor
              video={video}
              frames={frames}
              initial={draft.track}
              review={review}
              setReview={setReview}
              busy={save.isPending}
              cancel={cancel}
              requestDelete={
                stored
                  ? () => {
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
          ) : deleting !== null ? (
            <div>
              <p>¿Eliminar todas las frases de la pista local?</p>
              <div className="captionActions">
                <button disabled={save.isPending} onClick={cancel}>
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
  review: OwnerCaptionTrack | null;
  setReview: (value: OwnerCaptionTrack | null) => void;
  busy: boolean;
  cancel: () => void;
  requestDelete?: () => void;
  commit: (value: OwnerCaptionTrack) => void;
}) {
  const [cues, setCues] = useState(initial.cues);
  const [language, setLanguage] = useState(initial.language);
  const [line, setLine] = useState(blank);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState("");
  const listId = useId();
  const textInput = useRef<HTMLInputElement>(null);
  const editing =
    selected !== null ||
    line.start !== "" ||
    line.end !== "" ||
    line.text !== "";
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
    const next = [...cues.filter((_, i) => i !== selected), cue].sort(
      (a, b) => a.inFrame - b.inFrame,
    );
    const problem = captionProblem(next, frames);
    if (problem) {
      setError(problem);
      return;
    }
    setCues(next);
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
            disabled={busy}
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
            const problem = captionProblem(cues, frames);
            if (problem) {
              setError(problem);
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
            <small>
              Marca los tiempos mientras ves la película o escribe el fotograma
              (30 por segundo).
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
                  <button type="button" onClick={() => mark(field)}>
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
              <li key={c.inFrame}>
                <span>
                  {captionTimestamp(c.inFrame)} – {captionTimestamp(c.outFrame)}
                </span>
                <p>{c.text}</p>
                {review ? (
                  <button onClick={() => seek(video, c.inFrame)}>
                    Ir a la frase {i + 1}
                  </button>
                ) : (
                  <div className="captionActions">
                    <button
                      disabled={editing}
                      aria-label={"Editar frase " + (i + 1)}
                      onClick={() => {
                        setSelected(i);
                        setLine({
                          start: String(c.inFrame),
                          end: String(c.outFrame),
                          text: c.text,
                        });
                        setError("");
                        seek(video, c.inFrame);
                        textInput.current?.focus();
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
