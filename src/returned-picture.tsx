import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { Project } from "./schemas/commands";
import { pictureWindow } from "./picture-window";
import { preparePictureAudition } from "./server/functions/picture-audition";
import type { ScreeningCopy } from "./server/functions/screening-copy";
import type { screeningPoint } from "./screening-response";

type Props = {
  p: Project;
  copy: ScreeningCopy;
  point: ReturnType<typeof screeningPoint>;
  media: RefObject<HTMLVideoElement | null>;
  pending: boolean;
  ready: boolean;
  onReady: (value: boolean) => void;
  onUnavailable: () => void;
  onTry: () => void;
};

// On a keep mark, the editor can listen once and change only the picture.
// A single, short video carries both views and one clock. Never send the
// response or its timestamps to build this comparison.
export function ReturnedPicture({
  p,
  copy,
  point,
  media,
  pending,
  ready,
  onReady,
  onUnavailable,
  onTry,
}: Props) {
  const { index, frame, trial } = point;
  const span = useMemo(
    () => (trial ? pictureWindow(p, index) : undefined),
    [p, index, !!trial],
  );
  const eligible = span && p.editingDigests?.[span.clipId];
  const [audition, change] = useState<string>();
  const [building, prepare] = useState(false);
  const [unverified, block] = useState(false);
  const [camera, choose] = useState(false);
  const [error, fail] = useState("");
  const [notice, report] = useState("");
  const job = useRef<AbortController | null>(null);
  const compare = useRef<HTMLButtonElement>(null);
  const photo = useRef<HTMLButtonElement>(null);
  const original = useRef<HTMLButtonElement>(null);
  const focus = useRef(false);
  const back = useRef(false);
  const pointTime = (frame - (audition ? span!.from : 0) + 0.25) / 30;
  const active = () => !!media.current?.closest("details")?.open;
  const settings = useRef({ muted: false, volume: 1, rate: 1 });

  useLayoutEffect(
    () => () => {
      job.current?.abort();
      job.current = null;
      if (audition) URL.revokeObjectURL(audition);
    },
    [audition],
  );

  function cancel() {
    job.current?.abort();
    job.current = null;
    prepare(false);
  }
  function close() {
    cancel();
    media.current?.pause();
    onReady(false);
    change(undefined);
    choose(false);
    report("");
    back.current = true;
  }
  async function build() {
    if (!span || building || !ready || pending || !eligible || job.current)
      return;
    document.dispatchEvent(new Event("heirloom:pause"));
    const request = new AbortController();
    job.current = request;
    prepare(true);
    fail("");
    try {
      const { movieId, revision, runId, sha256 } = copy;
      const response = await preparePictureAudition({
        data: { projectId: p.id, movieId, revision, runId, sha256, index },
        signal: request.signal,
      });
      if (request.signal.aborted || !active()) return;
      if (response.status === 409) {
        onUnavailable();
        return;
      }
      if (response.status === 412) {
        fail("Para comprobar de nuevo la película, vuelve a elegir la marca.");
        return;
      }
      if (response.status === 422) {
        block(true);
        fail(
          "No pude comprobar la grabación original. Puedes seguir viendo la película. Recupera los archivos de edición para cambiar la imagen.",
        );
        return;
      }
      if (
        !response.ok ||
        response.headers.get("Content-Type") !== "video/mp4" ||
        response.headers.get("X-Heirloom-From") !== String(span.from) ||
        response.headers.get("X-Heirloom-To") !== String(span.to)
      )
        throw Error();
      const bytes = await response.blob();
      if (request.signal.aborted || !active()) return;
      if (!bytes.size || bytes.size > 12 * 1024 * 1024) throw Error();
      block(false);
      media.current?.pause();
      focus.current = document.activeElement === compare.current;
      onReady(false);
      change(URL.createObjectURL(bytes));
    } catch {
      if (!request.signal.aborted)
        fail("No se pudo preparar la comparación. Puedes volver a intentarlo.");
    } finally {
      if (job.current === request) {
        job.current = null;
        prepare(false);
      }
    }
  }
  function hear() {
    const v = media.current;
    if (!v || !ready || !audition || pending) return;
    v.pause();
    v.currentTime = 0;
    report("");
    v.play().catch((e) => {
      if (e.name !== "AbortError" && media.current === v)
        report("Pulsa reproducir en el vídeo para escuchar.");
    });
  }
  function returnToMark() {
    const v = media.current;
    if (!v) return;
    v.pause();
    v.currentTime = pointTime;
    report("En pausa en la marca.");
  }
  function pick(raw: boolean) {
    choose(raw);
    report("");
  }
  useLayoutEffect(() => {
    if (audition && focus.current) {
      focus.current = false;
      photo.current?.focus();
    } else if (!audition && ready && back.current) {
      back.current = false;
      compare.current?.focus();
    }
  }, [audition, ready]);
  const enabled = ready && !pending && !building;
  return (
    <>
      <video
        key={audition ?? copy.movieId}
        ref={media}
        controls
        playsInline
        disablePictureInPicture
        disableRemotePlayback
        controlsList={
          audition
            ? "nodownload nofullscreen noremoteplayback"
            : "nodownload noremoteplayback"
        }
        className={audition ? "picturePair" : undefined}
        data-view={audition ? (camera ? "camera" : "photo") : undefined}
        data-format={p.format}
        preload={audition ? "auto" : "metadata"}
        aria-label={
          audition
            ? "Comparar la foto con la cámara"
            : "Copia que vio tu familia"
        }
        src={audition ?? "/api/media/" + p.id + "/" + copy.movieId + "?view=1"}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (v !== media.current) return;
          v.pause();
          v.muted = settings.current.muted;
          v.volume = settings.current.volume;
          v.playbackRate = settings.current.rate;
          v.currentTime = pointTime;
        }}
        onVolumeChange={(e) => {
          if (media.current === e.currentTarget) {
            settings.current.muted = e.currentTarget.muted;
            settings.current.volume = e.currentTarget.volume;
          }
        }}
        onRateChange={(e) => {
          if (media.current === e.currentTarget)
            settings.current.rate = e.currentTarget.playbackRate;
        }}
        onSeeked={(e) => {
          if (e.currentTarget !== media.current) return;
          onReady(true);
        }}
        onError={(e) => {
          if (e.currentTarget !== media.current) return;
          if (!audition) {
            onUnavailable();
            return;
          }
          close();
          fail(
            "Este navegador no pudo mostrar las dos imágenes. Puedes volver a la película.",
          );
        }}
        onPlay={(e) => {
          if (building || pending || !active()) {
            e.currentTarget.pause();
            return;
          }
          document.dispatchEvent(
            new CustomEvent("heirloom:pause", { detail: e.currentTarget }),
          );
          report("");
        }}
      />
      {trial && (
        <div className="pictureDecision">
          {audition ? (
            <>
              <div
                className="pictureChoices"
                role="group"
                aria-label="Imagen sobre la respuesta"
                onKeyDown={(e) => {
                  if (
                    pending ||
                    (e.key !== "ArrowLeft" && e.key !== "ArrowRight")
                  )
                    return;
                  e.preventDefault();
                  const raw = e.key === "ArrowRight";
                  pick(raw);
                  (raw ? original : photo).current?.focus();
                }}
              >
                <button
                  type="button"
                  ref={photo}
                  disabled={pending}
                  aria-pressed={!camera}
                  onClick={() => pick(false)}
                >
                  Con la foto
                </button>
                <button
                  type="button"
                  ref={original}
                  disabled={pending}
                  aria-pressed={camera}
                  onClick={() => pick(true)}
                >
                  Solo cámara
                </button>
              </div>
              <div className="pictureChoices">
                <button type="button" disabled={!enabled} onClick={hear}>
                  Oír la respuesta
                </button>
                <button
                  type="button"
                  disabled={!enabled}
                  onClick={returnToMark}
                >
                  Pausar en la marca
                </button>
              </div>
              <small role="status">
                {pending
                  ? "Comprobando la toma antes de quitar la foto del borrador…"
                  : notice ||
                    "Cambia la imagen mientras escuchas. El borrador sigue igual."}
              </small>
              {camera &&
                (p.finish?.title ||
                  p.finish?.credit ||
                  p.finish?.dissolve ||
                  p.finish?.crossfade) && (
                  <small>
                    La vista de cámara muestra la grabación sin textos ni
                    transiciones durante la foto. Al exportar se mantienen los
                    del montaje.
                  </small>
                )}
              <button type="button" disabled={pending} onClick={close}>
                Volver a la película
              </button>
            </>
          ) : (
            <>
              <p>
                Quien respondió quiere conservar este momento. Tú decides qué
                imagen mostrar. La foto dura{" "}
                {((trial.range.end - trial.range.start) / 30).toLocaleString(
                  "es-ES",
                  { maximumFractionDigits: 2 },
                )}{" "}
                s. Se mantiene la voz.
              </p>
              {eligible && (
                <button
                  type="button"
                  ref={compare}
                  disabled={pending || !ready}
                  onClick={building ? cancel : build}
                >
                  {building ? "Cancelar comparación" : "Comparar imágenes"}
                </button>
              )}
              {building && (
                <small role="status">
                  Preparando las dos imágenes con el mismo sonido…
                </small>
              )}
            </>
          )}
          {error && <small role="alert">{error}</small>}
          {(!audition || camera) && (
            <>
              <button
                type="button"
                disabled={!enabled || unverified}
                onClick={onTry}
              >
                Probar sin la foto
              </button>
              <small>Solo cambia el borrador. Puedes deshacerlo.</small>
            </>
          )}
        </div>
      )}
    </>
  );
}
