import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Check, Copy } from "lucide-react";
import { useState } from "react";
import {
  backupFilm,
  checkBackup,
  inspectBackup,
  listBackups,
  openBackup,
} from "./server/functions/backup";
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
  const status = useQuery({
    queryKey: ["backup-progress", p.id, action.submittedAt],
    queryFn: () => checkBackup({ data: p.id }),
    enabled: isPending,
    refetchInterval: isPending ? 1200 : false,
    retry: false,
    gcTime: 0,
  });
  const counter = isPending && status.data;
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
          {counter && (
            <div>
              <small>
                {counter.stage} · {counter.completed} de {counter.total}
              </small>
              <progress
                aria-label={counter.stage}
                value={counter.completed}
                max={counter.total}
              />
            </div>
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

export function RecoverCopy() {
  const [opened, setOpen] = useState(false);
  return (
    <details
      className="portable recover"
      onToggle={(e) => {
        if (e.currentTarget.open) setOpen(true);
      }}
    >
      <summary>Recuperar una copia</summary>
      {opened && <RecoveryPanel />}
    </details>
  );
}

function RecoveryPanel() {
  const client = useQueryClient();
  const [folder, choose] = useState("");
  const list = useQuery({
    queryKey: ["private-backups"],
    queryFn: () => listBackups(),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const selected = useQuery({
    queryKey: ["private-backup", folder],
    queryFn: () => inspectBackup({ data: folder }),
    enabled: !!folder,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const recover = useMutation({
    mutationFn: ({ folder, digest }: { folder: string; digest: string }) =>
      openBackup({ data: { folder, digest } }),
    retry: false,
    onSuccess(data) {
      if ("projectId" in data)
        void client.invalidateQueries({ queryKey: ["library"] });
    },
  });
  const info = selected.data;
  const restored =
    recover.data && "projectId" in recover.data && recover.data.projectId;
  return (
    <section aria-label="Recuperación local">
      <small>
        Vuelve a editar en este equipo. La recuperación verifica los archivos y
        crea un proyecto independiente, con los servicios externos desactivados.
      </small>
      {list.data && (
        <p>
          Copia la carpeta completa del respaldo dentro de{" "}
          <code>{list.data.path}</code>
        </p>
      )}
      <div className="actions">
        {list.data?.folders.length ? (
          <label>
            Copia guardada
            <select
              value={folder}
              disabled={recover.isPending}
              onChange={(e) => {
                recover.reset();
                choose(e.target.value);
              }}
            >
              <option value="">Elige una copia</option>
              {list.data.folders.map((name) => (
                <option value={name} key={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <small role="status">
            {list.isFetching
              ? "Buscando copias…"
              : list.isError
                ? "No se pudo abrir la carpeta de copias. Comprueba si el disco está conectado."
                : "Aún no hay copias en esta carpeta."}
          </small>
        )}
        <button
          disabled={list.isFetching || recover.isPending}
          onClick={() => {
            choose("");
            recover.reset();
            void list.refetch();
          }}
        >
          Actualizar lista
        </button>
      </div>
      {selected.isFetching && <small role="status">Leyendo el índice…</small>}
      {selected.isError && (
        <p role="alert">
          No se pudo leer el índice de esta copia. Comprueba que se copió la
          carpeta completa.
        </p>
      )}
      {info && info.folder === folder && (
        <div className="receipt">
          <strong>
            {info.name} · Versión {info.revision}
          </strong>
          <small>
            {info.revisions === 1 ? "1 versión" : info.revisions + " versiones"}{" "}
            ·{" "}
            {info.originals
              ? info.originals + " archivos importados"
              : "Solo copias de edición"}
            {info.transcripts
              ? " · Puede incluir transcripciones privadas"
              : ""}
          </small>
          {restored ? (
            <>
              <p role="status">
                Copia recuperada. El proyecto anterior sigue intacto.
              </p>
              <a
                className="btn primary"
                href={"/projects/" + restored + "/preview"}
              >
                Ver película recuperada
              </a>
            </>
          ) : (
            <button
              disabled={recover.isPending}
              onClick={() => recover.mutate({ folder, digest: info.digest })}
            >
              {recover.isPending
                ? "Verificando y recuperando…"
                : "Recuperar como proyecto nuevo"}
            </button>
          )}
          {recover.isPending && (
            <small role="status">
              Mantén abierto el estudio y deja conectado el disco.
            </small>
          )}
          {recover.data && "error" in recover.data && (
            <p role="alert">{recover.data.error}</p>
          )}
          {recover.isError && (
            <p role="alert">
              Se interrumpió la conexión. Revisa Mis proyectos antes de volver a
              intentarlo.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
