import {
  localAlbumLimit,
  importedAlbumVersion,
  measureAlbum,
  localMixedAlbumLimit,
  localVideoAlbumLimit,
} from "./album";
import { useState, useRef, useEffect } from "react";
import { FamilyImport } from "./family-import";
import { GooglePhotos } from "./google-photos";
import { Images, UploadCloud } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
export function ImportPanel({
  archival,
  onImported,
  onBusy,
  onVoice,
  voiceDisabled,
  ready,
  settings,
}: {
  archival: boolean;
  onVoice: () => void;
  voiceDisabled: boolean;
  ready: boolean;
  settings: () => void;
  onImported: (
    folder: string | null,
    track: string | null,
    photos: boolean,
    album?: Awaited<ReturnType<typeof measureAlbum>>,
    albumVersion?: string,
  ) => void;
  onBusy: (busy: boolean) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [active, highlight] = useState(false),
    [error, setError] = useState(""),
    [message, show] = useState("");
  const request = useRef<{ cancel?: () => void } | null>(null);
  useEffect(() => () => request.current?.cancel?.(), []);
  const q = useQueryClient();
  const [cloud, setCloud] = useState(false);
  const [phase, setPhase] = useState<"upload" | "finish" | "select" | null>(
    null,
  );
  const [review, setReview] = useState("");
  const copying = phase !== null;

  const [familyBusy, setFamilyBusy] = useState(false);
  async function add(files: FileList | null) {
    if (
      cloud ||
      copying ||
      review ||
      familyBusy ||
      !files?.length ||
      request.current
    )
      return;
    setError("");
    show("");
    const media = Array.from(files),
      audio = media.filter((f) => /\.(mp3|wav)$/i.test(f.name));
    if (archival && audio.length) {
      setError(
        "Has elegido una pista de audio. Para conservar el silencio, selecciona solo fotos y vídeos sin pista de audio.",
      );
      if (picker.current) picker.current.value = "";
      return;
    }
    const photos = media.some((f) => /\.(png|webp|jpe?g)$/i.test(f.name));
    if (
      audio.length > 1 ||
      media.length - audio.length > localAlbumLimit(photos) ||
      media.some(
        (f) =>
          !f.size ||
          f.size >= 8 * 1024 ** 3 ||
          !/\.(mp4|m4v|webm|mkv|mov|wav|mp3|jpe?g|png|webp)$/i.test(f.name),
      )
    ) {
      setError(
        `Elige hasta ${localVideoAlbumLimit} vídeos o ${localMixedAlbumLimit} archivos con fotos. ${archival ? "" : "Puedes incluir una pista WAV o MP3 aparte. "}Cada archivo debe pesar menos de 8 GB.`,
      );
      if (picker.current) picker.current.value = "";
      return;
    }
    const form = new FormData();
    media.forEach((f) => form.append("media", f));
    setPhase("upload");
    onBusy(true);
    show("Copiando…");
    let published = false;
    let rejected = false;
    try {
      const measuring = measureAlbum(media).catch(() => undefined);
      const result = await new Promise<{
        folderId: string | null;
        musicId: string | null;
        photos: boolean;
        albumVersion?: string;
      }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const transfer: { cancel?: () => void } = { cancel: () => xhr.abort() };
        request.current = transfer;
        const finish = () => {
          transfer.cancel = undefined;
          setPhase("finish");
          show("Finalizando la importación…");
        };
        xhr.open("POST", "/api/import");
        xhr.setRequestHeader("X-Heirloom-Import", "1");
        xhr.responseType = "json";
        xhr.upload.onprogress = (e) => {
          if (!e.lengthComputable || !e.total) return;
          if (e.loaded >= e.total) finish();
          else
            show("Copiando · " + Math.floor((e.loaded / e.total) * 100) + " %");
        };
        xhr.upload.onload = finish;
        xhr.onload = () => {
          transfer.cancel = undefined;
          rejected = xhr.status === 400 || xhr.status === 403;
          if (
            xhr.status === 200 &&
            xhr.response &&
            typeof xhr.response.photos === "boolean" &&
            (typeof xhr.response.folderId === "string" ||
              typeof xhr.response.musicId === "string")
          )
            resolve(xhr.response);
          else reject();
        };
        xhr.onerror = () => reject();
        xhr.onabort = () => reject(new DOMException("Cancelado", "AbortError"));
        xhr.send(form);
      });
      published = true;
      setPhase("select");
      show("Preparando selección…");
      await q.invalidateQueries(
        { queryKey: ["library"] },
        { throwOnError: true },
      );
      if (result.folderId && result.albumVersion && result.photos)
        importedAlbumVersion(result.folderId, result.albumVersion);
      onImported(
        result.folderId,
        result.musicId,
        result.photos,
        await measuring,
        result.albumVersion,
      );
      show("Importación lista · " + media.length + " archivos");
    } catch (error) {
      show("");
      if (rejected) {
        setError(
          "No se pudo completar la copia. Revisa el formato y el espacio libre.",
        );
      } else {
        const status = published
          ? "La copia está guardada."
          : error instanceof DOMException && error.name === "AbortError"
            ? "Envío interrumpido."
            : "No se recibió la confirmación de la copia.";
        setReview(
          status +
            " Revisa la carpeta o la pista en la biblioteca antes de volver a importar.",
        );
        await q.invalidateQueries({ queryKey: ["library"] });
      }
    } finally {
      request.current = null;
      setPhase(null);
      onBusy(false);
      if (picker.current) picker.current.value = "";
    }
  }
  return (
    <div>
      <input
        hidden
        type="file"
        ref={picker}
        multiple
        accept={
          ".mp4,.mov,.m4v,.webm,.mkv,.jpeg,.jpg,.png,.webp" +
          (archival ? "" : ",.wav,.mp3")
        }
        aria-label="Seleccionar archivos"
        onChange={(e) => add(e.target.files)}
      />
      <button
        type="button"
        className="drop"
        data-first-focus
        disabled={cloud || copying || familyBusy || !!review}
        data-active={active}
        onClick={() => picker.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          highlight(true);
        }}
        onDragLeave={() => highlight(false)}
        onDrop={(e) => {
          e.preventDefault();
          highlight(false);
          add(e.dataTransfer.files);
        }}
      >
        <UploadCloud size={23} />
        <span>
          {message || "Arrastra archivos o elígelos aquí"}
          <small>
            {archival
              ? "Fotos y vídeos sin pista de audio"
              : "Vídeos y fotos · pista WAV o MP3 opcional"}
          </small>
        </span>
      </button>
      {phase === "upload" && (
        <button type="button" onClick={() => request.current?.cancel?.()}>
          Cancelar copia
        </button>
      )}
      {review && (
        <div>
          <p role="alert">{review}</p>
          <button
            type="button"
            disabled={copying}
            onClick={() => setReview("")}
          >
            Ya revisé la biblioteca
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!archival && (
        <button
          type="button"
          className="voiceSource"
          disabled={voiceDisabled}
          onClick={onVoice}
        >
          Crear con una nota de voz y fotos
        </button>
      )}
      <FamilyImport
        disabled={cloud || copying}
        onBusy={(busy) => {
          setFamilyBusy(busy);
          onBusy(busy);
        }}
        onImported={async (folder, photos, album) => {
          await q.invalidateQueries({ queryKey: ["library"] });
          onImported(folder, null, photos, album);
          show("");
          setError("");
        }}
      />
      {!archival &&
        (ready ? (
          <GooglePhotos
            disabled={copying || familyBusy}
            onBusy={(value) => {
              setCloud(value);
              onBusy(value);
              if (value) {
                setError("");
                show("");
              }
            }}
            onReady={async (folder, photos, count, album, albumVersion) => {
              await q.invalidateQueries({ queryKey: ["library"] });
              onImported(folder, null, photos, album, albumVersion);
              show(
                "Google Fotos · " +
                  count +
                  (count === 1 ? " archivo" : " archivos"),
              );
            }}
          />
        ) : (
          <section className="googlePhotos">
            <button
              type="button"
              disabled={copying || familyBusy}
              onClick={settings}
            >
              <Images size={17} /> Configurar Google Fotos
            </button>
          </section>
        ))}
    </div>
  );
}
