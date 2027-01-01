import { useEffect, useRef, useState } from "react";
import { measureAlbum } from "./album";
import { familyFormat, familyPhoto } from "./family-contribution";
import { reviewFamilyFiles, type ReviewRow } from "./family-review";
import { previewFamilyOriginal } from "./server/functions/years";
import "./family.css";

function LocalPreview({
  file,
  name,
  photo,
}: {
  file: Blob;
  name: string;
  photo: boolean;
}) {
  const [url, useUrl] = useState("");
  const [failed, fail] = useState(false);
  useEffect(() => {
    const next = URL.createObjectURL(file);
    useUrl(next);
    fail(false);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  if (!url) return null;
  if (failed)
    return (
      <small>
        El navegador no puede mostrar este formato. Ábrelo en un reproductor
        local antes de decidir.
      </small>
    );
  return photo ? (
    <img
      className="familyPreview"
      src={url}
      alt={name}
      onError={() => fail(true)}
    />
  ) : (
    <video
      className="familyPreview"
      src={url}
      controls
      preload="metadata"
      playsInline
      aria-label={name}
      onError={() => fail(true)}
    />
  );
}

// Fetch only the original the owner asks to review. Keep the blob out
// of the query cache and release its URL on close or selection change.
export function FolderPreview({
  folderId,
  sourceHash,
  name,
  photo,
}: {
  folderId: string;
  sourceHash: string;
  name: string;
  photo: boolean;
}) {
  const [media, setMedia] = useState<Blob | null>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void previewFamilyOriginal({ data: { folderId, sourceHash }, signal })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const blob = await response.blob();
        if (!signal.aborted) setMedia(blob);
      })
      .catch(() => {
        if (!signal.aborted) setMedia(null);
      });
    return () => controller.abort();
  }, [folderId, sourceHash]);
  if (media === undefined)
    return <small role="status">Comprobando el original…</small>;
  if (!media)
    return (
      <small role="alert">
        No pude comprobar este original. Recupera el archivo aceptado o déjalo
        fuera de la selección.
      </small>
    );
  return <LocalPreview file={media} name={name} photo={photo} />;
}

