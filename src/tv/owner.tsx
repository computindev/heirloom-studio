import { Fragment, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useIsFetching,
  useIsMutating,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowUpRight,
  Film,
  FolderOpen,
  Gift,
  LockKeyhole,
  Plus,
  ShieldCheck,
  Tv,
} from "lucide-react";
import type {
  Candidate,
  Dashboard,
  Edition,
  Entrust,
  OwnerAction,
  Publish,
  Publication,
  VoiceReplay,
} from "./contract";
import { Arrivals, Folder, PermissionDays, type Admit } from "./arrivals";
import {
  defaultPairTitle,
  matchName,
  validPairTitle,
  sameExport,
  uniqueScreen,
} from "./selection";
import { CaptionChoice } from "./caption-choice";
import { Brand, clock, localDate, post, RequestError } from "./client";
import "./owner.css";

type Device = Dashboard["screens"][number];
type Access = Extract<
  OwnerAction,
  { action: "approve" | "withdraw" | "revoke" | "show-pair" }
>;
type Send = (input: Access) => void;
type Delivery = Publish | Entrust | Admit;
type ShareFilm = (input: Edition, days: Publish["days"]) => void;
const manage = location.pathname + "manage";
const [project, revision, artifactId] = location.hash.slice(1).split("/");
function fromStudio(candidates: Candidate[]) {
  const matches = candidates.filter(
    (c) =>
      c.project === project &&
      String(c.revision) === revision &&
      (artifactId === undefined || c.artifactId === artifactId),
  );
  return matches.length === 1 ? matches[0] : undefined;
}
const key = (item: Candidate) =>
  [
    item.project,
    item.revision,
    item.artifactId,
    item.sha256,
    item.captionSha256,
    item.playbackOnly,
  ].join("-");

function Pair({ data, send }: { data: Dashboard; send: Send }) {
  const [code, setCode] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        send({
          action: "approve",
          code,
          name: String(fields.get("name")).trim(),
          guest: fields.has("guest"),
        });
      }}
    >
      <span className="eyebrow">Nueva pantalla</span>
      <h2>Vincular una TV</h2>
      <p>
        Abre{" "}
        <a href={data.address} target="_blank" rel="noreferrer">
          {data.address}
          <ArrowUpRight />
        </a>{" "}
        {data.address.startsWith("https:")
          ? "en el navegador de la TV, en tu misma red."
          : "en este equipo. Para verlo en la TV puedes usar HDMI."}
      </p>
      {data.requests.map((n) => (
        <button
          key={n}
          className="request"
          type="button"
          onClick={() => setCode(n)}
        >
          Solicitud por QR · Usar {n}
        </button>
      ))}
      <div className="two">
        <label>
          Código de la TV
          <input
            value={code}
            onChange={(e) =>
              setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
            }
            inputMode="numeric"
            placeholder="6 cifras"
            required
            pattern="[0-9]{6}"
            autoComplete="off"
          />
        </label>
        <label>
          Nombre de la pantalla
          <input
            name="name"
            placeholder="Sala de los abuelos"
            required
            maxLength={42}
            pattern=".*\S.*"
          />
        </label>
      </div>
      {data.shelf?.relay ? (
        <p>
          Usa un nombre distinto para cada TV. La vinculación dura un año. El
          permiso para ver la película se elige por separado.
        </p>
      ) : (
        <>
          <label className="check">
            <input type="checkbox" name="guest" /> Sesión de invitados
          </label>
          <p>
            Para invitados, vuelve a la TV en cinco minutos y deja su ventana
            visible. La sesión termina al salir, tras 20 segundos sin conexión o
            al cabo de dos horas. Las demás pantallas quedan vinculadas por un
            año.
          </p>
        </>
      )}
      <button className="primary">
        <ShieldCheck /> Autorizar pantalla
      </button>
      <small>
        Comprueba que el código coincide. La pantalla empezará vacía.
      </small>
    </form>
  );
}

