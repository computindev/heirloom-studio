import { windQuery } from "./wind";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
  previewClock,
  clipTime,
  momentUrl,
  previewNeedsReview,
  searchClips,
  type ClipFilters,
  type ClipHit,
} from "./clip-search";
import { usePassageMedia } from "./passage-media";
import { captionFile, clipCaptions } from "./captions";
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
                {match.kind !== "description" &&
                  " · " + clipTime(match.inFrame)}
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
  return { rows, controls, openClip, input };
}

type Preview = {
  src: string;
  clip: Clip;
  frame: number;
  outFrame?: number;
  reviewAudio?: boolean;
  excerptOnly?: boolean;
  captions?: boolean;
  clipSnapshot?: string;
  homeVoice?: string;
  yearReview?: string;
  onUnavailable?: () => void;
  recording?: {
    runId: string;
    reduceWind: boolean;
    ready: (ready: boolean) => void;
  };
};
export function ClipPreview(props: Preview) {
  const reviewAudio =
    props.reviewAudio ||
    previewNeedsReview(props.clip, props.frame, props.outFrame);
  return (
    <Player
      key={[
        props.src,
        props.frame,
        props.outFrame,
        reviewAudio,
        props.clipSnapshot,
        props.homeVoice,
        props.yearReview,
        props.recording?.runId,
      ].join("/")}
      {...props}
      reviewAudio={reviewAudio}
    />
  );
}

