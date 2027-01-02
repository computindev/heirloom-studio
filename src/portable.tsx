import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  backupFilm,
  backupStory,
  checkBackup,
  inspectBackup,
  inspectBackupNotes,
  listBackups,
  openBackup,
} from "./server/functions/backup";
import type { BackupProgress } from "./backup-progress";
import type { Project } from "./schemas/commands";
import { editionLabel } from "./export-state";
import "./portable.css";

const noteCount = (n: number) =>
  n === 1 ? "1 nota privada" : n + " notas privadas";

function photoAccountSummary({
  active,
  withdrawn,
}: {
  active: number;
  withdrawn: number;
}) {
  return [
    active === 1
      ? "1 relato privado de foto"
      : active + " relatos privados de fotos",
    ...(withdrawn
      ? [withdrawn === 1 ? "1 retirada" : withdrawn + " retiradas"]
      : []),
  ].join(" · ");
}

export function Portable({ p }: { p: Project }) {
  const [originals, includeSources] = useState(false);
  const [transcripts, includeSpeech] = useState(false);
  const [copied, setCopied] = useState(false);
  const [scope, chooseScope] = useState<"history" | "edition">("history");
  const ready =
    p.output?.revision === p.revision && p.run.status === "succeeded";
  const lastVerified =
    (p.run.status === "failed" || p.run.status === "cancelled") &&
    p.output?.receipt?.final.passed
      ? {
          scope,
          runId: p.run.id,
          liveRevision: p.revision,
          outputRevision: p.output.revision,
          outputId: p.output.id,
          sha256: p.output.receipt.final.sha256,
        }
      : undefined;
  const edition = p.output && editionLabel(p.output.revision, p.output.id);
  const [opened, setOpened] = useState(false);
  const panel = useRef<HTMLDetailsElement>(null);
  // When the preview stacks, keep the action the owner is using in view.
  // Ignore height-only changes (browser bars and software keyboards).
  useEffect(() => {
    const box = panel.current;
    if (!opened || !box) return;
    // At the bottom of a preview the disclosure can be the last visible row.
    // Reveal the first choice without moving keyboard focus or scrolling
    // again when an optional backup status arrives.
    const option = box.querySelector("section input, section button");
    if (option && option.getBoundingClientRect().bottom > window.innerHeight)
      box.querySelector("summary")?.scrollIntoView({ block: "start" });
    let width = window.innerWidth;
    function followFocus() {
      if (width === window.innerWidth) return;
      width = window.innerWidth;
      const target = document.activeElement;
      if (!box?.open || !target || !box.contains(target)) return;
      target.scrollIntoView({
        block: target.tagName === "SUMMARY" ? "start" : "nearest",
      });
    }
    window.addEventListener("resize", followFocus);
    return () => window.removeEventListener("resize", followFocus);
  }, [opened]);
  const [approvedRevision, includeNotes] = useState<number>();
  const [accountsRevision, includeAccounts] = useState<number>();
  const [familyRevision, includeFamily] = useState<number>();
  const notebook = useQuery({
    queryKey: ["backup-notes", p.id, p.revision],
    queryFn: () => inspectBackupNotes({ data: p.id }),
    enabled: ready && opened,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const available = notebook.data;
  const consent = !!available?.count && available.revision === approvedRevision;
  const accountsConsent =
    !!available?.photoAccounts && available.revision === accountsRevision;
  const familyConsent =
    !!available?.contributions && available.revision === familyRevision;
  const action = useMutation({
    mutationFn: () =>
      backupFilm({
        data: lastVerified
          ? { projectId: p.id, lastVerified }
          : {
              projectId: p.id,
              revision: p.revision,
              outputId: p.output!.id,
              originals,
              transcripts,
              ...(consent ? { notesRevision: approvedRevision } : {}),
              ...(familyConsent ? { familyRevision } : {}),
              ...(accountsConsent ? { accountsRevision } : {}),
            },
      }),
    retry: false,
    onSettled() {
      includeNotes(undefined);
      includeFamily(undefined);
      includeAccounts(undefined);
    },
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
  const counter =
    isPending && status.data?.kind === "project" && status.data.items;
  return (
    <details
      ref={panel}
      className="portable"
      onToggle={(e) => {
        setOpened(e.currentTarget.open);
        if (!e.currentTarget.open) {
          includeNotes(undefined);
          includeFamily(undefined);
          includeAccounts(undefined);
        }
      }}
    >
      <summary>Guardar una copia privada</summary>
      {ready || lastVerified ? (
        <section aria-label="Copia privada">
          {lastVerified ? (
            <>
              <p>
                Última película verificada · {edition}. Se omiten los cambios
                del intento interrumpido.
              </p>
              <small>
                Esta es la película A del proyecto, incluso si estás viendo B en
                la comparación u otra película en Capítulos.
              </small>
              <fieldset
                disabled={isPending}
                onChange={() => {
                  action.reset();
                  setCopied(false);
                }}
              >
                <legend>Qué quieres guardar</legend>
                <label className="consent">
                  <input
                    type="radio"
                    name={"rescue-" + p.id}
                    aria-describedby={"backup-history-" + p.id}
                    checked={scope === "history"}
                    onChange={() => chooseScope("history")}
                  />
                  Con el historial de ediciones
                </label>
                <small id={"backup-history-" + p.id}>
                  Incluye los montajes y las exportaciones guardados hasta esta
                  versión. Se necesitan sus películas y sus materiales de
                  edición.
                </small>
                <label className="consent">
                  <input
                    type="radio"
                    name={"rescue-" + p.id}
                    aria-describedby={"backup-edition-" + p.id}
                    checked={scope === "edition"}
                    onChange={() => chooseScope("edition")}
                  />
                  Solo esta exportación y su montaje
                </label>
                <small id={"backup-edition-" + p.id}>
                  Omite los otros montajes, los materiales exclusivos de ellos y
                  todas las demás exportaciones, incluso las de la misma
                  versión.
                </small>
              </fieldset>
            </>
          ) : (
            <small>
              Película del proyecto · {edition}. En una comparación, el montaje
              actual corresponde a A. Para copiar una historia con varios
              capítulos, abre Capítulos y elige «Guardar historia aprobada».
            </small>
          )}
          <small>
            {lastVerified && scope === "edition"
              ? "Incluye esta película, su montaje y todo su material de edición."
              : "Incluye las películas, los montajes y todo su material de edición."}{" "}
            Se guardan también las voces y las tomas sin usar. La carpeta se
            guarda sin cifrar en este equipo. Los archivos antiguos pueden
            conservar la ubicación de la cámara.
          </small>
          {lastVerified ? (
            <small>
              Se excluyen los archivos importados, las notas privadas, los
              relatos y créditos familiares, los subtítulos, las transcripciones
              y los permisos de TV.
            </small>
          ) : (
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
                <small>
                  Esta recuperación solo tiene las copias de edición.
                </small>
              )}
              <label className="consent">
                <input
                  type="checkbox"
                  checked={transcripts}
                  onChange={(e) => includeSpeech(e.target.checked)}
                />
                Incluir subtítulos y transcripciones completas de los clips que
                se escuchan en alguna versión
              </label>
              {!!available?.contributions && (
                <>
                  <label className="consent">
                    <input
                      type="checkbox"
                      checked={familyConsent}
                      onChange={(e) =>
                        includeFamily(
                          e.target.checked ? available.revision : undefined,
                        )
                      }
                    />
                    Incluir créditos y relatos de los aportes familiares (
                    {available.contributions})
                  </label>
                  <small>
                    La copia privada guardará sin cifrar el crédito, el relato y
                    las aclaraciones de cada original aportado.
                  </small>
                </>
              )}
              {available?.photoAccounts && (
                <>
                  <label className="consent">
                    <input
                      type="checkbox"
                      checked={accountsConsent}
                      onChange={(e) =>
                        includeAccounts(
                          e.target.checked ? available.revision : undefined,
                        )
                      }
                    />
                    Incluir los relatos privados de las fotos y sus retiradas
                  </label>
                  <small>
                    {photoAccountSummary(available.photoAccounts)}. La copia
                    guarda las palabras y los nombres sin cifrar. Cada retirada
                    conserva solo su referencia.
                  </small>
                </>
              )}
              {available && available.count > 0 && (
                <>
                  <label className="consent">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(e) =>
                        includeNotes(
                          e.target.checked ? available.revision : undefined,
                        )
                      }
                    />
                    Incluir {noteCount(available.count)} de Recuerdos entre años
                  </label>
                  <small>
                    Se copiarán sin cifrar las fechas, los temas, los eventos y
                    sus fuentes de todas las versiones guardadas, incluso las
                    notas excluidas de las sugerencias. Al recuperar, las
                    sugerencias en Inicio quedarán desactivadas.
                  </small>
                </>
              )}
              {(notebook.isError || available === null) && (
                <small>
                  No se pudieron consultar las notas privadas. La copia se
                  guardará sin ellas.
                </small>
              )}
            </fieldset>
          )}
          {data && "path" in data ? (
            <div className="receipt">
              <strong role="status">
                <Check aria-hidden="true" /> Copia verificada
              </strong>
              {lastVerified && (
                <small>
                  {scope === "edition"
                    ? "Solo esta exportación y su montaje"
                    : "Con el historial de ediciones"}{" "}
                  · {edition}
                </small>
              )}
              <small>
                {data.revisions === 1
                  ? "1 versión"
                  : data.revisions + " versiones"}{" "}
                · {data.files} archivos comprobados
                {data.notes > 0
                  ? " · " + noteCount(data.notes)
                  : data.photoAccounts
                    ? ""
                    : " · Sin notas privadas"}
              </small>
              {data.photoAccounts && (
                <small>{photoAccountSummary(data.photoAccounts)}</small>
              )}
              {data.contributions > 0 && (
                <small>
                  Aportes familiares con crédito y relato: {data.contributions}
                </small>
              )}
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
                : lastVerified
                  ? (scope === "edition"
                      ? "Guardar sin historial · "
                      : "Guardar con historial · ") + edition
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

export function CopyApprovedStory({
  projectId,
  version,
  count,
}: {
  projectId: string;
  version: number;
  count: number;
}) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      backupStory({ data: { projectId, expectedVersion: version } }),
    retry: false,
    onSettled() {
      void client.invalidateQueries({
        queryKey: ["story-copy-progress", projectId],
      });
    },
    onSuccess(data) {
      if ("folder" in data)
        void client.invalidateQueries({ queryKey: ["private-backups"] });
    },
  });
  const { data, isPending } = save;
  const [opened, setOpened] = useState(false);
  const progress = useQuery({
    queryKey: ["story-copy-progress", projectId],
    queryFn: () => checkBackup({ data: projectId }),
    enabled: opened,
    refetchInterval: (query) =>
      opened && (isPending || query.state.data) ? 1200 : false,
    retry: false,
    gcTime: 0,
  });
  const reading = progress.data;
  const busy = isPending || !!reading;
  const checking = !busy && (!opened || progress.isFetching);
  return (
    <details
      className="portable"
      onToggle={(e) => setOpened(e.currentTarget.open)}
    >
      <summary>Guardar historia aprobada</summary>
      <section aria-label="Copia de la historia">
        <p>
          La copia guarda los {count} capítulos aprobados, en orden y con sus
          créditos, aunque estés viendo una versión más corta.
        </p>
        <small>
          La carpeta se guarda sin cifrar en este equipo. Incluye todas las
          exportaciones guardadas de cada proyecto, la música y el material de
          edición, incluso voces y tomas sin usar. Los archivos antiguos pueden
          conservar la ubicación de la cámara.
        </small>
        <small>
          Se excluyen las propuestas pendientes, las notas privadas, los
          archivos originales, los subtítulos, las transcripciones y los
          permisos de TV. Conserva los originales por separado.
        </small>
        {data && "folder" in data && !busy ? (
          <div className="receipt" role="status">
            <strong>
              <Check aria-hidden="true" />
              Historia verificada · {data.count} capítulos
            </strong>
            <code>{data.path}</code>
            <small>
              Copia la carpeta completa a otro disco. Abre HISTORIA.m3u en un
              reproductor de listas o recupera la carpeta desde Mis proyectos.
            </small>
          </div>
        ) : (
          <button
            type="button"
            disabled={busy || checking}
            onClick={() => save.mutate()}
          >
            <Archive aria-hidden="true" />
            {busy
              ? reading?.kind === "project"
                ? "Copia de un proyecto en curso"
                : "Copia de la historia en curso"
              : checking
                ? "Consultando copias en curso…"
                : "Guardar los " + count + " capítulos"}
          </button>
        )}
        {busy && <StoryBackupStatus reading={reading} />}
        {data && "error" in data && <p role="alert">{data.error}</p>}
        {save.isError && (
          <p role="alert">
            Se interrumpió la conexión. Revisa las copias en Mis proyectos antes
            de intentarlo otra vez.
          </p>
        )}
      </section>
    </details>
  );
}

function StoryBackupStatus({
  reading,
}: {
  reading: BackupProgress | null | undefined;
}) {
  const chapter = reading?.chapter;
  const items = reading?.items;
  const step =
    items?.stage ??
    (chapter?.stage === "Verificando"
      ? "Revisando el índice"
      : "Preparando los archivos");
  const label = chapter
    ? chapter.stage +
      " capítulo " +
      chapter.position +
      " de " +
      chapter.total +
      " · " +
      step
    : step;
  const units = {
    "Copiando archivos": "archivos copiados",
    "Comprobando tomas": "tomas comprobadas",
    "Verificando la copia": "archivos verificados",
  };
  const amount =
    items && items.completed + " de " + items.total + " " + units[items.stage];
  return (
    <div>
      <small role="status">{label}</small>
      {items && (
        <>
          <div>
            <small>{amount}</small>
          </div>
          <progress
            max={items.total}
            value={items.completed}
            aria-label={label}
            aria-valuetext={amount}
          />
        </>
      )}
      <small>
        Deja conectado el disco y espera a que termine la comprobación.
      </small>
    </div>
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
        crea un proyecto independiente por cada película de la historia, con los
        servicios externos desactivados.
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
          {info.kind === "story" ? (
            <>
              <strong>Historia aprobada · {info.count} capítulos</strong>
              <ol>
                {info.chapters.map((chapter, i) => (
                  <li key={i}>
                    {i + 1}. {chapter.title}
                    {chapter.credit && " · Aporte de " + chapter.credit}
                  </li>
                ))}
              </ol>
              <small>
                Se recuperarán {info.count} proyectos, con sus películas,
                materiales de edición y voces. Sin notas privadas, permisos de
                TV ni sugerencias en Inicio.
              </small>
            </>
          ) : (
            <>
              <strong>
                {info.name} · {editionLabel(info.revision, info.outputId)}
              </strong>
              <small>
                {info.revisions === 1
                  ? "1 versión"
                  : info.revisions + " versiones"}{" "}
                ·{" "}
                {info.originals
                  ? info.originals + " archivos importados"
                  : "Solo copias de edición"}
                {info.transcripts
                  ? " · Puede incluir transcripciones privadas"
                  : ""}
              </small>
              <small>
                {info.photoAccounts && (
                  <>
                    {photoAccountSummary(info.photoAccounts)}. Revisa si hubo
                    retiradas después de guardar la copia. Para recibir relatos
                    pendientes envía una nueva invitación desde el proyecto
                    recuperado.{" "}
                  </>
                )}
                {info.contributions > 0 && (
                  <>
                    Aportes familiares con créditos y relatos sin cifrar:{" "}
                    {info.contributions}.{" "}
                  </>
                )}
                {info.notes > 0
                  ? noteCount(info.notes) +
                    " sin cifrar. Consulta las notas en Clips → Recuerdos entre años. Las sugerencias en Inicio quedarán desactivadas hasta que las actives."
                  : info.photoAccounts
                    ? ""
                    : "Sin notas privadas."}
              </small>
            </>
          )}
          {restored ? (
            <>
              <p role="status">
                {info.kind === "story"
                  ? "Historia recuperada. Los proyectos anteriores siguen intactos."
                  : "Copia recuperada. El proyecto anterior sigue intacto."}
              </p>
              <a
                className="btn primary"
                href={
                  "/projects/" +
                  restored +
                  "/preview" +
                  (info.kind === "story" ? "#historia-aprobada" : "")
                }
              >
                {info.kind === "story"
                  ? "Ver historia recuperada"
                  : "Ver película recuperada"}
              </a>
            </>
          ) : (
            <button
              disabled={recover.isPending}
              onClick={() => recover.mutate({ folder, digest: info.digest })}
            >
              {recover.isPending
                ? "Verificando y recuperando…"
                : info.kind === "story"
                  ? "Recuperar como historia nueva"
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
