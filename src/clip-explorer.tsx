import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Play,
  RotateCcw,
  Search,
} from "lucide-react";
import type { Catalog } from "./schemas/contracts";
import type { Project } from "./schemas/commands";
import {
  previewRange,
  previewNeedsReview,
  searchClips,
  type ClipFilters,
  type ClipHit,
} from "./clip-search";
import "./clip-explorer.css";

type Clip = Catalog["clips"][number];
type Open = (clip: Clip, frame: number, outFrame?: number) => void;
const labels = {
  listen: "Por escuchar",
  voice: "Voz",
  laughter: "Risa",
  transcript: "Frase",
  sonrisa: "Sonrisa",
  abrazo: "Abrazo",
  description: "Descripción",
};
const seconds = (frame: number) =>
  (frame / 30).toFixed(2).replace(".", ",") + " s";

export function ListeningNotice({ p, href }: { p: Project; href: string }) {
  if (p.mode === "fixture" || p.mode === "automatic" || !p.protectVoices)
    return null;
  const { rows, hits } = searchClips(p, { moment: "listen" });
  if (!hits.length) return null;
  const count = (n: number) => n + (n === 1 ? " clip" : " clips");
  const empty = rows.filter((c) => c.transcript?.length === 0).length;
  const issue = (kind: "unavailable" | "failed") =>
    rows.filter((c) => p.evidence?.[c.clipId]?.localTranscriptionIssue === kind)
      .length;
  const unavailable = issue("unavailable");
  const failed = issue("failed");
  return (
    <section className="notice stack" aria-label="Audio para escuchar">
      <div>
        <strong>
          {hits.length}{" "}
          {hits.length === 1
            ? "fragmento sin transcripción"
            : "fragmentos sin transcripción"}{" "}
          en {count(rows.length)}
        </strong>
        <p>Escucha el audio para saber si hay voz o sonido ambiente.</p>
        {empty > 0 && (
          <small>
            La transcripción terminó sin texto utilizable en {count(empty)}.
          </small>
        )}
        {unavailable > 0 && (
          <small>
            La transcripción local no estaba disponible para{" "}
            {count(unavailable)}.
          </small>
        )}
        {failed > 0 && (
          <small>
            No se pudo completar la transcripción de {count(failed)}.
          </small>
        )}
      </div>
      <div>
        <a className="btn" href={href}>
          <Play aria-hidden />
          Revisar en Clips
        </a>
      </div>
    </section>
  );
}

