import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useIsFetching,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowUpRight,
  Film,
  LockKeyhole,
  Plus,
  ShieldCheck,
  Tv,
} from "lucide-react";
import type { Candidate, Dashboard, OwnerAction, Publish } from "./contract";
import { sameExport } from "./selection";
import { Brand, clock, post } from "./client";
import "./owner.css";

type Device = Dashboard["screens"][number];
type Access = Extract<
  OwnerAction,
  { action: "approve" | "withdraw" | "revoke" }
>;
type Send = (input: Access) => void;
type ShareFilm = (input: Publish) => void;
const localDate = (t: number) =>
  new Date(t).toLocaleString("es", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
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
      <label className="check">
        <input type="checkbox" name="guest" /> Sesión de invitados
      </label>
      <p>
        Para invitados, vuelve a la TV en cinco minutos y deja su ventana
        visible. La sesión termina al salir, tras 20 segundos sin conexión o al
        cabo de dos horas. Las demás pantallas quedan vinculadas por un año.
      </p>
      <button className="primary">
        <ShieldCheck /> Autorizar pantalla
      </button>
      <small>
        Comprueba que el código coincide. La pantalla empezará vacía.
      </small>
    </form>
  );
}

function Cover({ c, busy }: { c: Candidate; busy: boolean }) {
  const [visible, open] = useState(false);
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
    <details onToggle={(e) => open(e.currentTarget.open)}>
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
  screen: Device;
  candidates: Candidate[];
  busy: boolean;
  initial?: Candidate;
}) {
  const [chosen, choose] = useState(() => (initial ? key(initial) : ""));
  const pending = useIsFetching({ queryKey: ["cover"] });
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
        if (!c || pending || busy) return;
        const text = (key: string) => String(fields.get(key)).trim();
        publish({
          action: "publish",
          screen: screen.id,
          project: c.project,
          artifactId: c.artifactId,
          revision: c.revision,
          sha256: c.sha256,
          title: text("title"),
          chapters: fields.has("chapters")
            ? [text("part0"), text("part1"), text("part2")]
            : [],
          cover: Number(fields.get("cover")) as Publish["cover"],
          subtitles: fields.has("cc"),
          ...(fields.has("cc") && c.captionSha256
            ? { captionSha256: c.captionSha256 }
            : {}),
          days: Number(fields.get("days") ?? 1) as Publish["days"],
          quality: fields.get("quality") === "light" ? "light" : "original",
        });
      }}
    >
      <fieldset disabled={busy}>
        <h3>Mostrar en esta pantalla</h3>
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
          <>
            <section key={key(c)}>
              <label>
                Título en la TV
                <input
                  required
                  name="title"
                  defaultValue={c.title}
                  maxLength={64}
                />
              </label>
              <Cover c={c} busy={busy} />
              {c.captionSha256 && (
                <label className="check">
                  <input type="checkbox" name="cc" /> Incluir los subtítulos de
                  Studio
                </label>
              )}
              <label>
                Copia para la TV
                <select name="quality" defaultValue="original">
                  <option value="original">Calidad original</option>
                  <option value="light">Copia ligera · hasta 720p</option>
                </select>
              </label>
            </section>
            {!screen.guest && (
              <label>
                Permiso para esta versión
                <select name="days" defaultValue="7">
                  <option value="1">24 horas</option>
                  <option value="7">7 días</option>
                  <option value="30">30 días</option>
                </select>
              </label>
            )}
            <p className="consent">
              <strong>{screen.name} verá esta versión.</strong> Los cambios
              futuros requieren tu aprobación. La copia local dejará de estar
              disponible al vencer el permiso o al desvincular la TV. No podrás
              retirar copias que guarden fuera de Heirloom.
            </p>
            <button className="primary" disabled={!!pending}>
              <Tv />
              Compartir con {screen.name}
            </button>
          </>
        )}
      </fieldset>
    </form>
  );
}

