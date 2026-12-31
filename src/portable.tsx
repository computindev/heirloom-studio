import { useMutation } from "@tanstack/react-query";
import { Archive, Check, Copy } from "lucide-react";
import { useState } from "react";
import { backupFilm } from "./server/functions/backup";
import type { Project } from "./schemas/commands";
import "./portable.css";

export function Portable({ p }: { p: Project }) {
  const [originals, includeSources] = useState(false);
  const [transcripts, includeSpeech] = useState(false);
  const [copied, setCopied] = useState(false);
  const action = useMutation({
    mutationFn: () =>
      backupFilm({
        data: {
          projectId: p.id,
          revision: p.revision,
          outputId: p.output!.id,
          originals,
          transcripts,
        },
      }),
    retry: false,
  });
  const { data, isPending } = action;
  const ready =
    p.output?.revision === p.revision && p.run.status === "succeeded";
  return (
    <details className="portable">
      <summary>Guardar una copia privada</summary>
      {ready ? (
        <section aria-label="Copia privada">
          <small>
            Incluye las películas, el montaje y todo el material de edición,
            incluso voces y tomas que no aparecen en la película. La carpeta se
            guarda sin cifrar en este equipo.
          </small>
          <fieldset
            disabled={isPending}
            onChange={() => {
              action.reset();
              setCopied(false);
            }}
          >
            <label className="consent">
              <input
                type="checkbox"
                checked={originals}
                disabled={p.archive?.originals === false}
                onChange={(e) => includeSources(e.target.checked)}
              />
              Incluir los archivos importados
            </label>
            {p.archive?.originals === false && (
              <small>Esta recuperación solo tiene las copias de edición.</small>
            )}
            <label className="consent">
              <input
                type="checkbox"
                checked={transcripts}
                onChange={(e) => includeSpeech(e.target.checked)}
              />
              Incluir subtítulos y transcripciones completas de los clips que se
              escuchan en alguna versión
            </label>
          </fieldset>
          {data && "path" in data ? (
            <div className="receipt">
              <strong role="status">
                <Check aria-hidden="true" /> Copia verificada
              </strong>
              <small>
                {data.revisions === 1
                  ? "1 versión"
                  : data.revisions + " versiones"}{" "}
                · {data.files} archivos comprobados
              </small>
              <code>{data.path}</code>
              {typeof navigator !== "undefined" && navigator.clipboard && (
                <button
                  onClick={async (e) => {
                    const button = e.currentTarget;
                    try {
                      await navigator.clipboard.writeText(data.path);
                      setCopied(true);
                    } catch {
                      const code = button.parentElement?.querySelector("code");
                      if (code) {
                        const selection = window.getSelection();
                        selection?.selectAllChildren(code);
                      }
                    }
                  }}
                >
                  <Copy aria-hidden="true" />
                  {copied ? "Ruta copiada" : "Copiar ruta"}
                </button>
              )}
              <small>
                Lleva la carpeta completa a un disco privado. Abre RECUPERAR.txt
                para volver a editarla.
              </small>
            </div>
          ) : (
            <button disabled={isPending} onClick={() => action.mutate()}>
              <Archive aria-hidden="true" />
              {isPending
                ? "Guardando y verificando…"
                : "Crear copia en este equipo"}
            </button>
          )}
          {isPending && (
            <small role="status">
              Mantén abierta esta ventana hasta que termine la verificación.
            </small>
          )}
          {data && "error" in data && <p role="alert">{data.error}</p>}
          {action.isError && (
            <p role="alert">
              Se interrumpió la conexión. Comprueba la carpeta de copias antes
              de repetir.
            </p>
          )}
          <small>Para compartir solo la película, descarga el MP4.</small>
        </section>
      ) : (
        <small>
          Termina de exportar la versión actual para guardar una copia.
        </small>
      )}
    </details>
  );
}
