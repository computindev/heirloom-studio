import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowLeft,
  Captions,
  Check,
  ChevronRight,
  Clapperboard,
  LockKeyhole,
  LogOut,
  Play,
  RotateCcw,
  Tv,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import type { Session } from "./contract";
import { Brand, clock } from "./client";
import { Player } from "./player";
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
            En Studio, abre <b>Gestionar pantallas</b> e introduce este código.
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
              : "Escanea con el móvil y confirma en Studio."}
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
          <p>Confirma el código en Gestionar pantallas en Studio.</p>
          <strong className="code">{code}</strong>
        </>
      )}
    </main>
  );
}

type View = "home" | "shelf" | "player" | "finished" | "forget";
function Cinema({
  data,
  exit,
}: {
  data: Ready;
  exit: (forget: boolean) => void;
}) {
  const [selected, select] = useState<string>();
  const [view, set] = useState<View>("home");
  const [start, from] = useState(0);
  const [cc, toggle] = useState(false);
  const film = data.films.find((f) => f.id === selected) ?? data.films[0];
  const removed = !!selected && selected !== film?.id;
  const screen = removed ? "home" : view;
  const position = film ? progress.position(film) : 0;
  const resume = film && position > 0 && position < film.frames;
  useEffect(() => {
    if (removed) set("home");
    select(film?.id);
  }, [film?.id, removed]);

  function play(frame: number) {
    from(frame);
    set("player");
  }
  function back() {
    if (screen === "forget") set("shelf");
    else if (screen === "home") finish();
    else set("home");
  }
  useRemote(screen, back, film?.id);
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

  if (screen === "player" && film)
    return (
      <Player
        film={film}
        start={start}
        leave={() => set("home")}
        end={() => set("finished")}
        cc={cc}
        toggle={() => toggle(!cc)}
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
        <h1>Películas en casa</h1>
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
                    Versión {f.revision} · {clock(f.frames / 30)}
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
        <p>Todo listo. Comparte una película desde Studio para verla aquí.</p>
        <div data-row>
          <button data-start onClick={() => set("forget")}>
            <LogOut />
            Desvincular
          </button>
        </div>
      </main>
    );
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
          {resume
            ? "Quedan " + clock((film.frames - position) / 30)
            : clock(film.frames / 30)}{" "}
          <span>·</span> Versión {film.revision}{" "}
          {film.subtitles && <Captions aria-label="Con subtítulos" />}
        </p>
        <div data-row>
          <button data-start onClick={() => play(resume ? position : 0)}>
            <Play fill="currentColor" />
            {resume ? "Continuar" : "Ver juntos"}
          </button>
          {resume && (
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
  mode: Exclude<Mode, "active">;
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
          {mode === "unconfirmed" && (
            <p role="alert">
              No se pudo confirmar la desvinculación. Comprueba la conexión o
              retira el acceso desde Studio.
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
  const { session, retry } = useSession(mode === "active");
  function resume() {
    retry();
    history.replaceState({ cinema: true }, "", "/");
    setMode("active");
  }
  async function exit(forget: boolean) {
    history.replaceState(forget ? { unlink: true } : { rest: true }, "", "/");
    if (!forget) return setMode("rest");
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
  if (session === "waiting" || session === "offline")
    return (
      <main className="neutral">
        <Night />
        <Brand />
        {session === "waiting" ? (
          <p>Conectando…</p>
        ) : (
          <>
            <h1>Sin conexión</h1>
            <p>
              Comprueba la red y el equipo de casa. Volveremos a conectar
              automáticamente.
            </p>
            <button autoFocus onClick={retry}>
              Reintentar
            </button>
          </>
        )}
      </main>
    );
  if (session.state === "pair") return <Pair data={session} />;
  return <Cinema data={session} exit={exit} />;
}
const nonce = location.hash.match(/^#enlace=([a-f0-9]{64})$/)?.[1];
createRoot(document.getElementById("app")!).render(
  nonce ? <Request nonce={nonce} /> : <Receiver />,
);