export function FamilyImport({
  disabled,
  onBusy,
  onImported,
}: {
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onImported: (
    folder: string,
    photos: boolean,
    album?: Awaited<ReturnType<typeof measureAlbum>>,
  ) => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const reading = useRef<AbortController | null>(null);
  const [phase, setPhase] = useState<"idle" | "reading" | "review" | "copying">(
    "idle",
  );
  const [review, setReview] =
    useState<Awaited<ReturnType<typeof reviewFamilyFiles>>>();
  const [selected, select] = useState<string[]>([]);
  const [preview, view] = useState("");
  const [message, tell] = useState("");
  const [error, warn] = useState("");
  useEffect(() => () => reading.current?.abort(), []);
  function reset() {
    reading.current?.abort();
    reading.current = null;
    setReview(undefined);
    select([]);
    view("");
    setPhase("idle");
    onBusy(false);
    if (input.current) input.current.value = "";
  }
  async function load(files: File[]) {
    if (!files.length || disabled || phase === "copying") return;
    reset();
    warn("");
    tell("");
    onBusy(true);
    setPhase("reading");
    const controller = new AbortController();
    reading.current = controller;
    try {
      const result = await reviewFamilyFiles(files, controller.signal);
      if (controller.signal.aborted) return;
      setReview(result);
      setPhase("review");
    } catch (e) {
      if (controller.signal.aborted) return;
      reset();
      warn(e instanceof Error ? e.message : "No se pudo leer esta entrega.");
    }
  }
  async function accept() {
    if (phase !== "review" || !review || !selected.length) return;
    const chosen = review.rows.filter(
      (row): row is ReviewRow & { file: File } =>
        selected.includes(row.claim.sourceHash) && !!row.file && !row.problem,
    );
    if (!chosen.length) return;
    let invalidName = "";
    setPhase("copying");
    warn("");
    tell("");
    try {
      const files = chosen.map((row) => row.file);
      const data = new FormData();
      data.append(
        "manifest",
        JSON.stringify({
          ...familyFormat,
          entries: chosen.map((row) => row.claim),
        }),
      );
      files.forEach((file) => data.append("media", file));
      const measuring = measureAlbum(files).catch(() => undefined);
      const response = await fetch("/api/import", {
        method: "POST",
        headers: { "X-Heirloom-Import": "1", "X-Heirloom-Family": "1" },
        body: data,
      });
      if (!response.ok) {
        const reason = await response.json().catch(() => null);
        if (Number.isInteger(reason?.invalidIndex))
          invalidName = chosen[reason.invalidIndex]?.claim.name ?? "";
        throw Error();
      }
      const result = await response.json();
      if (
        typeof result.folderId !== "string" ||
        typeof result.photos !== "boolean"
      )
        throw Error();
      await onImported(result.folderId, result.photos, await measuring);
      reset();
      tell(
        "Carpeta elegida para este proyecto. Aportes aceptados: " +
          chosen.length +
          ".",
      );
    } catch {
      warn(
        invalidName
          ? `No se pudo comprobar «${invalidName}». Pide una copia compatible o desmarca ese original y vuelve a intentarlo.`
          : "No se pudo completar la copia. Comprueba que cada original abre, que el vídeo dura al menos 1,5 segundos y que queda espacio. Puedes quitar un archivo y reintentar.",
      );
      setPhase("review");
    }
  }
  return (
    <details
      className="familyPanel"
      onToggle={(e) => {
        if (
          !e.currentTarget.open &&
          (phase === "reading" || phase === "review")
        ) {
          reset();
          tell("");
          warn("");
        }
      }}
    >
      <summary>Aportes familiares</summary>
      <p>
        Invita a tu familia a elegir fotos y vídeos desde su casa. La invitación
        se abre sin conexión y no da acceso a tu biblioteca.
      </p>
      <a href="/aporte-familiar.html" download="aporte-familiar.html">
        Descargar invitación para la familia
      </a>
      <p>
        Cuando recibas los archivos, reúne las fichas JSON y los originales en
        una carpeta. Puedes combinar varios familiares, hasta ocho originales
        por proyecto.
      </p>
      <input
        type="file"
        hidden
        multiple
        ref={input}
        aria-label="Fichas y originales familiares"
        accept=".json,.jpg,.jpeg,.png,.webp,.mov,.mp4,.m4v,.webm,.mkv"
        onChange={(e) => void load(Array.from(e.target.files ?? []))}
      />
      <button
        type="button"
        disabled={disabled || phase === "reading" || phase === "copying"}
        onClick={() => input.current?.click()}
      >
        Elegir fichas y originales
      </button>
      {phase === "reading" && (
        <small role="status">Comprobando los archivos en este navegador…</small>
      )}
      {review && (
        <section aria-label="Revisar aportes familiares">
          <p>
            Comprueba el crédito con quien te entregó los archivos y marca solo
            los que quieras añadir. El permiso cubre el uso familiar local y las
            copias privadas. Se conserva el orden de la primera selección
            guardada. «Añadir seleccionados» guarda la carpeta en este equipo,
            aunque después cierres Nuevo proyecto.
          </p>
          {review.ignored > 0 && (
            <small>
              Archivos duplicados o sin coincidencia, fuera de la selección:{" "}
              {review.ignored}.
            </small>
          )}
          {review.unreadable > 0 && (
            <small>Fichas que no se pudieron leer: {review.unreadable}.</small>
          )}
          <fieldset disabled={phase === "copying"}>
            <legend>Elegir aportes</legend>
            {review.rows.map(({ claim, file, problem }) => (
              <div className="familyRow" key={claim.sourceHash}>
                <label className="familyChoice">
                  <input
                    type="checkbox"
                    disabled={!file || !!problem}
                    checked={selected.includes(claim.sourceHash)}
                    onChange={(e) =>
                      select(
                        e.target.checked
                          ? [...selected, claim.sourceHash]
                          : selected.filter((h) => h !== claim.sourceHash),
                      )
                    }
                  />
                  <strong>{claim.name}</strong>
                </label>
                <span>Crédito · {claim.credit}</span>
                {claim.context && <p>{claim.context}</p>}
                {problem ? (
                  <small>{problem}</small>
                ) : !file ? (
                  <small>
                    Falta el original que corresponde a esta ficha. Pide el
                    archivo sin modificar.
                  </small>
                ) : (
                  <>
                    {file.name !== claim.name && (
                      <small>Archivo recibido · {file.name}</small>
                    )}
                    <button
                      type="button"
                      aria-expanded={preview === claim.sourceHash}
                      onClick={() =>
                        view(
                          preview === claim.sourceHash ? "" : claim.sourceHash,
                        )
                      }
                    >
                      {preview === claim.sourceHash
                        ? "Cerrar vista previa"
                        : "Ver original"}{" "}
                      · {claim.name}
                    </button>
                    {preview === claim.sourceHash && (
                      <LocalPreview
                        file={file}
                        photo={familyPhoto.test(file.name)}
                        name={file.name}
                      />
                    )}
                  </>
                )}
              </div>
            ))}
          </fieldset>
          <button
            type="button"
            disabled={!selected.length || phase === "copying"}
            onClick={() => void accept()}
          >
            {phase === "copying"
              ? "Comprobando y copiando…"
              : "Añadir seleccionados (" + selected.length + ")"}
          </button>
        </section>
      )}
      {(phase === "reading" || phase === "review") && (
        <button
          type="button"
          onClick={() => {
            reset();
            warn("");
            tell("Revisión cancelada. No se añadió ningún archivo.");
          }}
        >
          Cancelar revisión
        </button>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
