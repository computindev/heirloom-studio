import { useEffect, useRef, useState } from "react";
import type { Project } from "./schemas/commands";
import type { VoiceMark, YearNote } from "./server/editorial/years";
import { privatePhraseFile } from "./server/functions/phrase-transfer";
import type { PhraseRequest } from "./server/functions/phrase-transfer.server";
import { announceNotebookChange } from "./notebook-notifications";
import { previewClock } from "./clip-search";
import { phraseClip } from "./voice-mark";
import { isConfirmedNote } from "./year-date";

type Props = {
  project: Project;
  marks: readonly VoiceMark[];
  entries: readonly YearNote[];
  refresh: () => Promise<unknown>;
};

type Review = Extract<
  Awaited<ReturnType<typeof privatePhraseFile>>,
  { ok: true }
>["value"];
function PhraseFiles({ project, marks, entries, refresh }: Props) {
  const [selection, select] = useState<string[]>([]);
  const [pending, setPending] = useState<{
    request: PhraseRequest;
    result: Review;
  }>();
  const [consent, confirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const [error, warn] = useState("");
  const [notice, report] = useState("");
  useEffect(() => () => request.current?.abort(), []);
  const choices = marks.flatMap((mark) => {
    const match = phraseClip(project, mark);
    const note = entries.find((n) => n.sourceHash === mark.sourceHash);
    return match && note && isConfirmedNote(note)
      ? [{ ...mark, year: note.year, number: match.number }]
      : [];
  });
  function reset() {
    setPending(undefined);
    confirm(false);
    warn("");
    report("");
  }
  async function run(data: PhraseRequest | File) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    warn("");
    report("");
    try {
      const input: PhraseRequest =
        data instanceof File
          ? { projectId: project.id, json: await data.text() }
          : data;
      controller.signal.throwIfAborted();
      const response = await privatePhraseFile({
        data: input,
        signal: controller.signal,
      });
      controller.signal.throwIfAborted();
      if (!response.ok) {
        reset();
        warn(response.error);
        return;
      }
      const result = response.value;
      if (!input.approval) {
        setPending({ request: input, result });
        confirm(false);
        return;
      }
      reset();
      select([]);
      if (result.file) {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(
          new Blob([result.file], { type: "application/json" }),
        );
        link.download = "heirloom-frases-privadas.json";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        report("Copia de frases descargada.");
      } else if (result.added !== null) {
        announceNotebookChange();
        report(
          result.added === 1
            ? "1 frase recuperada."
            : result.added
              ? result.added + " frases recuperadas."
              : "Estas frases ya estaban guardadas.",
        );
        await refresh();
      }
    } catch {
      if (!controller.signal.aborted) {
        reset();
        warn(
          "No se pudo completar la operación. Comprueba el archivo y la conexión con el estudio.",
        );
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const restoring = pending && "json" in pending.request;
  return (
    <div className="phraseFiles">
      {pending ? (
        <>
          <h4>{restoring ? "Frases del archivo" : "Frases de la copia"}</h4>
          {restoring && (
            <p>
              Recuperar en <strong>{pending.result.projectName}</strong> ·{" "}
              {project.id.slice(0, 8)}
            </p>
          )}
          {pending.result.needsTranscripts && (
            <p>
              Para recuperar una frase de un clip transcrito, su sonido debe
              escucharse en alguna versión de la copia del proyecto. Al crear
              esa copia, incluye los subtítulos y transcripciones. Se guardará
              la transcripción completa de cada clip que se escuche.
            </p>
          )}
          <ul>
            {pending.result.rows.map((row) => (
              <li key={row.sourceHash}>
                <strong>{row.words}</strong>
                <small>
                  Clip {row.number} · {row.year} ·{" "}
                  {previewClock(row.inFrame, row.outFrame)}
                  {row.exists && " · Ya guardada"}
                </small>
              </li>
            ))}
          </ul>
          <label className="consent">
            <input
              type="checkbox"
              checked={consent}
              disabled={busy}
              onChange={(e) => confirm(e.target.checked)}
            />
            {restoring
              ? "Guardar estas frases en las notas privadas de este proyecto."
              : "Crear un archivo sin cifrar. Quien lo abra podrá leer estas palabras."}
          </label>
          <div className="actions">
            <button
              className="primary"
              disabled={!consent || busy}
              onClick={() =>
                void run({
                  ...pending.request,
                  approval: { review: pending.result.review, consent: true },
                })
              }
            >
              {restoring ? "Recuperar frases" : "Descargar frases"}
            </button>
            <button disabled={busy} onClick={reset}>
              Volver
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            Guarda por separado las palabras que marcaste. Al recuperarlas
            necesitarás el mismo proyecto, sus grabaciones y las notas con los
            años confirmados.
          </p>
          {choices.length > 0 && (
            <>
              <fieldset>
                <legend>Frases para copiar</legend>
                {choices.map((row) => (
                  <label className="consent" key={row.sourceHash}>
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={selection.includes(row.sourceHash)}
                      onChange={(e) =>
                        select(
                          e.target.checked
                            ? [...selection, row.sourceHash]
                            : selection.filter((h) => h !== row.sourceHash),
                        )
                      }
                    />
                    <span>
                      <strong>{row.words}</strong>
                      <small>
                        Clip {row.number} · {row.year} ·{" "}
                        {previewClock(row.inFrame, row.outFrame)}
                      </small>
                    </span>
                  </label>
                ))}
              </fieldset>
              <button
                disabled={busy || !selection.length}
                onClick={() => void run({ projectId: project.id, selection })}
              >
                Revisar copia
              </button>
            </>
          )}
          <label className="btn yearImport">
            Abrir archivo de frases
            <input
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                reset();
                if (file.size > 1024 * 1024)
                  return warn("El archivo de frases supera 1 MB.");
                void run(file);
              }}
            />
          </label>
        </>
      )}
      {busy && !notice && !error && (
        <small role="status">Comprobando las grabaciones…</small>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

export function PhraseTransfer(props: Props) {
  const [open, toggle] = useState(false);
  return (
    <details
      className="yearPrivacy"
      onToggle={(e) => toggle(e.currentTarget.open)}
    >
      <summary>Copiar o recuperar frases marcadas</summary>
      {open && <PhraseFiles {...props} />}
    </details>
  );
}
