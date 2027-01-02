import { useLayoutEffect, useRef, useState } from "react";
import { Download, Eye, EyeOff, RotateCcw } from "lucide-react";
import { editionLabel, frameClock } from "./export-state";
import { HistoricalCaptionPlayer } from "./owner-captions";
import { Screening, TVManager } from "./screening";
import type { Project } from "./schemas/commands";
import "./export-comparison.css";

type Film = NonNullable<Project["output"]>;
const label = (o: Film) => "r" + o.revision + "-" + o.id;

type Side = "A" | "B";
type Health = "loading" | "ready" | "missing";
const statusOf = (v: HTMLVideoElement | null): Health =>
  v?.error ? "missing" : v && v.readyState >= 1 ? "ready" : "loading";
const listening = (v: HTMLVideoElement) => ({
  muted: v.muted,
  volume: v.volume,
  playbackRate: v.playbackRate,
  currentTime: v.currentTime,
});
function move(
  to: HTMLVideoElement,
  from: ReturnType<typeof listening>,
  seconds?: number,
) {
  to.muted = from.muted;
  to.volume = from.volume;
  to.playbackRate = from.playbackRate;
  if (seconds !== undefined) to.currentTime = seconds;
}

// The destination must already have metadata. No earlier publication can
// start playing behind a later one, even during a delayed play() promise.
function useComparison(key: string, aFilm: Film, bFilm?: Film) {
  const current = useRef<HTMLVideoElement>(null),
    earlier = useRef<HTMLVideoElement>(null);
  const active = useRef<HTMLVideoElement | null>(null);
  const serial = useRef(0);
  const buttons = useRef<HTMLDivElement>(null);
  const [shown, show] = useState("");
  const previous = !!bFilm && shown === key;
  const [notice, say] = useState("");
  const [health, setHealth] = useState<Record<Side, Health>>({
    A: "loading",
    B: "loading",
  });

  // Keep A playing when the viewer just opens the selector. A different
  // publication must stop it, even when the new render reuses the same MP4.
  const publication = [
    aFilm.revision,
    aFilm.id,
    aFilm.receipt?.final.sha256,
  ].join("/");
  useLayoutEffect(() => {
    const player = current.current!;
    return () => player.pause();
  }, [publication]);
  useLayoutEffect(() => {
    const a = current.current!,
      b = earlier.current;
    show("");
    say("");
    active.current = a;
    const sync = () => setHealth({ A: statusOf(a), B: statusOf(b) });
    function watch(v: HTMLVideoElement, other: HTMLVideoElement | null) {
      let point = listening(v);
      const remember = () => {
        if (v.readyState >= 1 && !v.error) point = listening(v);
      };
      const failed = () => {
        sync();
        if (v !== active.current || statusOf(other) !== "ready" || !other)
          return;
        const focus = document.activeElement;
        const restoreFocus =
          focus === v ||
          v.parentElement?.closest(".currentScreening")?.contains(focus) ||
          focus === buttons.current?.querySelector('[aria-pressed="true"]');
        ++serial.current;
        v.pause();
        other.pause();
        const within = point.currentTime < other.duration;
        try {
          move(other, point, within ? point.currentTime : 0);
        } catch {
          say("No se pudo recuperar el punto de reproducción.");
          return;
        }
        active.current = other;
        show(other === a ? "" : key);
        say(
          within
            ? "Se ha pausado la otra versión."
            : "La otra versión termina antes. Se ha vuelto al inicio.",
        );
        if (restoreFocus)
          buttons.current
            ?.querySelector<HTMLButtonElement>(
              other === a
                ? '[aria-keyshortcuts="A"]'
                : '[aria-keyshortcuts="B"]',
            )
            ?.focus({ preventScroll: true });
      };
      const progress = [
        "timeupdate",
        "seeked",
        "seeking",
        "volumechange",
        "ratechange",
      ];
      const loaded = () => {
        remember();
        sync();
      };
      progress.forEach((k) => v.addEventListener(k, remember));
      v.addEventListener("loadedmetadata", loaded);
      v.addEventListener("emptied", sync);
      v.addEventListener("error", failed);
      return () => {
        progress.forEach((k) => v.removeEventListener(k, remember));
        v.removeEventListener("loadedmetadata", loaded);
        v.removeEventListener("emptied", sync);
        v.removeEventListener("error", failed);
      };
    }
    sync();
    const cleanA = watch(a, b),
      cleanB = b && watch(b, a);
    return () => {
      cleanA();
      cleanB?.();
      ++serial.current;
      active.current = null;
      b?.pause();
    };
  }, [key]);

  function retry(side: Side) {
    const v = side === "A" ? current.current : earlier.current;
    say("");
    v?.load();
  }
  function restart() {
    ++serial.current;
    say("");
    for (const v of [current.current, earlier.current]) {
      if (!v || v.error) continue;
      v.pause();
      v.currentTime = 0;
    }
  }
  function switchTo(
    other: boolean,
    reason: "compare" | "cue" | "exit" = "compare",
  ): boolean {
    const a = current.current,
      b = earlier.current;
    if (!a || !b || !bFilm) return false;
    const [from, to] = other ? [a, b] : [b, a];
    if (statusOf(to) !== "ready") return false;
    if (active.current === to) return true;
    const moment = from.error ? 0 : from.currentTime;
    const frames = other ? bFilm.frames : aFilm.frames;
    const pastEnd = moment >= Math.min(frames / 30, to.duration);
    if (reason === "compare" && pastEnd) {
      say(
        "Esa versión termina antes de este punto. Retrocede o compara el inicio.",
      );
      return false;
    }
    const resume =
      reason === "compare" && !from.paused && !from.ended && !from.error;
    const turn = ++serial.current;
    from.pause();
    say("");
    try {
      move(
        to,
        listening(from),
        reason === "cue" ? undefined : pastEnd ? 0 : moment,
      );
      active.current = to;
      show(other ? key : "");
      if (resume)
        void to.play().catch(() => {
          if (
            serial.current === turn &&
            active.current === to &&
            to.paused &&
            !to.error
          )
            say("Pulsa reproducir para continuar en esta versión.");
        });
      return true;
    } catch {
      say(
        "No se pudo recuperar el mismo punto. Vuelve a intentarlo desde el inicio.",
      );
      return false;
    }
  }
  function exclusive(player: EventTarget) {
    if (!(player instanceof HTMLVideoElement)) return;
    if (player !== active.current) player.pause();
    else (player === current.current ? earlier : current).current?.pause();
  }
  return {
    current,
    earlier,
    buttons,
    previous,
    health,
    notice,
    switchTo,
    restart,
    exclusive,
    retry,
  };
}