function Cover({
  c,
  busy,
  expanded,
}: {
  c: Candidate;
  busy: boolean;
  expanded: boolean;
}) {
  const [visible, open] = useState(expanded);
  const [chapters, includeChapters] = useState(false);
  const {
    data: images,
    isFetching,
    isError,
  } = useQuery({
    queryKey: ["cover", key(c)],
    queryFn: ({ signal }) =>
      post<string[]>(
        manage,
        {
          action: "preview",
          project: c.project,
          artifactId: c.artifactId,
          revision: c.revision,
          sha256: c.sha256,
        },
        { signal },
      ),
    enabled: visible && !busy,
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  });
  return (
    <details open={visible} onToggle={(e) => open(e.currentTarget.open)}>
      <summary>
        {c.playbackOnly ? "Vista previa de la portada" : "Portada y capítulos"}
      </summary>
      {c.playbackOnly ? (
        <p>
          Este archivo no tiene un montaje asociado. Se usará el fotograma
          central como portada.
        </p>
      ) : (
        <>
          <p>Elige un fotograma para la portada.</p>
          <label className="check">
            <input
              type="checkbox"
              name="chapters"
              checked={chapters}
              onChange={(e) => includeChapters(e.target.checked)}
            />{" "}
            Incluir capítulos
          </label>
        </>
      )}
      {isFetching && <p role="status">Comprobando los fotogramas…</p>}
      {isError && (
        <p role="alert">
          No se pudo verificar la película. Comprueba la exportación e inténtalo
          de nuevo.
        </p>
      )}
      {c.playbackOnly
        ? images && <img alt="Portada" width="100%" src={images[0]} />
        : ["El comienzo", "Segundo acto", "El final"].map((title, i) => (
            <div key={i} className="chapter">
              {images && <img alt="" src={images[i]} />}
              <input
                type="radio"
                name="cover"
                aria-label={"Portada " + (i + 1)}
                value={i}
                defaultChecked={i === 1}
              />
              <input
                name={"part" + i}
                aria-label={"Capítulo " + (i + 1)}
                maxLength={32}
                defaultValue={title}
                required
                disabled={!chapters}
              />
            </div>
          ))}
    </details>
  );
}