export function useClipExplorer(p: Project, open: Open, listen: boolean) {
  const [filters, set] = useState<ClipFilters>(
    listen ? { moment: "listen" } : {},
  );
  const [position, move] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const { catalog, edl, indexErrors, evidence } = p;
  const { rows, hits, total, pending } = useMemo(
    () => searchClips({ catalog, edl, indexErrors, evidence }, filters),
    [catalog, edl, indexErrors, evidence, filters],
  );
  const active =
    !!filters.text?.trim() || (!!filters.moment && filters.moment !== "all");
  const at = Math.min(position, Math.max(0, hits.length - 1));
  const match = active ? hits[at] : undefined;
  const clipNumber =
    match && catalog
      ? catalog.clips.findIndex((clip) => clip.clipId === match.clipId) + 1
      : undefined;
  const reset =
    active ||
    filters.pending ||
    (filters.media && filters.media !== "all") ||
    (filters.usage && filters.usage !== "all") ||
    (filters.order && filters.order !== "original");

  function update(patch: ClipFilters) {
    set((current) => ({ ...current, ...patch }));
    move(0);
  }
  const jump = useCallback(
    (hit: ClipHit) => {
      const clip = rows.find((c) => c.clipId === hit.clipId);
      if (clip) open(clip, hit.inFrame, hit.outFrame);
    },
    [rows, open],
  );
  const openClip = useCallback(
    (clip: Clip) => {
      if (!match) return open(clip, 0);
      const first =
        match.clipId === clip.clipId
          ? match
          : hits.find((h) => h.clipId === clip.clipId);
      if (first) jump(first);
      else open(clip, 0);
    },
    [match, hits, open, jump],
  );
  const controls = (
    <section
      role="search"
      aria-label="Buscar momentos en los clips"
      id="momentos"
      className="clipExplorer"
    >
      <div className="finderFields">
        <label className="finderText">
          <Search size={18} aria-hidden />
          <input
            type="search"
            autoComplete="off"
            ref={input}
            aria-label="Buscar en descripciones y frases"
            placeholder="Buscar clips y frases"
            value={filters.text ?? ""}
            onChange={(e) => update({ text: e.currentTarget.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing && match) {
                e.preventDefault();
                jump(match);
              }
            }}
          />
        </label>
        <select
          aria-label="Momento"
          value={filters.moment ?? "all"}
          onChange={(e) =>
            update({ moment: e.currentTarget.value as ClipFilters["moment"] })
          }
        >
          <option value="all">Momentos</option>
          <option value="voice">Voz</option>
          <option value="listen">Audio sin texto</option>
          <option value="transcript">Frases</option>
          <option value="laughter">Risas</option>
          <option value="gestures">Gestos</option>
          <option value="sonrisa">Sonrisas</option>
          <option value="abrazo">Abrazos</option>
        </select>
        <select
          aria-label="Tipo de archivo"
          value={filters.media ?? "all"}
          onChange={(e) =>
            update({ media: e.currentTarget.value as ClipFilters["media"] })
          }
        >
          <option value="all">Fotos y vídeos</option>
          <option value="photo">Fotos</option>
          <option value="video">Vídeos</option>
        </select>
        <select
          aria-label="Uso en el montaje"
          disabled={!edl}
          value={filters.usage ?? "all"}
          onChange={(e) =>
            update({ usage: e.currentTarget.value as ClipFilters["usage"] })
          }
        >
          <option value="all">{edl ? "Todos los clips" : "Sin montaje"}</option>
          <option value="used">En el montaje</option>
          <option value="unused">Sin usar</option>
        </select>
        <select
          aria-label="Orden de clips"
          value={filters.order ?? "original"}
          onChange={(e) =>
            update({ order: e.currentTarget.value as ClipFilters["order"] })
          }
        >
          <option value="original">Orden original</option>
          <option value="longest">Más largos</option>
          <option value="shortest">Más cortos</option>
          <option value="timeline" disabled={!edl}>
            Por aparición
          </option>
        </select>
      </div>
      <div className="finderStatus">
        <span role="status" aria-live="polite" aria-atomic="true">
          {rows.length} de {total} {total === 1 ? "clip" : "clips"}
          {!rows.length && " · Sin coincidencias"}
        </span>
        {(pending > 0 || filters.pending) && (
          <button
            type="button"
            aria-pressed={!!filters.pending}
            onClick={() => update({ pending: !filters.pending })}
          >
            <CircleAlert aria-hidden />
            Análisis pendiente · {pending}
          </button>
        )}
        {reset && (
          <button
            type="button"
            className="finderReset"
            onClick={() => {
              set({});
              move(0);
              input.current?.focus();
            }}
          >
            <RotateCcw aria-hidden />
            Restablecer
          </button>
        )}
      </div>
      {filters.moment === "listen" && hits.length > 0 && (
        <p>
          Escucha los fragmentos marcados por el detector. Pueden contener voz o
          sonido ambiente.
        </p>
      )}
      {match && (
        <div className="finderResult">
          <button
            type="button"
            className="finderJump"
            onClick={() => jump(match)}
            title={match.text}
          >
            <Play aria-hidden size={17} />
            <span>
              <small>
                Clip {clipNumber} · {labels[match.kind]}
                {match.kind !== "description" && " · " + seconds(match.inFrame)}
              </small>
              <span>
                {match.kind === "transcript"
                  ? "«" + match.text + "»"
                  : match.text}
              </span>
            </span>
          </button>
          {hits.length > 1 && (
            <div
              className="finderPager"
              role="group"
              aria-label="Recorrer coincidencias"
            >
              <button
                type="button"
                aria-label="Coincidencia anterior"
                disabled={!at}
                onClick={() => move(at - 1)}
              >
                <ChevronLeft aria-hidden />
              </button>
              <span aria-live="polite">
                {at + 1} de {hits.length}
              </span>
              <button
                type="button"
                aria-label="Coincidencia siguiente"
                disabled={at === hits.length - 1}
                onClick={() => move(at + 1)}
              >
                <ChevronRight aria-hidden />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
  return { rows, controls, openClip };
}

type Preview = {
  src: string;
  clip: Clip;
  frame: number;
  outFrame?: number;
  reviewAudio?: boolean;
  excerptOnly?: boolean;
};
export function ClipPreview(props: Preview) {
  const reviewAudio =
    props.reviewAudio ||
    previewNeedsReview(props.clip, props.frame, props.outFrame);
  return (
    <Player
      key={[props.src, props.frame, props.outFrame, reviewAudio].join("/")}
      {...props}
      reviewAudio={reviewAudio}
    />
  );
}

// The media clock can round a frame timestamp by less than a millisecond.
const mediaTimeTolerance = 0.001;

function Player({
  clip,
  src,
  frame,
  outFrame,
  reviewAudio,
  excerptOnly,
}: Preview) {
  const player = useRef<HTMLVideoElement>(null);
  const range = previewRange(clip, frame, outFrame);
  const start = range.inFrame / 30;
  const end = range.outFrame / 30;
  const [limited, setLimited] = useState(outFrame !== undefined);
  const [ended, setEnded] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [awaitingReview, setAwaitingReview] = useState(!!reviewAudio);

  useEffect(() => {
    const video = player.current!;
    let timer: number | undefined;
    const clear = () => window.clearTimeout(timer);
    function check() {
      clear();
      if (!limited || video.paused || video.seeking || !video.playbackRate)
        return;
      const left = end - video.currentTime;
      if (left <= mediaTimeTolerance) {
        video.pause();
        if (video.currentTime > end) video.currentTime = end;
        setEnded(true);
      } else {
        // Native timeupdate events can be a quarter second apart.
        timer = window.setTimeout(
          check,
          Math.max(5, (1000 * left) / video.playbackRate),
        );
      }
    }
    const events = ["playing", "timeupdate", "seeked", "ratechange"] as const;
    for (const event of events) video.addEventListener(event, check);
    video.addEventListener("pause", clear);
    check();
    return () => {
      clear();
      for (const event of events) video.removeEventListener(event, check);
      video.removeEventListener("pause", clear);
    };
  }, [limited, end]);
  useEffect(() => {
    const video = player.current!;
    return () => video.pause();
  }, []);

  function seekToStart(video: HTMLVideoElement) {
    // Seeking an already cued frame can make the browser buffer it again.
    if (Math.abs(video.currentTime - start) > mediaTimeTolerance)
      video.currentTime = start;
  }

  function play(repeat: boolean) {
    const video = player.current!;
    if (repeat) seekToStart(video);
    setEnded(false);
    setLimited(repeat);
    void video.play().catch(() => {
      /* Native controls remain available. */
    });
  }
  return (
    <>
      <video
        ref={player}
        controls
        playsInline
        src={src}
        onError={() => setUnavailable(true)}
        onLoadedMetadata={(e) => {
          const video = e.currentTarget;
          seekToStart(video);
          // A metadata seek can suppress native autoplay in a newly opened
          // dialog. The click chose this excerpt. Keep controls if playback
          // still needs a second gesture on this device.
          if (!reviewAudio) void video.play().catch(() => {});
        }}
        onEnded={() => setEnded(true)}
        onPlay={(e) => {
          setAwaitingReview(false);
          const v = e.currentTarget;
          if (
            limited &&
            (v.currentTime < start || v.currentTime >= end - mediaTimeTolerance)
          )
            seekToStart(v);
          setEnded(false);
        }}
      />
      {unavailable ? (
        <p role="alert">
          Este momento ya no está disponible. Comprueba que el archivo de
          reproducción siga en el estudio y vuelve a buscarlo.
        </p>
      ) : (
        awaitingReview && (
          <div className="clipExcerpt">
            <span>Este fragmento contiene audio reservado o delicado.</span>
            <button type="button" onClick={() => play(outFrame !== undefined)}>
              Reproducir con audio
            </button>
          </div>
        )
      )}
      {!unavailable && !awaitingReview && outFrame !== undefined && (
        <div className="clipExcerpt">
          <span role="status">
            {limited
              ? `${ended ? "Fin del momento" : "Momento"} · ${seconds(range.inFrame)} – ${seconds(range.outFrame)}`
              : `Clip completo · ${seconds(clip.frames)}`}
          </span>
          <button type="button" onClick={() => play(true)}>
            <RotateCcw aria-hidden />
            Repetir
          </button>
          {!excerptOnly && limited && range.outFrame < clip.frames && (
            <button type="button" onClick={() => play(false)}>
              <Play aria-hidden />
              Seguir con el clip
            </button>
          )}
        </div>
      )}
    </>
  );
}
