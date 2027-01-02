import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { notifyPrivatePairs, usePrivatePairs } from "./private-pairs";
import { recordingBreakFrames } from "./library-finder-contract";
import type {
  FinderInput,
  FinderResult,
  YearPhraseMatch,
} from "./library-finder-contract";
import { screenTwoRecordings } from "./server/functions/finder";

type Marked = YearPhraseMatch & { yearReview: string };
type Props = {
  input: FinderInput;
  result: FinderResult;
  active: boolean;
  onReview: () => void;
  onUnavailable: () => void;
};
export function TwoRecordings({
  input,
  result,
  active,
  onReview,
  onUnavailable,
}: Props) {
  const marked = result.matches.filter(
    (m): m is Marked =>
      "documentedYear" in m &&
      !!m.yearReview &&
      m.reasons.includes("ownerVoice"),
  );
  const choices = marked.filter((m) => m.canJoinMovie);
  const missing = marked.filter((m) => !m.canJoinMovie);
  const unverified = missing.length ? (
    <p>
      Falta la verificación de origen para{" "}
      {missing.map((m) => m.documentedYear).join(", ")}. Para escuchar esas
      grabaciones, recupera una copia verificada del proyecto o importa los
      originales en un proyecto nuevo y vuelve a marcar las frases.
    </p>
  ) : null;
  const [left, first] = useState(0);
  const [right, second] = useState(choices.length - 1);
  const [open, show] = useState(false);
  useEffect(() => {
    if (!active) show(false);
  }, [active]);
  if (choices.length < 2)
    return (
      unverified ?? (
        <p>
          Para reunir dos años en un vídeo, marca los dos fragmentos en{" "}
          <strong>Clips → Recuerdos entre años</strong>. Así eliges dónde
          empieza y termina cada voz.
        </p>
      )
    );
  const a = choices[left],
    b = choices[right];
  if (!a || !b || a === b) return null;
  const viewing = open && active;
  return (
    <section className="twoRecordings" aria-label="Dos grabaciones, dos años">
      <strong>Dos grabaciones, dos años</strong>
      <p>
        Escucha los fragmentos que marcaste, con una pausa y un rótulo entre
        ellos. Son grabaciones distintas. Podrían ser voces diferentes.
      </p>
      {unverified}
      {choices.length > 2 && (
        <div className="actions">
          <label>
            Primer año
            <select
              value={left}
              onChange={(e) => {
                show(false);
                first(Number(e.target.value));
              }}
            >
              {choices.map(
                (c, i) =>
                  i < right && (
                    <option key={c.yearReview} value={i}>
                      {c.documentedYear}
                    </option>
                  ),
              )}
            </select>
          </label>
          <label>
            Segundo año
            <select
              value={right}
              onChange={(e) => {
                show(false);
                second(Number(e.target.value));
              }}
            >
              {choices.map(
                (c, i) =>
                  i > left && (
                    <option key={c.yearReview} value={i}>
                      {c.documentedYear}
                    </option>
                  ),
              )}
            </select>
          </label>
        </div>
      )}
      <button
        type="button"
        aria-expanded={viewing}
        onClick={() => {
          if (!viewing) onReview();
          show(!viewing);
        }}
      >
        {viewing
          ? "Cerrar película"
          : "Ver juntos · " + a.documentedYear + " y " + b.documentedYear}
      </button>
      {viewing && (
        <Screening
          key={a.yearReview + b.yearReview}
          first={a}
          second={b}
          clue={input}
          onUnavailable={onUnavailable}
        />
      )}
    </section>
  );
}