function Share({
  busy,
  screen,
  candidates,
  initial,
  publish,
}: {
  publish: ShareFilm;
  screen?: Device;
  candidates: Candidate[];
  busy: boolean;
  initial?: Candidate;
}) {
  const [chosen, choose] = useState(() => (initial ? key(initial) : ""));
  const fetchingCover = useIsFetching({ queryKey: ["cover"] });
  const reviewing = useIsMutating({ mutationKey: ["caption-review"] });
  const pending = fetchingCover || reviewing;
  const c = candidates.find((c) => key(c) === chosen);
  if (!candidates.length)
    return (
      <p>
        Exporta otra película en Studio para añadirla aquí. Solo se ofrecen
        versiones con el MP4 verificado.
      </p>
    );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        if (!c || pending || busy || (!screen && !fields.has("permanent")))
          return;
        const local = fields.has("localGeneration");
        const generation = Number(fields.get("localGeneration"));
        if (local && (!screen || generation !== c.ownerCaptionGeneration))
          return;
        const consent = event.currentTarget.elements.namedItem("permanent");
        if (consent instanceof HTMLInputElement) consent.checked = false;
        const text = (key: string) => String(fields.get(key)).trim();
        publish(
          {
            project: c.project,
            artifactId: c.artifactId,
            revision: c.revision,
            sha256: c.sha256,
            title: text("title"),
            chapters: fields.has("chapters")
              ? [text("part0"), text("part1"), text("part2")]
              : [],
            cover: Number(fields.get("cover")) as Publish["cover"],
            subtitles: local || fields.has("cc"),
            ...(local
              ? {
                  ownerCaptionGeneration: generation,
                  captionSha256: text("localDigest"),
                }
              : fields.has("cc") && c.captionSha256
                ? { captionSha256: c.captionSha256 }
                : {}),
            quality: fields.get("quality") === "light" ? "light" : "original",
          },
          Number(fields.get("days") ?? 1) as Publish["days"],
        );
      }}
    >
      <fieldset disabled={busy}>
        <h3>
          {screen
            ? "Mostrar en esta pantalla"
            : "Elige la edición que vas a entregar"}
        </h3>
        <label>
          Exportación de Studio
          <select
            value={c ? key(c) : ""}
            onChange={(e) => choose(e.target.value)}
            required
          >
            <option disabled value="">
              Elige una película y su versión
            </option>
            {candidates.map((o) => (
              <option value={key(o)} key={key(o)}>
                {o.title} · v{o.revision} · {clock(o.frames / 30)}
                {o.playbackOnly && " · " + o.artifactId.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
        {c && (
          <Fragment key={key(c)}>
            <section>
              <label>
                Título en la TV
                <input
                  required
                  name="title"
                  defaultValue={c.title}
                  maxLength={64}
                />
              </label>
              <Cover c={c} busy={busy} expanded={!screen} />
              <CaptionChoice candidate={c} manage={manage} screen={!!screen} />
              <label>
                {screen ? "Copia para la TV" : "Calidad de la copia"}
                <select name="quality" defaultValue="original">
                  <option value="original">Calidad original</option>
                  <option value="light">Copia ligera · hasta 720p</option>
                </select>
              </label>
            </section>
            {screen && !screen.guest && <PermissionDays />}
            {screen ? (
              <p className="consent">
                <strong>{screen.name} verá esta versión.</strong> Los cambios
                futuros requieren tu aprobación. La copia local dejará de estar
                disponible al vencer el permiso o al desvincular la TV. No
                podrás retirar copias que guarden fuera de Heirloom.
              </p>
            ) : (
              <label className="consent check">
                <input type="checkbox" name="permanent" required />
                Quiero entregar una copia permanente. La otra casa podrá
                guardarla y decidir en qué pantallas se ve.
              </label>
            )}
            <button className="primary" disabled={!!pending}>
              {screen ? (
                <>
                  <Tv /> Compartir con {screen.name}
                </>
              ) : (
                <>
                  <Gift /> Preparar copia permanente
                </>
              )}
            </button>
          </Fragment>
        )}
      </fieldset>
    </form>
  );
}

function ReplayChoice({
  grant,
  screen,
  range,
}: {
  grant: Publication;
  screen: string;
  range: VoiceReplay;
}) {
  const client = useQueryClient();
  const mutationKey = ["voice-replay", grant.film.id];
  // A different screen can be open while this grant is being checked.
  const pending = useIsMutating({ mutationKey, exact: true }) > 0;
  const change = useMutation({
    mutationKey,
    mutationFn: (input: Extract<OwnerAction, { action: "voice-replay" }>) =>
      post(manage, input),
    onSettled: () => client.invalidateQueries({ queryKey: ["house"] }),
  });
  return (
    <>
      <small>
        Respuesta en la película · {clock(range.start / 30)}–
        {clock(range.end / 30)}. Incluye hasta un segundo antes de la voz.
      </small>
      <button
        className="replay-choice"
        disabled={pending}
        onClick={() =>
          change.mutate({
            action: "voice-replay",
            screen,
            film: grant.film.id,
            replay: grant.film.voiceReplay ? null : range,
            replayRevision: grant.replayRevision ?? 0,
          })
        }
      >
        {grant.film.voiceReplay
          ? "Retirar Volver a la voz"
          : "Ofrecer Volver a la voz"}
      </button>
      {pending && <small role="status">Guardando la elección…</small>}
      {change.isError && (
        <small role="alert">
          {change.error instanceof RequestError && change.error.status === 409
            ? "La elección cambió en otra pestaña. Revisa el estado de esta pantalla."
            : "No se pudo guardar la elección. Comprueba la película y el permiso de esta pantalla."}
        </small>
      )}
    </>
  );
}

function PrivateChoice({
  screen,
  data,
  send,
}: {
  screen: Device;
  data: Dashboard;
  send: Send;
}) {
  const [chosen, choose] = useState("");
  const [title, setTitle] = useState(defaultPairTitle);
  if (screen.guest || data.pairs === undefined) return null;
  if (data.pairs === null)
    return (
      <p role="alert">
        No se pudieron consultar las películas privadas de este Mac. Comprueba
        la biblioteca en Studio.
      </p>
    );
  const elsewhere = data.screens.filter(
    (s) => s.id !== screen.id && s.grants.some((g) => g.privatePair),
  );
  if (!data.pairs.length && !elsewhere.length) return null;
  const current = data.pairs.find((p) => p.choice === chosen);
  const name = title.trim();
  const collision = screen.grants.some((g) => matchName(g.film.title, name));
  return (
    <>
      <hr />
      <h3>Dos grabaciones</h3>
      {elsewhere.map((s) => (
        <p key={s.id}>
          {s.grants
            .filter((g) => g.privatePair)
            .map((g) => "Copia " + g.privatePair)
            .join(", ")}{" "}
          · {s.name}. Para cambiar de pantalla, retira primero el permiso de esa
          TV.
        </p>
      ))}
      {!data.pairs.length ? null : !uniqueScreen(data.screens, screen.name) ? (
        <p>
          Hay varias pantallas con este nombre. Desvincula las que se llaman
          igual y vuelve a vincularlas con nombres distintos antes de mostrar
          una película privada.
        </p>
      ) : (
        <>
          <label>
            Película privada en este Mac
            <select
              value={current?.choice ?? ""}
              onChange={(e) => {
                choose(e.target.value);
                setTitle(defaultPairTitle);
              }}
            >
              <option value="">Elige una copia guardada</option>
              {data.pairs.map((p) => (
                <option key={p.choice} value={p.choice}>
                  Copia {p.number} · {clock(p.frames / 30)}
                </option>
              ))}
            </select>
          </label>
          {current && (
            <>
              <label>
                Título visible en esta TV
                <input
                  required
                  maxLength={64}
                  autoComplete="off"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  aria-invalid={!validPairTitle(name) || collision}
                  aria-describedby="pairTitleHelp"
                />
              </label>
              <small id="pairTitleHelp">
                {collision
                  ? "Ya hay una película con ese título en esta TV. Escribe otro para distinguirlas."
                  : !validPairTitle(name)
                    ? "Escribe un título breve para la TV."
                    : "Elige un título que quieras compartir con quienes vean esta pantalla."}
              </small>
              <p className="consent">
                Esta TV podrá ver y oír ambos fragmentos, incluidos los nombres
                y las fechas que aparezcan en ellos. El permiso termina antes si
                quitas la copia del Mac o termina la vinculación de la TV. No
                podrás recuperar lo que alguien guarde fuera de Heirloom.
              </p>
              <button
                type="button"
                className="primary"
                onClick={() =>
                  send({
                    action: "show-pair",
                    screen: screen.id,
                    choice: current.choice,
                    title: name,
                  })
                }
                disabled={collision || !validPairTitle(name)}
              >
                Mostrar Copia {current.number} en {screen.name} hasta 24 horas
              </button>
            </>
          )}
        </>
      )}
    </>
  );
}

function Profile({
  busy,
  screen,
  data,
  send,
  publish,
  arrivals,
}: {
  arrivals: () => void;
  publish: ShareFilm;
  screen: Device;
  busy: boolean;
  data: Dashboard;
  send: Send;
}) {
  const remaining = data.candidates.filter(
    (c) => !screen.grants.some((g) => sameExport(g, c)),
  );
  const [confirm, setConfirm] = useState(false);
  const privateFilms =
    !screen.guest &&
    (data.pairs?.length ||
      data.screens.some((s) => s.grants.some((g) => g.privatePair)));
  return (
    <>
      <span className="eyebrow">
        {screen.guest ? "Invitados" : "Familia"} · Hasta el{" "}
        {localDate(screen.expires)}
      </span>
      <h2>{screen.name}</h2>
      {screen.guest && (
        <p>
          {screen.awaitingGuest
            ? "Vuelve a la pestaña de la TV antes de que pasen cinco minutos desde la autorización. Mientras tanto, puedes preparar la película aquí."
            : "Deja la ventana de la TV visible. Si se oculta o se desconecta durante 20 segundos, la sesión termina."}
        </p>
      )}
      {screen.grants.length === 0 ? (
        <p>
          {data.shelf?.relay
            ? "Esta TV no tiene permiso para ver la película."
            : "Aún no has compartido ninguna película."}
        </p>
      ) : (
        screen.grants.map((grant) => {
          const { film: f, artifactId, rendition } = grant;
          const range =
            f.voiceReplay ??
            (artifactId &&
              data.candidates.find((c) => sameExport(grant, c))?.voiceReplay);
          return (
            <div className="grant" key={f.id}>
              <Film />
              <div>
                <strong>
                  {f.title}
                  {grant.privatePair && " · Copia " + grant.privatePair}
                </strong>
                <small>
                  Versión {f.revision}
                  {artifactId && " · " + artifactId.slice(0, 8)}
                  {rendition && " · Copia ligera"}
                  {f.subtitles && " · Con subtítulos"} · Hasta el{" "}
                  {localDate(f.expires)}
                </small>
                {range && (
                  <ReplayChoice
                    screen={screen.id}
                    grant={grant}
                    range={range}
                  />
                )}
              </div>
              <button
                onClick={() =>
                  send({ action: "withdraw", screen: screen.id, film: f.id })
                }
              >
                Retirar
              </button>
            </div>
          );
        })
      )}
      <PrivateChoice screen={screen} data={data} send={send} />
      {(data.shelf || remaining.length > 0 || !privateFilms) && <hr />}
      {data.shelf ? (
        <button onClick={arrivals}>
          <Film />{" "}
          {data.shelf.relay
            ? screen.grants.length
              ? "Ver edición"
              : "Dar permiso"
            : "Añadir una película recibida"}
        </button>
      ) : !remaining.length && privateFilms ? null : (
        <Share
          publish={publish}
          busy={busy}
          screen={screen}
          candidates={remaining}
          initial={fromStudio(data.candidates)}
        />
      )}
      <hr />
      <p>
        {data.shelf?.relay
          ? "Retirar el permiso detiene la película y borra el progreso solo en esta TV. Las demás conservan sus permisos."
          : privateFilms
            ? "Retirar el permiso detiene la película y elimina el progreso de esta pantalla. La película privada se conserva en este Mac."
            : "Al retirar el permiso se eliminan la copia para esta pantalla y su progreso. Para cambiar sus subtítulos, vuelve a compartir la película después de retirarla."}{" "}
        Las copias guardadas fuera de Heirloom no se pueden retirar.
      </p>
      {confirm ? (
        <div className="confirm">
          <button
            className="danger"
            onClick={() => send({ action: "revoke", screen: screen.id })}
          >
            Confirmar desvinculación
          </button>
          <button onClick={() => setConfirm(false)}>Cancelar</button>
        </div>
      ) : (
        <button className="danger" onClick={() => setConfirm(true)}>
          Desvincular pantalla
        </button>
      )}
    </>
  );
}

function Preparation({
  data,
  request,
}: {
  data: Dashboard;
  request: Delivery | undefined;
}) {
  const panel = useRef<HTMLDivElement>(null);
  // Bring feedback into view after the long share form. A poll in another
  // tab, or switching the selected screen, must never move the owner.
  useEffect(() => {
    if (request) panel.current?.scrollIntoView({ block: "nearest" });
  }, [request]);
  const job = data.preparing ?? request;
  if (!job) return null;
  const screen = "screen" in job ? job.screen : undefined;
  const destination = data.screens.find((s) => s.id === screen);
  const light = "quality" in job && job.quality === "light";
  const encoding = data.preparing;
  const showProgress =
    light && encoding && encoding.frames > 0 && encoding.done < encoding.frames;
  const verifying =
    encoding && encoding.frames > 0 && encoding.done === encoding.frames;
  return (
    <div className="preparation" ref={panel}>
      <strong role="status">
        {light && !verifying
          ? "Preparando copia ligera"
          : "Verificando película y portada"}{" "}
        {destination ? "para " + destination.name : "para otra casa"}…
      </strong>
      {showProgress && (
        <div>
          <progress
            aria-label={
              "Copia ligera para " + (destination?.name ?? "otra casa")
            }
            max={encoding.frames}
            value={encoding.done}
          />
          <span>{Math.floor((100 * encoding.done) / encoding.frames)} %</span>
        </div>
      )}
      <small>
        {destination
          ? "La TV la recibirá al terminar."
          : "Aquí aparecerá la carpeta lista para llevar."}{" "}
        Mantén abierta la pestaña donde iniciaste la copia.
      </small>
    </div>
  );
}

function Manager() {
  const [selected, select] = useState<string>();
  const [preferredScreen, prefer] = useState<string>();
  // Keep the initiating tab's result even when another screen is selected or
  // the original screen is revoked during a long copy.
  const client = useQueryClient();
  const publication = useMutation({
    mutationFn: ({ input }: { input: Delivery; destination: string }) =>
      post<{ folder?: string }>(manage, input),
    onSettled: () => client.invalidateQueries({ queryKey: ["house"] }),
  });
  const request = publication.isPending
    ? publication.variables.input
    : undefined;
  const { data, isError, refetch } = useQuery({
    queryKey: ["house"],
    queryFn: () => post<Dashboard>(manage, { action: "list" }),
    refetchInterval: (query) =>
      request || query.state.data?.preparing ? 1500 : 3500,
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: (input: Access) => post<{ id?: string }>(manage, input),
    onSuccess: async ({ id }, input) => {
      await refetch();
      if (id || input.action === "revoke") select(id);
    },
    onError: (_, input) => {
      if (input.action === "show-pair") void refetch();
    },
  });
  const screen =
    data?.screens.find((s) => s.id === selected) ??
    (selected === undefined && !data?.shelf ? data?.screens[0] : undefined);
  const arrivals =
    !!data?.shelf && (selected === "shelf" || selected === undefined);
  const gift = selected === "gift" && !!data?.outbox;
  function change(id: string) {
    if (mutation.isError) mutation.reset();
    if (data?.screens.some((s) => s.id === id)) prefer(id);
    select(id);
  }
  const failedPair = mutation.variables?.action === "approve";
  const requested = data && fromStudio(data.candidates);
  return (
    <>
      <header>
        <Brand />
        <span>
          <LockKeyhole /> Solo en este equipo
        </span>
      </header>
      <main>
        <h1>
          {data?.shelf?.relay
            ? "Pase temporal"
            : data?.shelf
              ? "El cine de esta casa"
              : "Gestionar pantallas"}
        </h1>
        <p>
          {data?.shelf?.relay
            ? "Ensayo local. Mantén este equipo encendido. Puedes retirar el permiso de cada TV aunque Studio esté cerrado."
            : data?.shelf
              ? "Recibe las películas de tu familia y elige cuáles se ven en cada TV. Para verlas, mantén este equipo encendido."
              : "Elige qué puede ver cada TV. Mantén el equipo encendido y Heirloom TV en marcha."}
        </p>
        {project && data?.outbox && (
          <p>
            {requested ? (
              <>
                Desde Studio · <strong>{requested.title}</strong> · Versión{" "}
                {requested.revision}
              </>
            ) : (
              "No se encontró la versión solicitada. Comprueba la exportación y el espacio de trabajo de Studio."
            )}
          </p>
        )}
        {isError && (
          <p role="alert">
            Conexión interrumpida. Comprueba que Heirloom TV está en marcha y
            vuelve a abrir el gestor.
          </p>
        )}
        {data && (
          <div className="layout">
            <nav aria-label="Pantallas">
              {data.shelf && (
                <button aria-pressed={arrivals} onClick={() => change("shelf")}>
                  <FolderOpen />{" "}
                  {data.shelf.relay ? "Película" : "Películas recibidas"}
                </button>
              )}
              {data.screens.map((s) => (
                <button
                  key={s.id}
                  aria-pressed={s === screen}
                  onClick={() => change(s.id)}
                  disabled={mutation.isPending}
                >
                  <Tv />
                  {s.name}
                </button>
              ))}
              <button
                aria-pressed={!screen && !arrivals && !gift}
                onClick={() => change("")}
                disabled={mutation.isPending}
              >
                <Plus />
                Vincular TV{" "}
                {data.requests.length > 0 && "(" + data.requests.length + ")"}
              </button>
              {data.outbox && (
                <button aria-pressed={gift} onClick={() => change("gift")}>
                  <Gift /> Copia para otra casa
                </button>
              )}
              <a href={data.address} target="_blank" rel="noreferrer">
                Abrir Heirloom TV <ArrowUpRight />
              </a>
            </nav>
            <article>
              <Preparation data={data} request={request} />
              {publication.isSuccess && publication.data.folder && (
                <section
                  className="delivery-result"
                  aria-label="Copia preparada"
                >
                  <strong role="status">La copia está lista para llevar</strong>
                  <Folder path={publication.data.folder} />
                  <p>
                    Entrega esta carpeta completa en un disco privado. Puedes
                    moverla o cambiarle el nombre. En la otra casa, abre
                    Películas recibidas en Heirloom TV.
                  </p>
                  <details className="handoff-help">
                    <summary>Primer uso en la otra casa</summary>
                    <p>
                      En el equipo que guardará las películas, abre una terminal
                      en la instalación de Heirloom y ejecuta este comando.
                    </p>
                    <code>pnpm tv --household "$HOME/Cine en casa"</code>
                    <p>
                      Abre la dirección del gestor que indica la terminal.
                      Coloca la carpeta de la película en Películas recibidas,
                      vincula la TV y elige qué podrá ver.
                    </p>
                  </details>
                  <button onClick={() => publication.reset()}>Listo</button>
                </section>
              )}
              {publication.isError && (
                <div role="alert">
                  <p>
                    {publication.variables.input.action === "publish" &&
                    publication.error instanceof RequestError &&
                    publication.error.status === 409 ? (
                      <>
                        La pista local cambió antes de completar la entrega a{" "}
                        <strong>{publication.variables.destination}</strong>.
                        Vuelve a revisarla y elige los subtítulos para esta
                        pantalla.
                      </>
                    ) : publication.variables.input.action === "entrust" ? (
                      "No se pudo confirmar la copia. Comprueba si la carpeta ya está en Para otra casa. Revisa la edición, FFmpeg y el espacio disponible antes de repetir."
                    ) : publication.variables.input.action === "admit" ? (
                      "No se pudo verificar la película para " +
                      publication.variables.destination +
                      (data.shelf?.relay
                        ? ". Comprueba el permiso de esta TV y la edición del ensayo."
                        : ". Comprueba si ya tiene permiso. Si falta, vuelve a copiar la carpeta completa desde el disco de entrega y revisa el espacio disponible.")
                    ) : (
                      <>
                        No se pudo confirmar la entrega a{" "}
                        <strong>{publication.variables.destination}</strong>.
                        Comprueba el permiso y las películas de esa pantalla
                        antes de volver a intentarlo. Si falta la copia, revisa
                        la versión, FFmpeg y el espacio en disco.
                      </>
                    )}
                  </p>
                  <button type="button" onClick={() => publication.reset()}>
                    Cerrar aviso
                  </button>
                </div>
              )}
              {mutation.isError && (
                <p role="alert">
                  {failedPair
                    ? data.shelf?.relay
                      ? "Comprueba el código de la TV y elige un nombre que no esté en uso."
                      : "Código incorrecto o caducado. Comprueba la TV."
                    : mutation.variables?.action === "show-pair"
                      ? "No se pudo confirmar el permiso. Comprueba la copia en Studio y revisa qué pantalla tiene acceso antes de volver a elegirla."
                      : "No se pudo completar el cambio. Comprueba la versión, el permiso y el espacio en disco."}
                </p>
              )}
              {mutation.isPending && <p role="status">Guardando…</p>}
              <fieldset
                disabled={mutation.isPending}
                onChange={() => {
                  if (mutation.isError) mutation.reset();
                }}
              >
                {gift ? (
                  <>
                    <h2>Preparar copia para otra casa</h2>
                    <p>
                      Tu familia podrá ver esta edición aunque tu equipo esté
                      apagado. La carpeta llevará la película, la portada y los
                      capítulos o subtítulos que elijas. Una vez entregada, la
                      otra casa conservará los archivos.
                    </p>
                    <small>Las copias listas se guardan aquí</small>
                    <Folder path={data.outbox!} />
                    <hr />
                    <Share
                      busy={!!(data.preparing || request)}
                      candidates={data.candidates}
                      initial={requested}
                      publish={(edition) =>
                        publication.mutate({
                          input: {
                            ...edition,
                            action: "entrust",
                            permanent: true,
                          },
                          destination: "otra casa",
                        })
                      }
                    />
                  </>
                ) : arrivals && data.shelf ? (
                  <Arrivals
                    shelf={data.shelf}
                    screens={data.screens}
                    preferred={preferredScreen}
                    busy={!!(data.preparing || request)}
                    pair={() => change("")}
                    admit={(input, destination) =>
                      publication.mutate({ input, destination })
                    }
                  />
                ) : screen ? (
                  <Profile
                    key={screen.id}
                    busy={!!(data.preparing || request)}
                    screen={screen}
                    data={data}
                    send={mutation.mutate}
                    arrivals={() => {
                      prefer(screen.id);
                      change("shelf");
                    }}
                    publish={(edition, days) =>
                      publication.mutate({
                        input: {
                          ...edition,
                          days,
                          screen: screen.id,
                          action: "publish",
                        },
                        destination: screen.name,
                      })
                    }
                  />
                ) : (
                  <Pair data={data} send={mutation.mutate} />
                )}
              </fieldset>
            </article>
          </div>
        )}
      </main>
    </>
  );
}

const client = new QueryClient();
createRoot(document.getElementById("app")!).render(
  <QueryClientProvider client={client}>
    <Manager />
  </QueryClientProvider>,
);