// Two independent files share a viewing position only during a handoff.
// Keep a caption draft mounted on its own publication even while B is visible.
export function ExportComparison({
  p,
  native,
  media,
}: {
  p: Project;
  native: boolean;
  media: (p: Project, id: string) => string;
}) {
  const output = p.output!,
    currentLabel = label(output),
    publication = [currentLabel, output.receipt?.final.sha256].join("/");
  const films = new Map(
    [...(p.history ?? []), ...(p.archive?.films ?? [])]
      .filter((o) => label(o) !== currentLabel)
      .map((o) => [label(o), o] as const),
  );
  const repeats = new Set<number>();
  const revisions = new Set<number>([output.revision]);
  for (const film of films.values()) {
    if (revisions.has(film.revision)) repeats.add(film.revision);
    revisions.add(film.revision);
  }
  const [picked, pick] = useState<{ publication: string; id: string }>();
  const old =
    picked?.publication === publication ? films.get(picked.id) : undefined;
  const id = old ? label(old) : "";
  const key = [publication, id, old?.receipt?.final.sha256].join("/");
  const {
    current,
    earlier,
    buttons,
    previous,
    health,
    notice,
    switchTo,
    restart,
    exclusive,
    retry,
  } = useComparison(key, output, old);
  const [inspecting, inspect] = useState("");
  useLayoutEffect(() => {
    pick(undefined);
    inspect("");
  }, [publication]);
  const clear = !!old && inspecting === key;
  const playing = previous ? old! : output;
  const side = previous ? "B" : "A";
  // Bypass a pre-upgrade browser cache that may still contain the first
  // recording's location. The server checks legacy URLs too.
  const viewing = (id: string) => media(p, id) + "?view=1";
  const download = health[side] !== "missing" && (
    <a
      className={"btn primary" + (old ? " comparisonDownload" : "")}
      download={
        p.name +
        (old
          ? "-v" +
            playing.revision +
            (repeats.has(playing.revision) ? "-" + playing.id.slice(0, 8) : "")
          : "") +
        ".mp4"
      }
      href={viewing(playing.id)}
    >
      <Download aria-hidden />
      {old
        ? "Descargar " +
          side +
          " · " +
          (repeats.has(playing.revision)
            ? editionLabel(playing.revision, playing.id)
            : "Versión " + playing.revision)
        : "Descargar MP4 del proyecto · Versión " + playing.revision}
    </a>
  );
  const captions = old && p.archive?.captionFilms?.includes(id);
  const caption = (ext: string) => media(p, id.replace(/\.mp4$/, "." + ext));
  return (
    <div
      className="stack exportComparison"
      onPlayCapture={(e) => {
        exclusive(e.target);
        if (clear && e.target === (previous ? earlier : current).current)
          inspect("");
      }}
    >
      {films.size > 0 && (
        <label>
          Comparar con otra exportación
          <select
            value={id}
            onChange={(e) => {
              inspect("");
              if (previous) switchTo(false, "exit");
              pick({ publication, id: e.target.value });
            }}
          >
            <option value="">Solo versión actual</option>
            {[...films.values()]
              .sort((a, b) => b.revision - a.revision)
              .map((x) => (
                <option key={label(x)} value={label(x)}>
                  {repeats.has(x.revision)
                    ? editionLabel(x.revision, x.id) +
                      " · " +
                      (x.receipt?.effective ?? "otra")
                    : "Versión " + x.revision}{" "}
                  · {frameClock(x.frames)}
                </option>
              ))}
          </select>
        </label>
      )}
      {(["A", "B"] as const).map((side) => {
        const film = side === "A" ? output : old;
        return film && health[side] === "missing" ? (
          <div role="alert" key={side} className="actions">
            <small>
              No se pudo abrir la versión {film.revision} ({side}).
            </small>
            <button type="button" onClick={() => retry(side)}>
              Reintentar {side}
            </button>
          </div>
        ) : null;
      })}
      {old && (
        <div
          ref={buttons}
          className="exportChoices"
          role="group"
          aria-label="Comparar en el mismo instante"
          onKeyDown={(e) => {
            if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
            const letter = e.key.toLowerCase();
            if (letter === "a" || letter === "b") {
              e.preventDefault();
              switchTo(letter === "b");
            }
          }}
        >
          <div className="editionButtons">
            <button
              type="button"
              aria-pressed={!previous}
              aria-keyshortcuts="A"
              disabled={health.A !== "ready"}
              onClick={() => switchTo(false)}
            >
              A · Versión {output.revision}
            </button>
            <button
              type="button"
              aria-pressed={previous}
              aria-keyshortcuts="B"
              disabled={health.B !== "ready"}
              onClick={() => switchTo(true)}
            >
              B · Versión {old.revision}
            </button>
            <button
              type="button"
              onClick={restart}
              disabled={health.A !== "ready" && health.B !== "ready"}
              title="Comparar el inicio"
              aria-label="Comparar el inicio"
            >
              <RotateCcw aria-hidden="true" /> Inicio
            </button>
          </div>
          <div className="comparisonTools">
            <small role="status">
              {notice ||
                (health.A === "loading" || health.B === "loading"
                  ? "Abriendo la película…"
                  : "A es la actual. A y B cambian en el mismo segundo desde el inicio.")}
            </small>
            <button
              type="button"
              aria-pressed={clear}
              disabled={health[side] !== "ready"}
              onClick={() => {
                if (!clear) {
                  current.current?.pause();
                  earlier.current?.pause();
                }
                inspect(clear ? "" : key);
              }}
            >
              {clear ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
              {clear ? "Mostrar controles" : "Ocultar controles"}
            </button>
          </div>
        </div>
      )}
      <Screening
        p={p}
        src={viewing(output.id)}
        native={native}
        video={current}
        visible={!previous}
        inspect={clear}
      >
        {download}
      </Screening>
      {download && (
        <div className="stack">
          <div className="actions">
            <a
              className="btn"
              href="/ver-en-familia.html"
              download="ver-en-familia.html"
            >
              <Download aria-hidden /> Descargar visor familiar
            </a>
          </div>
          <small>
            Entrega el visor junto al MP4 elegido para que tu familia pueda
            marcar momentos sin conexión. Si te devuelven una respuesta para la
            versión actual, ábrela en Montaje → Respuesta familiar. Solo
            comparte una copia si quienes aparecen están de acuerdo. Una vez
            entregada, no podrás retirarla.
          </small>
        </div>
      )}
      {old && (
        <>
          <HistoricalCaptionPlayer
            key={key}
            projectId={p.id}
            output={old}
            src={viewing(old.id)}
            archivedTrack={captions ? caption("vtt") : undefined}
            video={earlier}
            visible={previous}
            onCue={() => switchTo(true, "cue")}
            ready={health.B === "ready"}
            inspect={clear}
          >
            {download}
          </HistoricalCaptionPlayer>
          {captions && (
            <div className="actions">
              {["srt", "vtt"].map((ext) => (
                <a
                  key={ext}
                  className="btn"
                  download={p.name + "-v" + old.revision + "." + ext}
                  href={caption(ext)}
                >
                  Subtítulos {ext.toUpperCase()}
                </a>
              ))}
            </div>
          )}
          {old.receipt?.final.passed && (
            <div>
              <small>Televisores · B · Versión {old.revision}</small>
              <TVManager projectId={p.id} output={old} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
