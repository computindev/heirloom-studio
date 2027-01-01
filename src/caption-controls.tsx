import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  Captions,
  Check,
  ArrowUp,
  ChevronDown,
  Download,
  SkipBack,
  SkipForward,
} from "lucide-react";
import {
  captionFile,
  captionTimestamp,
  searchCaptions,
  type FilmCue,
} from "./captions";
import { captionLabel } from "./caption-language";
import "./captions.css";

function fileUrl(cues: readonly FilmCue[], format: "srt" | "vtt") {
  const type = format === "vtt" ? "text/vtt" : "application/x-subrip";
  return URL.createObjectURL(
    new Blob([captionFile(cues, format)], { type: type + ";charset=utf-8" }),
  );
}

type CaptionSource = "studio" | "local" | "draft";
export function downloadCaptions(
  cues: readonly FilmCue[],
  format: "srt" | "vtt",
  revision: number,
  language: "en" | "es" | undefined,
  source: CaptionSource,
  film?: string,
) {
  const link = document.createElement("a");
  link.href = fileUrl(cues, format);
  link.download = [
    "heirloom-v" + revision + (film ? "-" + film.slice(0, 12) : ""),
    source !== "studio" && "local",
    source === "draft" && "borrador",
    language,
    format,
  ]
    .filter(Boolean)
    .join(".");
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function CaptionControls({
  video,
  cues,
  revision,
  language,
  source = "studio",
  film,
  onCue,
  ready = true,
}: {
  video: RefObject<HTMLVideoElement | null>;
  cues: readonly FilmCue[];
  revision: number;
  language?: "en" | "es";
  source?: CaptionSource;
  film?: string;
  onCue?: () => boolean;
  ready?: boolean;
}) {
  const panel = useId();
  const [enabled, enable] = useState(false);
  const [above, moveUp] = useState(false);
  const native = useRef<HTMLTrackElement | null>(null);
  const [error, setError] = useState(false);
  const [open, expand] = useState(false);
  const [query, search] = useState("");
  const [frame, setFrame] = useState(0);
  const results = useMemo(() => searchCaptions(cues, query), [cues, query]);
  const previous = results.findLast((c) => c.outFrame <= frame);
  const next = results.find((c) => c.inFrame > frame);

  // A native track also works in the browser's fullscreen video player.
  // The temporary URL is local to this browser and removed on unmount.
  useEffect(() => {
    const player = video.current;
    if (!player || !enabled) return;
    const track = document.createElement("track");
    track.kind = "captions";
    track.label = captionLabel(language);
    if (language) track.srclang = language;
    track.src = fileUrl(cues, "vtt");
    track.default = true;
    track.onerror = () => {
      setError(true);
      enable(false);
    };
    native.current = track;
    player.append(track);
    track.track.mode = "showing";
    function sync() {
      if (track.track.mode === "disabled") enable(false);
    }
    player.textTracks.addEventListener("change", sync);
    return () => {
      player.textTracks.removeEventListener("change", sync);
      native.current = null;
      track.onerror = null;
      track.remove();
      URL.revokeObjectURL(track.src);
    };
  }, [video, cues, enabled, language]);

  // Position only this temporary track. Keep the saved text, downloadable
  // files and native video controls independent of the viewer's choice.
  useEffect(() => {
    const track = native.current;
    if (!track) return;
    const position = () => {
      for (const cue of Array.from(track.track.cues ?? []))
        if ("line" in cue) cue.line = above ? 1 : "auto";
    };
    track.addEventListener("load", position);
    position();
    return () => track.removeEventListener("load", position);
  }, [above, video, cues, enabled, language]);

  useEffect(() => {
    const player = video.current;
    if (!open || !player) return;
    const sync = () => setFrame(Math.floor(player.currentTime * 30 + 0.0001));
    sync();
    player.addEventListener("timeupdate", sync);
    player.addEventListener("seeked", sync);
    return () => {
      player.removeEventListener("timeupdate", sync);
      player.removeEventListener("seeked", sync);
    };
  }, [video, open]);

  function seek(cue?: FilmCue) {
    const player = video.current;
    if (!player || !cue || !ready || onCue?.() === false) return;
    // Land inside the frame even when WebVTT rounds its time up to a millisecond.
    player.currentTime = Math.ceil((cue.inFrame * 1000) / 30) / 1000;
    setFrame(cue.inFrame);
  }

  return (
    <section className="captions" aria-label="Subtítulos y diálogo">
      {source === "draft" && (
        <small role="status">Vista previa del borrador sin guardar</small>
      )}
      <div className="captionActions">
        <button
          aria-pressed={enabled}
          disabled={!ready}
          onClick={() => {
            setError(false);
            enable(!enabled);
          }}
        >
          <Captions aria-hidden /> Subtítulos
        </button>
        {enabled && (
          <button
            type="button"
            aria-pressed={above}
            onClick={() => moveUp(!above)}
          >
            {above ? <Check aria-hidden /> : <ArrowUp aria-hidden />}
            Subtítulos arriba
          </button>
        )}
        <button
          aria-expanded={open}
          aria-controls={panel}
          onClick={() => expand(!open)}
        >
          Diálogo · {cues.length} {cues.length === 1 ? "frase" : "frases"}
          <ChevronDown aria-hidden />
        </button>
      </div>
      {error && (
        <small role="alert">
          No se pudieron mostrar los subtítulos. Puedes leer las frases en
          Diálogo.
        </small>
      )}
      <div id={panel} hidden={!open}>
        {open && (
          <div className="captionPanel">
            <small>
              {source !== "studio"
                ? "Frases y sonidos escritos por ti para esta película."
                : "Solo se incluyen frases completas del audio original. Se omiten las conversaciones detectadas como delicadas."}
            </small>
            <div className="captionSearch">
              <input
                type="search"
                autoComplete="off"
                aria-label="Buscar en el diálogo"
                placeholder="Buscar en el diálogo"
                value={query}
                onChange={(event) => search(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") seek(results[0]);
                }}
              />
              <button
                aria-label="Frase anterior"
                disabled={!ready || !previous}
                onClick={() => seek(previous)}
              >
                <SkipBack aria-hidden />
              </button>
              <button
                aria-label="Frase siguiente"
                disabled={!ready || !next}
                onClick={() => seek(next)}
              >
                <SkipForward aria-hidden />
              </button>
            </div>
            <small role="status">
              {results.length === 0
                ? "No hay frases que coincidan."
                : cues.length === 1
                  ? "1 frase"
                  : results.length + " de " + cues.length + " frases"}
            </small>
            {results.length > 0 && (
              <ol aria-label="Frases del montaje">
                {results.map((cue) => (
                  <li key={[cue.inFrame, cue.outFrame, cue.text].join("/")}>
                    <button
                      disabled={!ready}
                      onClick={() => seek(cue)}
                      aria-current={
                        cue.inFrame <= frame && frame < cue.outFrame
                          ? "time"
                          : undefined
                      }
                    >
                      <span>{captionTimestamp(cue.inFrame)}</span>
                      {cue.text}
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <small>
              Los subtítulos se muestran en este reproductor. Se descargan
              completos y por separado del MP4.
              {film && (
                <>
                  {" "}
                  El nombre incluye el código de esta película,{" "}
                  <code>{film.slice(0, 12)}</code>.
                </>
              )}
            </small>
            <div className="captionActions">
              <button
                onClick={() =>
                  downloadCaptions(
                    cues,
                    "vtt",
                    revision,
                    language,
                    source,
                    film,
                  )
                }
              >
                <Download aria-hidden />
                {source === "draft"
                  ? "Descargar borrador WebVTT"
                  : "Descargar WebVTT"}
              </button>
              <button
                onClick={() =>
                  downloadCaptions(
                    cues,
                    "srt",
                    revision,
                    language,
                    source,
                    film,
                  )
                }
              >
                <Download aria-hidden />
                {source === "draft"
                  ? "Descargar borrador SRT"
                  : "Descargar SRT"}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
