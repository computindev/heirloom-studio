import { useState } from "react";
import type { Sequence } from "./arrange";
import { indexTimeline } from "./comparison";
import { passageRun, setMusicPassage } from "./mix";
import { timecode } from "./trim";

export function MusicPassage({
  acts,
  at,
  cursor,
  apply,
  audition,
}: {
  acts: Sequence;
  at: number;
  cursor: () => number;
  apply: (next: Sequence, at: number) => void;
  audition: (frame: number) => void;
}) {
  const timeline = indexTimeline(acts.flat());
  const { first, last } = passageRun(acts.flat(), at);
  const start = timeline.shots[first],
    end = timeline.shots[last];
  const [mark, setMark] = useState<number>();
  const [error, setError] = useState("");
  const active = start.cut.musicPause;
  const shots = timeline.shots.slice(first, last + 1);
  const allOff = shots.every((s) => s.cut.muteMusic);
  const someOff = !allOff && shots.some((s) => s.cut.muteMusic);
  const inside =
    active &&
    active.outFrame > start.cut.inFrame &&
    active.inFrame < end.cut.outFrame;
  const audibleChange =
    inside &&
    shots.some(
      ({ cut }) =>
        !cut.muteMusic &&
        active.outFrame > cut.inFrame &&
        active.inFrame < cut.outFrame,
    );
  const toSource = (movie: number) => start.cut.inFrame + movie - start.start;
  const toMovie = (source: number) => start.start + source - start.cut.inFrame;
  function here() {
    document.dispatchEvent(new Event("heirloom:pause"));
    return Math.max(start.start, Math.min(end.end - 1, cursor()));
  }
  function finish() {
    if (mark === undefined) return;
    const out = here() + 1;
    if (out <= mark) {
      setError(
        "Sitúa el cursor en el último fotograma del fragmento, después del inicio.",
      );
      return;
    }
    apply(
      setMusicPassage(acts, at, {
        inFrame: toSource(mark),
        outFrame: toSource(out),
      }),
      at,
    );
    setMark(undefined);
    setError("");
  }
  return (
    <details className="mixControl">
      <summary>Pausar la música en un fragmento</summary>
      {allOff ? (
        <small>
          Toda la grabación está sin música en este tramo. Actívala en la pista
          de tomas para elegir una pausa más corta.
        </small>
      ) : (
        <>
          {someOff && (
            <small>
              Hay tomas sin música en este tramo. La pausa solo cambia las que
              tienen música.
            </small>
          )}
          <small>
            Busca el primer fotograma en el monitor y marca el inicio. Después,
            busca el último fotograma que quieras dejar sin música.
          </small>
          <div className="actions">
            <button
              type="button"
              onClick={() => {
                setMark(here());
                setError("");
              }}
            >
              Marcar inicio
            </button>
            {mark !== undefined && (
              <button type="button" onClick={finish}>
                Pausar hasta aquí
              </button>
            )}
          </div>
          {mark !== undefined && (
            <small>Inicio en la película · {timecode(mark)}</small>
          )}
          {error && <small role="alert">{error}</small>}
        </>
      )}
      {active && (
        <>
          <small>
            Pausa en la grabación · {timecode(active.inFrame)} –{" "}
            {timecode(active.outFrame - 1)} · último fotograma incluido
          </small>
          {!inside ? (
            <small>La pausa queda fuera del recorte actual.</small>
          ) : (
            !audibleChange && (
              <small>
                La pausa guardada volverá a aplicarse si activas la música en
                esas tomas.
              </small>
            )
          )}
          <div className="actions">
            {audibleChange && (
              <button
                type="button"
                onClick={() =>
                  audition(Math.max(start.start, toMovie(active.inFrame) - 30))
                }
              >
                Escuchar la pausa con contexto
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMark(undefined);
                setError("");
                apply(setMusicPassage(acts, at), at);
              }}
            >
              Quitar pausa del fragmento
            </button>
          </div>
        </>
      )}
    </details>
  );
}