type ScreeningProps = {
  clue: FinderInput;
  first: Marked;
  second: Marked;
  onUnavailable: () => void;
};
function Screening({ first, second, clue, onUnavailable }: ScreeningProps) {
  const [selection] = useState(() => ({
    clue,
    first: first.yearReview,
    second: second.yearReview,
  }));
  const client = useQueryClient();
  const [movie, set] = useState<{
    url: string;
    prepared: string;
    receipt: string;
  }>();
  const [savedId, markKept] = useState("");
  const saved = usePrivatePairs();
  const kept = savedId && saved.data?.some((film) => film.id === savedId);
  const [error, fail] = useState("");
  const [trial, retry] = useState(0);
  const [checking, check] = useState(false);
  const [played, confirm] = useState(false);
  const [skipped, warnSkipped] = useState(false);
  const [title, titleFor] = useState(
    "Primera grabación · " + first.documentedYear,
  );
  const holder = useRef<HTMLVideoElement>(null);
  const pending = useRef<AbortController>(null);
  const unavailable = useRef(onUnavailable);
  useEffect(() => {
    unavailable.current = onUnavailable;
  }, [onUnavailable]);
  useEffect(() => {
    const controller = new AbortController(),
      { signal } = controller;
    let url = "";
    void screenTwoRecordings({ data: selection, signal })
      .then(async (response) => {
        if (signal.aborted) return;
        if (response.status === 409) return unavailable.current();
        const prepared = response.headers.get("X-Heirloom-Review");
        const receipt = response.headers.get("X-Heirloom-Pair");
        if (
          !receipt ||
          !response.ok ||
          response.headers.get("Content-Type") !== "video/mp4" ||
          !prepared
        )
          throw Error();
        const blob = await response.blob();
        if (signal.aborted) return;
        url = URL.createObjectURL(blob);
        set({ url, prepared, receipt });
      })
      .catch(() => {
        if (!signal.aborted)
          fail(
            "No se pudo preparar la película. Revisa el espacio y las copias de edición.",
          );
      });
    return () => {
      controller.abort();
      pending.current?.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [selection, trial]);

  useEffect(() => {
    const pause = () => holder.current?.pause();
    const hide = () => {
      if (document.hidden) pause();
    };
    document.addEventListener("visibilitychange", hide);
    document.addEventListener("heirloom:pause", pause);
    window.addEventListener("pagehide", pause);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      document.removeEventListener("heirloom:pause", pause);
      window.removeEventListener("pagehide", pause);
    };
  }, []);

  async function finish(action: "keep" | "download") {
    if (!movie || pending.current || !played) return;
    holder.current?.pause();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    check(true);
    fail("");
    try {
      const response = await screenTwoRecordings({
        data: {
          ...selection,
          prepared: movie.prepared,
          ...(action === "keep" ? { keep: movie.receipt } : {}),
        },
        signal,
      });
      if (signal.aborted) return;
      if (response.status === 409) return onUnavailable();
      if (response.status === 410) {
        confirm(false);
        markKept("");
        set(undefined);
        fail(
          "Caducó la vista previa. Vuelve a preparar y ver la película para guardarla.",
        );
        return;
      }
      if (action === "keep") {
        if (response.status !== 200) throw Error();
        const { id } = await response.json();
        notifyPrivatePairs();
        await client.invalidateQueries({ queryKey: ["privatePairs"] });
        if (!signal.aborted) markKept(id);
        return;
      }
      if (response.status !== 204) throw Error();
      const a = document.createElement("a");
      a.href = movie.url;
      a.download = "Dos-grabaciones.mp4";
      a.click();
    } catch {
      if (!signal.aborted)
        fail(
          action === "keep"
            ? "No se pudo guardar la película. Comprueba el espacio del Mac y vuelve a intentarlo."
            : "No se pudo comprobar la selección para descargarla. Inténtalo de nuevo.",
        );
    } finally {
      if (!signal.aborted) check(false);
      pending.current = null;
    }
  }

  if (!movie)
    return error ? (
      <div>
        <p role="alert">{error}</p>
        <button
          type="button"
          onClick={() => {
            fail("");
            warnSkipped(false);
            titleFor("Primera grabación · " + first.documentedYear);
            retry(trial + 1);
          }}
        >
          Reintentar película
        </button>
      </div>
    ) : (
      <p role="status">
        Comprobando las dos grabaciones y preparando el vídeo en este equipo…
      </p>
    );
  return (
    <>
      <video
        ref={holder}
        controls
        controlsList="nodownload noremoteplayback"
        disableRemotePlayback
        disablePictureInPicture
        playsInline
        preload="metadata"
        src={movie.url}
        aria-label={
          "Grabaciones de " +
          first.documentedYear +
          " y " +
          second.documentedYear
        }
        onPlay={(e) => {
          if (document.hidden) e.currentTarget.pause();
        }}
        onTimeUpdate={(e) => {
          const frame = e.currentTarget.currentTime * 30;
          const split = first.outFrame - first.inFrame;
          titleFor(
            frame < split
              ? "Primera grabación · " + first.documentedYear
              : frame < split + recordingBreakFrames
                ? "Pausa · Otra grabación"
                : "Segunda grabación · " + second.documentedYear,
          );
        }}
        onEnded={(e) => {
          const media = e.currentTarget;
          // Scrubbing to the last frame doesn't review the two voices.
          // Play/Pause and replay can form adjacent ranges on mobile.
          let through = 0;
          for (let i = 0; i < media.played.length; i++) {
            if (media.played.start(i) > through + 1 / 30) break;
            through = media.played.end(i);
          }
          if (through >= media.duration - 1 / 30) confirm(true);
          else warnSkipped(true);
        }}
        onError={() => {
          holder.current?.pause();
          confirm(false);
          set(undefined);
          fail("No se ha podido reproducir la película en este navegador.");
        }}
      />
      <strong aria-live="polite">{title}</strong>
      <p>
        La vista previa ya contiene el vídeo en este navegador. El MP4 conserva
        lo que se ve y se oye. Las fechas del cuaderno quedan fuera. No podrás
        retirar una copia que ya hayas compartido.
      </p>
      {played ? (
        <>
          <p>
            Esta copia contiene lo que se dice en ambos fragmentos. Queda
            privada en este Mac aunque cambies las marcas después. Guardarla no
            da acceso a la TV.
          </p>
          {kept ? (
            <p role="status">
              Guardada en{" "}
              <a href="#peliculas-privadas">Películas privadas en este Mac</a>.
            </p>
          ) : (
            <button
              type="button"
              disabled={checking}
              onClick={() => void finish("keep")}
            >
              Guardar estos fragmentos en este Mac
            </button>
          )}
          <button
            type="button"
            onClick={() => void finish("download")}
            disabled={checking}
          >
            {checking
              ? "Comprobando selección…"
              : "Descargar estos fragmentos · MP4"}
          </button>
        </>
      ) : (
        <small>
          {skipped
            ? "Quedó una parte sin ver. Vuelve a reproducir la película completa para guardarla o descargarla."
            : "Reproduce la película completa antes de guardarla o descargarla."}
        </small>
      )}
      {skipped && !played && (
        <button
          type="button"
          onClick={() => {
            const player = holder.current;
            if (!player) return;
            player.currentTime = 0;
            fail("");
            void player
              .play()
              .then(() => warnSkipped(false))
              .catch(() =>
                fail("Pulsa reproducir en el vídeo para volver al principio."),
              );
          }}
        >
          Volver a ver desde el principio
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
