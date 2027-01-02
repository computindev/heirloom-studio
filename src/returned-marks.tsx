import { useLayoutEffect, useRef, useState } from "react";
import type { Project } from "./schemas/commands";
import { recoveryKey } from "./draft";
import { timecode } from "./trim";
import {
  inspectScreeningCopy,
  type ScreeningCopy,
} from "./server/functions/screening-copy";
import {
  invalidResponse,
  matchesScreeningCopy,
  readScreeningResponse,
  responseLimit,
  screeningPoint,
  screeningFrame,
  type ScreeningMark,
  type ScreeningResponse,
} from "./screening-response";
import "./returned-marks.css";

type ResponseFile = { copy: ScreeningCopy; result: ScreeningResponse };
type Point = ReturnType<typeof screeningPoint>;
type Trial = NonNullable<Point["trial"]>;
const unavailable =
  "Ya no se puede comprobar esta copia. Vuelve a la versión exportada y revisa si hay cambios pendientes.";

export function ReturnedMarks({
  p,
  apply,
}: {
  p: Project;
  apply: (point: Point, trial: Trial) => void;
}) {
  const [review, show] = useState<ResponseFile>();
  const [chosen, choose] = useState<ScreeningMark>();
  const [error, warn] = useState("");
  const [pending, wait] = useState(false);
  const [ready, setReady] = useState(false);
  const request = useRef<AbortController | null>(null);
  const media = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const container = useRef<HTMLDetailsElement>(null);
  const point = chosen && screeningPoint(p, chosen);

  function stop() {
    request.current?.abort();
    request.current = null;
    media.current?.pause();
  }
  function clear() {
    stop();
    show(undefined);
    choose(undefined);
    wait(false);
    warn("");
    setReady(false);
  }
  useLayoutEffect(() => {
    const pause = (event?: Event) => {
      if (!(event instanceof CustomEvent && event.detail === media.current))
        media.current?.pause();
    };
    const leave = () => {
      if (document.hidden) pause();
    };
    document.addEventListener("heirloom:pause", pause);
    document.addEventListener("visibilitychange", leave);
    window.addEventListener("pagehide", clear);
    return () => {
      stop();
      document.removeEventListener("heirloom:pause", pause);
      document.removeEventListener("visibilitychange", leave);
      window.removeEventListener("pagehide", clear);
    };
  }, []);

  async function inspect(
    action: { file: File } | { select: ScreeningMark } | { trial: Trial },
  ) {
    stop();
    if ("file" in action) clear();
    if ("select" in action) {
      choose(undefined);
      setReady(false);
    }
    const abort = new AbortController();
    request.current = abort;
    wait(true);
    warn("");
    let message = unavailable;
    try {
      let text = "";
      if ("file" in action) {
        message = invalidResponse;
        if (action.file.size > responseLimit || !action.file.size)
          throw Error();
        text = await action.file.text();
        if (abort.signal.aborted) return;
      }
      message = unavailable;
      const copy = await inspectScreeningCopy({
        data: { projectId: p.id },
        signal: abort.signal,
      });
      if (abort.signal.aborted || !container.current?.open) return;
      if (
        !matchesScreeningCopy(p, copy) ||
        sessionStorage.getItem(recoveryKey(p)) !== null
      )
        throw Error();
      if ("file" in action) {
        try {
          show({ copy, result: readScreeningResponse(text, copy) });
        } catch (err) {
          message = err instanceof Error ? err.message : invalidResponse;
          throw err;
        }
        return;
      }
      if (
        !review ||
        review.copy.sha256 !== copy.sha256 ||
        review.copy.seconds !== copy.seconds
      )
        throw Error();
      document.dispatchEvent(new Event("heirloom:pause"));
      if ("select" in action) choose(action.select);
      else if (point && ready && point.trial) apply(point, action.trial);
    } catch {
      if (abort.signal.aborted) return;
      clear();
      warn(message);
    } finally {
      if (request.current === abort) {
        request.current = null;
        wait(false);
      }
    }
  }

  const result = review?.result;
  return (
    <details
      className="returnedMarks"
      ref={container}
      onToggle={(e) => {
        if (e.target === e.currentTarget && !e.currentTarget.open) clear();
      }}
    >
      <summary>Respuesta familiar</summary>
      <section className="stack" aria-label="Respuesta familiar">
        <p>
          Elige el archivo JSON de la versión {p.revision}. Las marcas solo se
          leen aquí y se borran al cerrar esta sección.
        </p>
        <label className="responsePicker btn">
          Abrir respuesta
          <input
            type="file"
            ref={input}
            accept=".json,application/json"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (file) void inspect({ file });
            }}
          />
        </label>
        {pending && (
          <small role="status">Comprobando la copia de la película…</small>
        )}
        {error && <p role="alert">{error}</p>}
        {result && (
          <>
            <strong role="status">
              {result.preference === "this"
                ? "Prefiere esta versión"
                : result.preference === "other"
                  ? "Prefiere otra versión"
                  : result.marks.length
                    ? "No indicó preferencia entre versiones"
                    : "Respuesta retirada"}
            </strong>
            {result.marks.length === 0 ? (
              <p>
                {result.preference
                  ? "Sin momentos marcados."
                  : "Si reemplaza una respuesta anterior, deja de usar sus marcas. Los cambios que ya guardaste siguen en tus versiones."}
              </p>
            ) : (
              <>
                <p>
                  Elige una marca para ver la imagen en pausa. Las sugerencias
                  no modifican tu película.
                </p>
                <div className="marksLayout">
                  <ol aria-label="Momentos de la respuesta">
                    {result.marks.map((item, i) => (
                      <li key={item.seconds}>
                        <button
                          type="button"
                          aria-pressed={chosen === item}
                          disabled={pending}
                          onClick={() => void inspect({ select: item })}
                        >
                          {item.choice === "keep" ? "Conservar" : "Saltar"} ·{" "}
                          {timecode(
                            Math.min(
                              screeningFrame(item.seconds),
                              review.copy.frames - 1,
                            ),
                          )}
                          {result.marks.length > 1 && (
                            <span
                              className="markOrdinal"
                              aria-label={"Marca " + (i + 1)}
                            >
                              {" "}
                              {i + 1}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ol>
                  {point && (
                    <div className="stack">
                      <strong>
                        Toma {point.index + 1} · {timecode(point.frame)}
                      </strong>
                      <video
                        ref={media}
                        controls
                        playsInline
                        preload="metadata"
                        aria-label="Copia que vio tu familia"
                        src={
                          "/api/media/" +
                          p.id +
                          "/" +
                          review.copy.movieId +
                          "?view=1"
                        }
                        onLoadedMetadata={(e) => {
                          e.currentTarget.pause();
                          e.currentTarget.currentTime =
                            (point.frame + 0.25) / 30;
                        }}
                        onSeeked={() => setReady(true)}
                        onError={() => {
                          clear();
                          warn(unavailable);
                        }}
                        onPlay={(e) => {
                          document.dispatchEvent(
                            new CustomEvent("heirloom:pause", {
                              detail: e.currentTarget,
                            }),
                          );
                        }}
                      />
                      {point.trial && (
                        <>
                          <p>
                            Quien respondió quiere conservar este momento. Tú
                            decides qué imagen mostrar. Puedes comparar la foto
                            con la grabación original durante{" "}
                            {(
                              (point.trial.range.end -
                                point.trial.range.start) /
                              30
                            ).toLocaleString("es-ES", {
                              maximumFractionDigits: 2,
                            })}{" "}
                            s. Se mantiene la voz.
                          </p>
                          <button
                            type="button"
                            disabled={pending || !ready}
                            onClick={() =>
                              point.trial &&
                              void inspect({ trial: point.trial })
                            }
                          >
                            Probar sin la foto
                          </button>
                          <small>
                            Solo cambia el borrador. Puedes deshacerlo.
                          </small>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}
        {(pending || result || error) && (
          <div className="actions">
            <button
              type="button"
              onClick={() => {
                clear();
                input.current?.focus();
              }}
            >
              Cerrar respuesta
            </button>
          </div>
        )}
      </section>
    </details>
  );
}