function Profile({
  busy,
  screen,
  data,
  send,
  publish,
}: {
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
        <p>Aún no has compartido ninguna película.</p>
      ) : (
        screen.grants.map(({ film: f, artifactId, rendition }) => (
          <div className="grant" key={f.id}>
            <Film />
            <div>
              <strong>{f.title}</strong>
              <small>
                Versión {f.revision}
                {artifactId && " · " + artifactId.slice(0, 8)}
                {rendition && " · Copia ligera"}
                {f.subtitles && " · Con subtítulos"} · Hasta el{" "}
                {localDate(f.expires)}
              </small>
            </div>
            <button
              onClick={() =>
                send({ action: "withdraw", screen: screen.id, film: f.id })
              }
            >
              Retirar
            </button>
          </div>
        ))
      )}
      <hr />
      <Share
        publish={publish}
        busy={busy}
        screen={screen}
        candidates={remaining}
        initial={fromStudio(data.candidates)}
      />
      <hr />
      <p>
        Al retirar el permiso se eliminan la copia para esta pantalla y su
        progreso. Las copias guardadas fuera de Heirloom no se pueden retirar.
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
  request: Publish | undefined;
}) {
  const panel = useRef<HTMLDivElement>(null);
  // Bring feedback into view after the long share form. A poll in another
  // tab, or switching the selected screen, must never move the owner.
  useEffect(() => {
    if (request) panel.current?.scrollIntoView({ block: "nearest" });
  }, [request]);
  const job = data.preparing ?? request;
  const destination = data.screens.find((s) => s.id === job?.screen);
  if (!destination || !job) return null;
  const light = job.quality === "light";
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
        para {destination.name}…
      </strong>
      {showProgress && (
        <div>
          <progress
            aria-label={"Copia ligera para " + destination.name}
            max={encoding.frames}
            value={encoding.done}
          />
          <span>{Math.floor((100 * encoding.done) / encoding.frames)} %</span>
        </div>
      )}
      <small>
        La TV la recibirá al terminar. Mantén abierta la pestaña donde pulsaste
        Compartir.
      </small>
    </div>
  );
}

function Manager() {
  const [selected, select] = useState<string>();
  // Keep the initiating tab's result even when another screen is selected or
  // the original screen is revoked during a long copy.
  const client = useQueryClient();
  const publication = useMutation({
    mutationFn: ({ input }: { input: Publish; destination: string }) =>
      post(manage, input),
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
  });
  const screen =
    data?.screens.find((s) => s.id === selected) ??
    (selected === undefined ? data?.screens[0] : undefined);
  function change(id: string) {
    mutation.reset();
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
        <h1>Gestionar pantallas</h1>
        <p>
          Elige qué puede ver cada TV. Mantén el equipo encendido y Heirloom TV
          en marcha.
        </p>
        {project && data && (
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
            Conexión interrumpida. Si has reiniciado Heirloom TV, vuelve a abrir
            el gestor desde Studio.
          </p>
        )}
        {data && (
          <div className="layout">
            <nav aria-label="Pantallas">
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
                aria-pressed={!screen}
                onClick={() => change("")}
                disabled={mutation.isPending}
              >
                <Plus />
                Vincular TV{" "}
                {data.requests.length > 0 && "(" + data.requests.length + ")"}
              </button>
              <a href={data.address} target="_blank" rel="noreferrer">
                Abrir Heirloom TV <ArrowUpRight />
              </a>
            </nav>
            <article>
              <Preparation data={data} request={request} />
              {publication.isError && (
                <div role="alert">
                  <p>
                    No se pudo confirmar la entrega a{" "}
                    <strong>{publication.variables.destination}</strong>.
                    Comprueba el permiso y las películas de esa pantalla antes
                    de volver a intentarlo. Si falta la copia, revisa la
                    versión, FFmpeg y el espacio en disco.
                  </p>
                  <button type="button" onClick={() => publication.reset()}>
                    Cerrar aviso
                  </button>
                </div>
              )}
              {mutation.isError && (
                <p role="alert">
                  {failedPair
                    ? "Código incorrecto o caducado. Comprueba la TV."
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
                {screen ? (
                  <Profile
                    key={screen.id}
                    busy={!!(data.preparing || request)}
                    screen={screen}
                    data={data}
                    send={mutation.mutate}
                    publish={(input) =>
                      publication.mutate({ input, destination: screen.name })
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
