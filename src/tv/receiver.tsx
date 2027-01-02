import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowLeft,
  Captions,
  Check,
  ChevronRight,
  Clapperboard,
  LockKeyhole,
  LogOut,
  Moon,
  Play,
  RotateCcw,
  Tv,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import type { Film, Session, VoiceReplay } from "./contract";
import { Brand, clock, subtitles } from "./client";
import { sameVoiceReplay } from "./selection";
import { FamilyNight } from "./family-night";
import { playbackFrame, Player } from "./player";
import { progress, remote, useRemote, useSession } from "./remote";
import "./receiver.css";

type Ready = Extract<Session, { state: "ready" }>;

function Night() {
  return (
    <svg
      className="night"
      viewBox="0 0 1600 900"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden
    >
      <defs>
        <radialGradient id="sky" cx=".68" cy="1" r=".86">
          <stop stopColor="#f28551" />
          <stop offset=".43" stopColor="#843b3c" />
          <stop offset=".8" stopColor="#392328" />
          <stop offset="1" stopColor="#201c1d" />
        </radialGradient>
        <linearGradient id="sun" x2="0" y2="1">
          <stop stopColor="#ffdb96" />
          <stop offset="1" stopColor="#fd945e" />
        </linearGradient>
      </defs>
      <path fill="url(#sky)" d="M0 0h1600v900H0z" />
      <circle fill="url(#sun)" cx="815" cy="728" r="85" />
      <path
        fill="#743332"
        d="M0 630Q170 586 330 695T679 780T1020 711T1270 746Q1410 674 1600 592V900H0Z"
      />
      <path
        fill="#4d282a"
        d="M0 612Q160 651 356 736T820 827Q947 791 1100 739T1480 698L1600 647V900H0Z"
      />
      <path
        fill="#2e2023"
        d="M0 721Q268 694 511 810T1036 847Q1276 730 1370 748T1600 712V900H0Z"
      />
      <path
        fill="#1a1718"
        d="M0 800Q200 742 518 854T1149 877Q1370 789 1600 761V900H0Z"
      />
      {Array.from({ length: 60 }, (_, i) => (
        <circle
          key={i}
          fill="#ffe1ab"
          opacity={i % 3 === 0 ? 0.54 : 0.22}
          r={i % 4 === 0 ? 1.85 : 1.2}
          cx={(i * 661) % 1600}
          cy={(i * i * 73) % 620}
        />
      ))}
    </svg>
  );
}

function Pair({ data }: { data: Extract<Session, { state: "pair" }> }) {
  const local = location.hostname === "localhost";
  return (
    <main className="pair">
      <Night />
      <header>
        <Brand />
        <span>
          <LockKeyhole /> En casa
        </span>
      </header>
      <section>
        <div>
          <h1>
            Una noche <br />
            <i>en familia</i>
          </h1>
          <p>
            Quien tiene la película debe introducir este código en{" "}
            <b>Vincular TV</b> en el gestor de Heirloom TV.
          </p>
          <strong className="code">
            {data.code.slice(0, 3)} {data.code.slice(3)}
          </strong>
          <small>
            {data.requested ? "Solicitud enviada · " : ""}Válido durante{" "}
            {clock(data.seconds)}
          </small>
        </div>
        <aside>
          <QRCodeSVG
            title="Solicitar enlace"
            value={location.origin + "/#enlace=" + data.nonce}
            marginSize={4}
            level="M"
            size={384}
            fgColor="#211a1a"
          />
          <p>
            {local
              ? "QR para este equipo. En la TV, usa el código."
              : "Escanea con el móvil y confirma en el gestor de TV."}
          </p>
        </aside>
      </section>
    </main>
  );
}

function Request({ nonce }: { nonce: string }) {
  const [code, set] = useState("");
  useEffect(() => {
    history.replaceState(null, "", "/");
    remote<{ code: string }>({ action: "request", nonce })
      .then((r) => set(r.code))
      .catch(() => set("error"));
  }, [nonce]);
  return (
    <main className="neutral">
      <Night />
      <Brand />
      {code === "error" ? (
        <h1>Vuelve a escanear el QR de la TV.</h1>
      ) : (
        <>
          <h1>{code ? "Solicitud enviada" : "Enlazando…"}</h1>
          <p>
            Pide a quien gestiona la TV que confirme el código en Vincular TV.
          </p>
          <strong className="code">{code}</strong>
        </>
      )}
    </main>
  );
}

