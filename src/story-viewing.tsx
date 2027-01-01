import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { captionLabel } from "./caption-language";
import { captionTimestamp } from "./captions";
import type { ChapterWorkspace } from "./server/functions/chapters.server";
import {
  prepareViewingCopy,
  reviewStoryTracks,
} from "./server/functions/chapters";

export function ViewingCopyPanel({
  story,
  count,
}: {
  story: ChapterWorkspace["story"];
  count: number;
}) {
  const target = {
    projectId: story.projectId,
    expectedVersion: story.version,
    count,
  };
  const [include, select] = useState<number[]>([]);
  const [consent, confirm] = useState(false);
  const review = useMutation({
    mutationFn: () => reviewStoryTracks({ data: target }),
    gcTime: 0,
    retry: false,
  });
  const captions = review.data?.ok ? review.data.value : null;
  const entries = story.chapters.slice(0, count);
  const save = useMutation({
    mutationFn: () =>
      prepareViewingCopy({
        data: {
          ...target,
          permanent: true,
          tracks: entries.map((_, i) => {
            const selected = include.includes(i) && captions?.[i];
            return selected
              ? {
                  generation: selected.generation,
                  captionSha256: selected.captionSha256,
                }
              : null;
          }),
        },
      }),
    retry: false,
    gcTime: 0,
    onSettled: () => {
      select([]);
      confirm(false);
      review.reset();
    },
  });
  const error = save.isError
    ? "No recibimos la confirmación. Revisa «Historias para otra casa» en tu biblioteca antes de repetir."
    : save.data && !save.data.ok
      ? save.data.error
      : null;
  const busy = review.isPending || save.isPending;
  return (
    <details className="portable">
      <summary>Crear una copia para ver en familia</summary>
      <section className="chapterGift" aria-label="Copia para ver en familia">
        <p>
          Prepara una carpeta que se abre sin conexión. Solo incluye las
          películas de la versión elegida, sus portadas, títulos, créditos y los
          subtítulos que marques. Conserva los originales y el proyecto por
          separado.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            confirm(false);
            select([]);
            save.reset();
            review.mutate();
          }}
        >
          {review.isPending ? "Comprobando las pistas…" : "Revisar subtítulos"}
        </button>
        {(review.isError || (review.data && !review.data.ok)) && (
          <p role="alert">
            No se pudieron abrir las pistas guardadas. Actualiza la historia o
            prepara la copia sin subtítulos.
          </p>
        )}
        {entries.map((entry, i) => {
          const saved = captions?.[i];
          return (
            <div className="details" key={entry.projectId}>
              <p>
                {i + 1}. {entry.title}
              </p>
              <small>
                Versión {entry.revision}
                {entry.credit && " · " + entry.credit}
              </small>
              {captions && !saved && <small>Sin pista local guardada</small>}
              {saved && (
                <>
                  <small>
                    {captionLabel(saved.track.language)} ·{" "}
                    {saved.track.cues.length === 1
                      ? "1 frase"
                      : saved.track.cues.length + " frases"}
                  </small>
                  <ol
                    tabIndex={0}
                    aria-label={"Subtítulos del capítulo " + (i + 1)}
                  >
                    {saved.track.cues.map((cue) => (
                      <li key={cue.inFrame}>
                        <small>
                          {captionTimestamp(cue.inFrame)} –{" "}
                          {captionTimestamp(cue.outFrame)}
                        </small>
                        {cue.text}
                      </li>
                    ))}
                  </ol>
                  <label className="consent">
                    <input
                      type="checkbox"
                      checked={include.includes(i)}
                      disabled={busy}
                      onChange={(e) => {
                        select(
                          e.target.checked
                            ? [...include, i]
                            : include.filter((n) => n !== i),
                        );
                        confirm(false);
                      }}
                    />
                    Incluir subtítulos del capítulo {i + 1}
                  </label>
                </>
              )}
            </div>
          );
        })}
        <label className="consent">
          <input
            type="checkbox"
            checked={consent}
            disabled={busy}
            onChange={(e) => {
              confirm(e.target.checked);
              save.reset();
            }}
          />
          Entiendo que esta copia es permanente y se guarda sin cifrar. Quien la
          reciba podrá conservarla y compartirla. No podré retirarla.
        </label>
        <button
          type="button"
          disabled={!consent || busy}
          onClick={() => save.mutate()}
        >
          {save.isPending
            ? "Preparando la carpeta…"
            : count === 1
              ? "Preparar 1 capítulo"
              : "Preparar " + count + " capítulos"}
        </button>
        {error && <p role="alert">{error}</p>}
        {save.data?.ok && (
          <div role="status" className="receipt">
            <strong>Lista para ver sin conexión</strong>
            <code>{save.data.value.folder}</code>
            Comparte solo esta carpeta. Abre Ver.html con un navegador o
            reproduce los archivos MP4 en orden.
          </div>
        )}
      </section>
    </details>
  );
}