function Player({
  clip,
  src,
  frame,
  outFrame,
  reviewAudio,
  excerptOnly,
  captions,
  clipSnapshot,
  homeVoice,
  yearReview,
  onUnavailable,
  recording,
}: Preview) {
  const player = useRef<HTMLVideoElement | null>(null);
  const settings = useRef<{
    muted: boolean;
    volume: number;
    rate: number;
    offset?: number;
    paused?: boolean;
  }>(null);
  const matched = !!recording;
  const attachPlayer = useCallback(
    (video: HTMLVideoElement | null) => {
      player.current = video;
      if (!video) return;
      const saved = settings.current;
      if (saved) {
        video.muted = saved.muted;
        video.volume = saved.volume;
        video.defaultPlaybackRate = video.playbackRate = saved.rate;
      }
      return () => {
        // The intermediate, source-less video must not overwrite the
        // listener's position, pause, mute, volume or speed during a switch.
        if (!matched || (video.hasAttribute("src") && video.readyState > 0))
          settings.current = {
            ...(matched && video.readyState
              ? {
                  offset: video.ended ? 0 : video.currentTime,
                  paused: !video.ended && video.paused,
                }
              : {}),
            muted: video.muted,
            volume: video.volume,
            rate: video.playbackRate,
          };
        video.pause();
        player.current = null;
      };
    },
    [matched],
  );
  const range = previewRange(clip, frame, outFrame);
  const timed = outFrame !== undefined;
  const [limited, setLimited] = useState(timed);
  const [reviewed, setReviewed] = useState(false);
  const [reviewedFull, setReviewedFull] = useState(false);
  const [ended, setEnded] = useState(false);
  const [broken, setBroken] = useState(false);
  const resumeAt = useRef(frame / 30);
  const fullSnapshot = useRef(clipSnapshot);
  const fullReview = previewNeedsReview(clip, 0) || (!timed && reviewAudio);
  const awaitingReview = limited
    ? reviewAudio && !reviewed
    : fullReview && !reviewedFull;
  const stillFrame = limited
    ? range.inFrame
    : Math.max(0, Math.min(clip.frames - 1, Math.floor(resumeAt.current * 30)));
  const url = awaitingReview
    ? momentUrl(src, clip.clipId, stillFrame, stillFrame + 1) + "&still=1"
    : limited && timed
      ? momentUrl(src, clip.clipId, frame, outFrame, reviewed) +
        (homeVoice ? "&homeVoice=" + homeVoice : "") +
        (yearReview ? "&yearReview=" + yearReview : "") +
        (recording ? windQuery(recording.runId, recording.reduceWind) : "")
      : undefined;
  const identity = useMemo(() => JSON.stringify(clip), [clip]);
  const passage = usePassageMedia(url, undefined, identity, clipSnapshot);
  useEffect(() => {
    if (passage.failed) onUnavailable?.();
  }, [passage.failed, onUnavailable]);
  const fullSource = fullSnapshot.current
    ? src +
      "?" +
      new URLSearchParams({
        continuous: clip.clipId,
        snapshot: fullSnapshot.current,
        ...(reviewedFull && { reviewed: "1" }),
      })
    : src;
  const source = awaitingReview || limited ? passage.video : fullSource;
  const failed = broken || (!!url && passage.failed);
  useLayoutEffect(() => {
    if (recording) {
      setBroken(false);
      setEnded(false);
    }
  }, [recording?.reduceWind]);
  const start = limited ? range.inFrame : 0;
  const end = limited ? range.outFrame : clip.frames;
  const trackText = useMemo(() => {
    if (awaitingReview || !source || !captions) return;
    const cues = clipCaptions(clip, start, end);
    return cues.length ? captionFile(cues, "vtt") : undefined;
  }, [awaitingReview, source, captions, clip, start, end]);
  // The modal opens before the excerpt is ready. Only hand off the
  // loading focus or a removed control. Never take focus in inline search.
  useLayoutEffect(() => {
    const video = player.current,
      dialog = video?.closest("dialog[open]");
    if (!video || !dialog || excerptOnly) return;
    const focus = document.activeElement;
    if (
      focus !== document.body &&
      focus !== dialog &&
      !focus?.hasAttribute("data-passage-wait")
    )
      return;
    const next =
      failed || awaitingReview
        ? dialog.querySelector<HTMLElement>(
            ".clipExcerpt button:not(:disabled)",
          )
        : source
          ? video
          : dialog.querySelector<HTMLElement>("[data-passage-wait]");
    (next ?? dialog.querySelector<HTMLElement>(".close"))?.focus({
      preventScroll: true,
    });
  }, [source, failed, awaitingReview, excerptOnly]);
  const captionsOn = useRef(false);
  useEffect(() => {
    const video = player.current;
    if (!trackText || !video) return;
    const track = document.createElement("track");
    track.kind = "captions";
    track.label = "Transcripción";
    track.src = URL.createObjectURL(
      new Blob([trackText], { type: "text/vtt" }),
    );
    video.append(track);
    if (captionsOn.current) track.track.mode = "showing";
    const remember = () => {
      captionsOn.current = track.track.mode === "showing";
    };
    video.textTracks.addEventListener("change", remember);
    return () => {
      video.textTracks.removeEventListener("change", remember);
      track.remove();
      URL.revokeObjectURL(track.src);
    };
  }, [trackText, source]);

  useEffect(() => {
    const hide = () => {
      if (document.hidden) player.current?.pause();
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);

  function repeat() {
    setEnded(false);
    setBroken(false);
    const video = player.current;
    if (!limited) {
      video?.pause();
      return setLimited(true);
    }
    if (video) {
      if (video.currentTime > 0.001) video.currentTime = 0;
      void video.play().catch(() => {});
    }
  }
  function continueClip() {
    const video = player.current;
    if (!video) return;
    video.pause();
    const next = video.ended
      ? range.outFrame / 30
      : Math.min(range.outFrame / 30, range.inFrame / 30 + video.currentTime);
    resumeAt.current = range.outFrame === clip.frames ? 0 : next;
    fullSnapshot.current = passage.snapshot;
    setReviewedFull(false);
    setBroken(false);
    setEnded(false);
    setLimited(false);
  }
  return (
    <>
      <video
        key={source ?? "waiting"}
        ref={attachPlayer}
        controls={!!source && !awaitingReview}
        playsInline
        src={source}
        onError={() => {
          if (source) {
            setBroken(true);
            recording?.ready(false);
          }
        }}
        onLoadedMetadata={(e) => {
          if (awaitingReview) return;
          const video = e.currentTarget;
          const saved = recording && settings.current;
          if (saved?.offset && saved.offset < video.duration)
            video.currentTime = saved.offset;
          if (!limited && resumeAt.current > 0)
            video.currentTime = resumeAt.current;
          // If the browser requires another gesture, its native play control
          // still has only the recording the owner just chose.
          if (!document.hidden && !saved?.paused)
            void video.play().catch(() => {});
        }}
        onCanPlay={() => recording?.ready(true)}
        onSeeking={() => setEnded(false)}
        onEnded={() => setEnded(true)}
        onPlay={() => setEnded(false)}
      />
      {awaitingReview && !failed ? (
        <div className="clipExcerpt">
          <span>
            {limited ? "Este fragmento" : "Este clip"} contiene audio reservado
            o delicado.
          </span>
          <button
            type="button"
            disabled={!source}
            onClick={() => {
              if (limited) setReviewed(true);
              else {
                fullSnapshot.current = passage.snapshot;
                setReviewedFull(true);
              }
            }}
          >
            Reproducir con audio
          </button>
        </div>
      ) : failed ? (
        <div className="clipExcerpt">
          <p role="alert">
            {recording?.reduceWind
              ? "No pude comprobar el sonido con menos viento. Reintenta o desmarca «Reducir viento» para oír el original."
              : "Este momento ya no está disponible. Comprueba que el archivo de reproducción siga en el estudio y vuelve a buscarlo."}
          </p>
          {url && (
            <button
              type="button"
              onClick={() => {
                setBroken(false);
                passage.retry();
              }}
            >
              Reintentar fragmento
            </button>
          )}
        </div>
      ) : limited && passage.pending ? (
        <span role="status" data-first-focus data-passage-wait tabIndex={-1}>
          Preparando el fragmento…
        </span>
      ) : (
        timed && (
          <div className="clipExcerpt">
            <span role="status">
              {limited
                ? `${ended ? "Fin del momento" : "Momento"} · ${previewClock(range.inFrame, range.outFrame)}`
                : `Clip completo · ${clipTime(clip.frames)}`}
            </span>
            <button type="button" onClick={repeat}>
              <RotateCcw aria-hidden /> Repetir
            </button>
            {!excerptOnly && limited && (
              <button type="button" onClick={continueClip}>
                <Play aria-hidden />{" "}
                {range.outFrame < clip.frames
                  ? "Seguir con el clip"
                  : "Ver clip completo"}
              </button>
            )}
          </div>
        )
      )}
    </>
  );
}