// A grant ID is random and unique to one approval on one screen. Keep only
// this marker, never a title, position, URL or credential. A new pairing
// cannot inherit the setting even if it uses the same screen name.
const captionKey = "heirloom.tv.captions";
function savedCaptionGrant() {
  try {
    return localStorage.getItem(captionKey);
  } catch {
    return null;
  }
}

// React detaches the ref before removing the shortcut. Preserve remote focus
// when this specific action was selected at the moment of withdrawal.
function replayFocus(button: HTMLButtonElement | null) {
  if (!button) return;
  return () => {
    if (document.activeElement === button)
      button.parentElement
        ?.querySelector<HTMLButtonElement>("[data-start]")
        ?.focus({ preventScroll: true });
  };
}

function resumeFrame(film: Film) {
  const position = progress.position(film);
  return position > 0 && position < film.frames ? position : 0;
}
function runtime(film: Film) {
  const frame = resumeFrame(film);
  return frame
    ? "Quedan " + clock((film.frames - frame) / 30)
    : clock(film.frames / 30);
}

type View =
  | "home"
  | "shelf"
  | "player"
  | "retry"
  | "finished"
  | "forget"
  | "program"
  | "review"
  | "checking"
  | "leave-program"
  | "program-end"
  | "stopped";
function Cinema({
  data,
  revalidate,
  exit,
  cc,
  setCaptions,
}: {
  data: Ready;
  revalidate: () => Promise<Session | undefined>;
  exit: (forget: boolean) => void;
  cc: boolean;
  setCaptions: (grant: string | null) => void;
}) {
  const [selected, select] = useState<string>();
  const [view, set] = useState<View>("home");
  const [start, from] = useState<{
    frame: number;
    playing: boolean;
    replay?: VoiceReplay;
  }>({ frame: 0, playing: true });
  const video = useRef<HTMLVideoElement>(null);
  const [ids, setIds] = useState<string[]>([]);
  const byId = new Map(data.films.map((f) => [f.id, f]));
  const program = ids.flatMap((id) => byId.get(id) ?? []);
  const lostGrant = program.length !== ids.length;
  const film =
    (selected && byId.get(selected)) ||
    progress.resume(data.films) ||
    data.films[0];
  const removed = !!selected && selected !== film?.id;
  const browsingProgram = view === "program" || view === "review";
  const keepView =
    browsingProgram || view === "stopped" || view === "program-end";
  const replayWithdrawn =
    start.replay &&
    ["checking", "player", "retry"].includes(view) &&
    !sameVoiceReplay(start.replay, film?.voiceReplay);
  const screen = lostGrant
    ? "stopped"
    : (removed && !keepView) || replayWithdrawn
      ? "home"
      : view;
  const position = film ? resumeFrame(film) : 0;
  useEffect(() => {
    if (screen !== view) set(screen);
    if (screen === "stopped" && ids.length) setIds([]);
    select(film?.id);
  }, [film?.id, screen, ids.length, view]);

  // Confirm the selected grants before starting a program or replay.
  // Leaving this view invalidates the continuation.
  useEffect(() => {
    if (screen !== "checking") return;
    let current = true;
    void revalidate().then((session) => {
      if (!current || document.hidden) return;
      if (start.replay) {
        const allowed =
          session?.state === "ready" &&
          sameVoiceReplay(
            start.replay,
            session.films.find((f) => f.id === selected)?.voiceReplay,
          );
        set((view) =>
          view === "checking" ? (allowed ? "player" : "home") : view,
        );
        return;
      }
      const allowed =
        session?.state === "ready" &&
        ids.length >= 2 &&
        ids.includes(selected ?? "") &&
        ids.every((id) => session.films.some((f) => f.id === id));
      set((view) => {
        if (view !== "checking") return view;
        return allowed ? "player" : "stopped";
      });
    });
    return () => {
      current = false;
    };
  }, [screen, selected, ids, revalidate, start.replay]);

  function play(frame: number) {
    from({ frame, playing: true });
    set("player");
  }
  function playProgram(id: string) {
    select(id);
    from({ frame: 0, playing: true });
    set("checking");
  }
  function leaveProgram() {
    setIds([]);
    set("shelf");
  }
  function back() {
    if (screen === "review") set("program");
    else if (screen === "leave-program") set("checking");
    else if (
      screen === "program" ||
      screen === "program-end" ||
      screen === "stopped"
    )
      leaveProgram();
    else if (
      ids.length &&
      (screen === "player" || screen === "retry" || screen === "checking")
    ) {
      if (screen === "player" && film && video.current?.readyState)
        from({
          frame: Math.min(
            film.frames - 1,
            Math.round(video.current.currentTime * 30),
          ),
          playing: !video.current.paused,
        });
      set("leave-program");
    } else if (screen === "forget") set("shelf");
    else if (screen === "home") finish();
    else {
      // Home renders before Player's cleanup. A quick exit after a seek
      // must focus the action for the frame visible now, even when the
      // receiver is still waiting for the next session response.
      if (screen === "player" && !start.replay && film && video.current) {
        const v = video.current;
        v.pause();
        const frame = playbackFrame(v, film);
        if (frame !== undefined) progress.record(film.id, frame, true);
      }
      set("home");
    }
  }
  useRemote(screen, back, browsingProgram ? undefined : film?.id);
  useEffect(() => {
    if (!history.state?.cinema) history.pushState({ cinema: true }, "", "/");
    function pop() {
      history.pushState({ cinema: true }, "", "/");
      back();
    }
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, [screen]);

  function finish() {
    exit(data.guest);
  }
  function forget() {
    exit(true);
  }

  if (screen === "program" || screen === "review")
    return (
      <FamilyNight
        films={data.films}
        program={program}
        review={screen === "review"}
        toggle={(id) => {
          setIds(
            ids.includes(id)
              ? ids.filter((chosen) => chosen !== id)
              : [...ids, id],
          );
          if (screen === "review") set("program");
        }}
        next={() =>
          screen === "program" ? set("review") : playProgram(ids[0])
        }
        back={back}
      />
    );
  if (screen === "checking")
    return (
      <main className="neutral">
        <Brand />
        <p role="status">
          {start.replay
            ? "Comprobando el fragmento…"
            : "Comprobando el programa…"}
        </p>
        <div data-row>
          <button data-start onClick={back}>
            <ArrowLeft /> Atrás
          </button>
        </div>
      </main>
    );
  if (screen === "leave-program")
    return (
      <main className="neutral">
        <Brand />
        <h1>¿Salir de la noche en familia?</h1>
        <p>El programa está en pausa.</p>
        <div data-row>
          <button data-start onClick={back}>
            <Play /> Seguir con el programa
          </button>
          <button onClick={leaveProgram}>
            <ArrowLeft /> Salir del programa
          </button>
        </div>
      </main>
    );
  if (screen === "stopped" || screen === "program-end")
    return (
      <main className="neutral">
        <Night />
        <Brand />
        <h1>
          {screen === "stopped"
            ? "El programa se ha detenido"
            : "Fin de la noche en familia"}
        </h1>
        {screen === "stopped" && (
          <p>No se pudo confirmar el acceso a todos los cortos.</p>
        )}
        <div data-row>
          {screen === "program-end" && (
            <button data-start onClick={finish}>
              Terminar
            </button>
          )}
          <button
            data-start={screen === "stopped" || undefined}
            onClick={leaveProgram}
          >
            <Clapperboard /> Volver a películas
          </button>
        </div>
      </main>
    );
  if (screen === "retry" && film)
    return (
      <main className="neutral">
        <Brand />
        <h1>{film.title}</h1>
        <p role="alert">
          Se interrumpió la película en {clock(start.frame / 30)}.
        </p>
        <div data-row>
          <button
            data-start
            onClick={() =>
              set(ids.length || start.replay ? "checking" : "player")
            }
          >
            <RotateCcw /> Reintentar
          </button>
          <button onClick={back}>
            <ArrowLeft /> Volver
          </button>
        </div>
      </main>
    );
  if (screen === "player" && film)
    return (
      <Player
        key={film.id}
        video={video}
        programPosition={
          ids.length
            ? "Noche en familia · " +
              (ids.indexOf(film.id) + 1) +
              " de " +
              ids.length
            : undefined
        }
        film={film}
        start={start.frame}
        playing={start.playing}
        replay={start.replay}
        interrupted={(frame, playing) => {
          from({ ...start, frame, playing });
          set("retry");
        }}
        leave={back}
        end={() => {
          if (start.replay) return set("home");
          if (!ids.length) return set("finished");
          const next = ids[ids.indexOf(film.id) + 1];
          if (next) playProgram(next);
          else {
            setIds([]);
            set("program-end");
          }
        }}
        cc={cc}
        toggle={() => setCaptions(cc ? null : film.id)}
        captionsReady={() => setCaptions(film.id)}
      />
    );
  if (screen === "forget")
    return (
      <main className="neutral">
        <Brand />
        <h1>¿Desvincular esta TV?</h1>
        <p>Se borrarán de esta pantalla las películas y el progreso.</p>
        <div data-row>
          <button data-start onClick={back}>
            Cancelar
          </button>
          <button onClick={forget}>Desvincular</button>
        </div>
      </main>
    );
  if (screen === "shelf")
    return (
      <main className="shelf">
        <header>
          <Brand />
          <span>
            <Tv />
            {data.name}
          </span>
        </header>
        <div className="shelf-title">
          <h1>Películas en casa</h1>
          {data.films.length > 1 && (
            <div data-row>
              <button onClick={() => set("program")}>
                <Moon aria-hidden /> Noche en familia
              </button>
            </div>
          )}
        </div>
        <div className="list">
          {data.films.map((f) => (
            <div key={f.id} data-row>
              <button
                data-start={film.id === f.id ? true : undefined}
                onClick={() => {
                  select(f.id);
                  set("home");
                }}
              >
                <img src={"/watch/" + f.id + "/" + f.cover + ".jpg"} alt="" />
                <span>
                  {f.title}
                  <small>
                    Versión {f.revision} · {runtime(f)}
                  </small>
                </span>
                {f.id === film.id ? <Check /> : <ChevronRight />}
              </button>
            </div>
          ))}
          <div data-row>
            <button data-start={film ? undefined : true} onClick={back}>
              <ArrowLeft /> Volver
            </button>
            <button onClick={() => set("forget")}>
              <LogOut /> Desvincular
            </button>
          </div>
        </div>
      </main>
    );
  if (!film)
    return (
      <main className="neutral">
        <Night />
        <Brand />
        <h1>{data.name}</h1>
        <p>
          Todo listo. Desde el gestor de Heirloom TV podéis elegir la primera
          película para esta pantalla.
        </p>
        <div data-row>
          <button data-start onClick={() => set("forget")}>
            <LogOut />
            Desvincular
          </button>
        </div>
      </main>
    );
  const replay = film.voiceReplay;
  const poster = "/watch/" + film.id + "/" + film.cover + ".jpg";
  if (screen === "finished")
    return (
      <main className="neutral finish">
        <img className="poster" alt="" src={poster} />
        <Brand />
        <h1>{film.title}</h1>
        <div data-row>
          <button data-start onClick={() => play(0)}>
            <RotateCcw />
            Volver a ver
          </button>
          {data.films.length > 1 && (
            <button onClick={() => set("shelf")}>Otra película</button>
          )}
          <button onClick={finish}>Terminar</button>
        </div>
      </main>
    );
  return (
    <main className="home">
      <img key={poster} className="poster" alt="" src={poster} />
      <header>
        <Brand />
        <div data-row>
          <button className="device" onClick={() => set("shelf")}>
            <Tv />
            {data.guest ? "Invitados" : data.name}
          </button>
        </div>
      </header>
      <section className="title">
        <h1 className={film.title.length > 28 ? "long" : ""}>{film.title}</h1>
        <p>
          {runtime(film)} <span>·</span> Versión {film.revision}{" "}
          {film.subtitles && (
            <>
              {" "}
              <span>·</span> <Captions aria-hidden />{" "}
              {subtitles(film.captionLanguage)}
            </>
          )}
        </p>
        <div data-row>
          <button data-start onClick={() => play(position)}>
            <Play fill="currentColor" />
            {position ? "Continuar" : "Ver juntos"}
          </button>
          {replay && (
            <button
              ref={replayFocus}
              onClick={() => {
                from({
                  frame: replay.start,
                  playing: true,
                  replay,
                });
                set("checking");
              }}
            >
              <RotateCcw /> Volver a la voz
            </button>
          )}
          {position > 0 && (
            <button onClick={() => play(0)}>
              <RotateCcw />
              Desde el principio
            </button>
          )}
          {data.films.length > 1 && (
            <button onClick={() => set("shelf")}>
              <Clapperboard />
              Películas ({data.films.length})
            </button>
          )}
          {data.guest && (
            <button onClick={forget}>
              <LogOut />
              Salir
            </button>
          )}
        </div>
      </section>
      {film.chapters.length > 0 && (
        <section className="moments">
          <h2>Volver a un momento</h2>
          <div data-row>
            {film.chapters.map((chapter, i) => (
              <button key={film.id + i} onClick={() => play(chapter.start)}>
                <img src={"/watch/" + film.id + "/" + i + ".jpg"} alt="" />
                <span>{chapter.title}</span>
                <small>{clock(chapter.start / 30)}</small>
              </button>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

type Mode = "active" | "rest" | "leaving" | "unconfirmed";

function Neutral({
  mode,
  resume,
}: {
  mode: Exclude<Mode, "active"> | "offline";
  resume: () => void;
}) {
  useRemote(mode, () => {});
  return (
    <main className="neutral">
      <Night />
      <Brand />
      {mode === "leaving" ? (
        <p role="status">Desvinculando…</p>
      ) : (
        <>
          {mode === "offline" && (
            <>
              <h1>Sin conexión</h1>
              <p>
                Comprueba la conexión de la TV. El equipo donde vinculaste esta
                pantalla debe estar encendido con Heirloom TV abierto.
                Volveremos a conectar automáticamente.
              </p>
            </>
          )}
          {mode === "unconfirmed" && (
            <p role="alert">
              No se pudo confirmar la desvinculación. Comprueba la conexión o
              retira el acceso desde el gestor de TV.
            </p>
          )}
          <div data-row>
            <button data-start onClick={resume}>
              {mode === "rest" ? "Volver a Heirloom" : "Reintentar"}
            </button>
          </div>
        </>
      )}
    </main>
  );
}

function Receiver() {
  // A reconnect can remount Cinema. Keep a deliberate exit above that boundary,
  // and stop renewing a guest lease as soon as the viewer chooses to leave.
  const [mode, setMode] = useState<Mode>(() =>
    history.state?.unlink
      ? "unconfirmed"
      : history.state?.rest
        ? "rest"
        : "active",
  );
  const { session, retry, revalidate } = useSession(mode === "active");
  const [captionGrant, saveGrant] = useState(savedCaptionGrant);
  const ready =
    typeof session !== "string" && session.state === "ready"
      ? session
      : undefined;
  const cc = !!ready?.films.some((film) => film.id === captionGrant);
  function setCaptions(grant: string | null) {
    if (grant && grant === captionGrant) return;
    saveGrant(grant);
    try {
      if (grant && ready && !ready.guest)
        localStorage.setItem(captionKey, grant);
      else localStorage.removeItem(captionKey);
    } catch {
      // Keep guest preferences and storage-disabled browsers in memory.
    }
  }
  useEffect(() => {
    // An offline response says nothing about the current grants.
    if (typeof session !== "string" && captionGrant && !cc) setCaptions(null);
  }, [session, captionGrant, cc]);
  function resume() {
    retry();
    history.replaceState({ cinema: true }, "", "/");
    setMode("active");
  }
  async function exit(forget: boolean) {
    history.replaceState(forget ? { unlink: true } : { rest: true }, "", "/");
    if (!forget) return setMode("rest");
    setCaptions(null);
    setMode("leaving");
    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(), 4500);
    try {
      await remote(
        { action: "forget" },
        { signal: request.signal, keepalive: true },
      );
      resume();
    } catch {
      setMode("unconfirmed");
    } finally {
      clearTimeout(timeout);
    }
  }
  if (mode !== "active")
    return (
      <Neutral
        mode={mode}
        resume={mode === "rest" ? resume : () => void exit(true)}
      />
    );
  if (session === "offline") return <Neutral mode="offline" resume={retry} />;
  if (session === "waiting")
    return (
      <main className="neutral">
        <Night />
        <Brand />
        <p>Conectando…</p>
      </main>
    );
  if (session.state === "pair") return <Pair data={session} />;
  return (
    <Cinema
      data={session}
      revalidate={revalidate}
      exit={exit}
      cc={cc}
      setCaptions={setCaptions}
    />
  );
}
const nonce = location.hash.match(/^#enlace=([a-f0-9]{64})$/)?.[1];
createRoot(document.getElementById("app")!).render(
  nonce ? <Request nonce={nonce} /> : <Receiver />,
);
