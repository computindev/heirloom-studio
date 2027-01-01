import {
  localAlbumLimit,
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
  onImported,
  onBusy,
  ready,
  settings,
}: {
  ready: boolean;
  settings: () => void;
  onImported: (
    folder: string | null,
    track: string | null,
    photos: boolean,
    album?: Awaited<ReturnType<typeof measureAlbum>>,
  ) => void;
  onBusy: (busy: boolean) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [active, highlight] = useState(false),
    [error, setError] = useState(""),
    [message, show] = useState("");
  const request = useRef<XMLHttpRequest | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const q = useQueryClient();
  const [cloud, setCloud] = useState(false);
  const [phase, setPhase] = useState<"upload" | "select" | null>(null);
  const copying = phase !== null;

  const [familyBusy, setFamilyBusy] = useState(false);
  async function add(files: FileList | null) {
    if (cloud || copying || familyBusy || !files?.length || request.current)
      return;
    setError("");
    show("");
    const media = Array.from(files),
      audio = media.filter((f) => /\.(mp3|wav)$/i.test(f.name));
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
        `Elige hasta ${localVideoAlbumLimit} vídeos o ${localMixedAlbumLimit} archivos con fotos. Puedes incluir una pista WAV o MP3 aparte. Cada archivo debe pesar menos de 8 GB.`,
      );
      if (picker.current) picker.current.value = "";
      return;
    }
    const form = new FormData();
    media.forEach((f) => form.append("media", f));
    setPhase("upload");
    onBusy(true);
    show("Copiando…");
    try {
      const measuring = measureAlbum(media).catch(() => undefined);
      const result = await new Promise<{
        folderId: string | null;
        musicId: string | null;
        photos: boolean;
      }>((resolve, reject) => {
        const xhr = (request.current = new XMLHttpRequest());
        xhr.open("POST", "/api/import");
        xhr.setRequestHeader("X-Heirloom-Import", "1");
        xhr.responseType = "json";
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable)
            show("Copiando · " + Math.round((e.loaded / e.total) * 100) + " %");
        };
        xhr.onload = () =>
          xhr.status === 200 && xhr.response ? resolve(xhr.response) : reject();
        xhr.onerror = () => reject();
        xhr.onabort = () => reject(new DOMException("Cancelado", "AbortError"));
        xhr.send(form);
      });
      setPhase("select");
      show("Preparando selección…");
      await q.invalidateQueries({ queryKey: ["library"] });
      onImported(
        result.folderId,
        result.musicId,
        result.photos,
        await measuring,
      );
      show("Importación lista · " + media.length + " archivos");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        show("Copia cancelada");
        return;
      }
      show("");
      setError(
        "No se pudo completar la copia. Revisa el formato y el espacio libre.",
      );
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
        accept=".mp4,.mov,.m4v,.webm,.mkv,.jpeg,.jpg,.png,.webp,.wav,.mp3"
        aria-label="Seleccionar archivos"
        onChange={(e) => add(e.target.files)}
      />
      <button
        type="button"
        className="drop"
        disabled={cloud || copying || familyBusy}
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
          <small>Vídeos y fotos · pista WAV o MP3 opcional</small>
        </span>
      </button>
      {phase === "upload" && (
        <button type="button" onClick={() => request.current?.abort()}>
          Cancelar copia
        </button>
      )}
      {error && <p role="alert">{error}</p>}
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
      {ready ? (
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
          onReady={async (folder, photos, count, album) => {
            await q.invalidateQueries({ queryKey: ["library"] });
            onImported(folder, null, photos, album);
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
      )}
    </div>
  );
}
