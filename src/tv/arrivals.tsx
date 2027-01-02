import { useState } from "react";
import { Film, FolderOpen, Tv } from "lucide-react";
import { clock, localDate, subtitles } from "./client";
import type {
  Dashboard,
  OwnerAction,
  ReceivingShelf,
  Publish,
} from "./contract";

export type Admit = Extract<OwnerAction, { action: "admit" }>;

export function PermissionDays({
  explicit = false,
  received = false,
}: {
  explicit?: boolean;
  received?: boolean;
}) {
  return (
    <label>
      {received
        ? "Duración al añadir una película"
        : "Permiso para esta versión"}
      <select
        name="days"
        defaultValue={explicit ? "" : "7"}
        required={explicit}
      >
        {explicit && (
          <option disabled value="">
            Elige una duración
          </option>
        )}
        <option value="1">24 horas</option>
        <option value="7">7 días</option>
        <option value="30">30 días</option>
      </select>
    </label>
  );
}
export function Folder({ path }: { path: string }) {
  return (
    <div className="folder">
      <FolderOpen aria-hidden />
      <code>{path}</code>
    </div>
  );
}
const size = (bytes: number) =>
  Intl.NumberFormat("es", { maximumFractionDigits: 1 }).format(
    bytes / 1_000_000,
  ) + " MB";

export function Arrivals({
  shelf,
  screens,
  preferred,
  busy,
  pair,
  admit,
}: {
  shelf: ReceivingShelf;
  screens: Dashboard["screens"];
  preferred?: string;
  busy: boolean;
  pair: () => void;
  admit: (input: Admit, destination: string) => void;
}) {
  // If another manager removes the chosen TV, require a new selection.
  // Reusing the same button for a different screen could grant the wrong room.
  const [selected, setSelected] = useState(
    preferred ?? (screens.length === 1 ? screens[0].id : ""),
  );
  const screen = screens.find((s) => s.id === selected);
  return (
    <>
      <h2>{shelf.relay ? "Edición autorizada" : "Películas recibidas"}</h2>
      <p>
        {shelf.relay
          ? "Elige cuánto tiempo podrá ver la película cada TV. Se guarda una sola copia en este equipo. Para retirar un permiso, elige el nombre de la TV."
          : shelf.external
            ? "Las carpetas de este disco contienen tus películas. Déjalo conectado mientras das permiso a una TV. Después podrás desconectarlo y seguir viendo esa película."
            : "Copia aquí la carpeta completa que te entregaron. Puedes cambiarle el nombre. Cada película aparecerá al terminar de copiarse."}
      </p>
      {!shelf.relay && <Folder path={shelf.folder} />}
      {shelf.offline && (
        <p role="alert">
          La carpeta de películas está desconectada. Vuelve a conectar el disco
          para añadir una película a una TV.
        </p>
      )}
      {shelf.unavailable.length > 0 && (
        <details className="arrival-error">
          <summary>Revisar carpetas ({shelf.unavailable.length})</summary>
          <p>
            Comprueba que cada película tenga una sola carpeta completa, con su
            índice y sus archivos. Vuelve a copiarla desde el disco de entrega.
          </p>
          <ul>
            {shelf.unavailable.map((name, i) => (
              <li key={i}>{name}</li>
            ))}
          </ul>
        </details>
      )}
      <hr />
      {!shelf.editions.length && !shelf.offline && (
        <h3>Aún no hay películas disponibles</h3>
      )}
      {!screens.length && (
        <>
          <p>
            Vincula la TV con el código de seis cifras y elige la película que
            podrá ver.
          </p>
          <button onClick={pair}>
            <Tv /> Vincular una TV
          </button>
        </>
      )}
      {!!shelf.editions.length && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!screen || busy) return;
            const button = (e.nativeEvent as SubmitEvent)
              .submitter as HTMLButtonElement | null;
            const edition = shelf.editions.find(
              (c) => c.manifest === button?.value,
            );
            if (!edition) return;
            const selectedDays = new FormData(e.currentTarget).get("days");
            if (shelf.relay && !selectedDays) return;
            const days = Number(selectedDays ?? 1) as Publish["days"];
            admit(
              {
                action: "admit",
                screen: screen.id,
                copy: edition.id,
                manifest: edition.manifest,
                days,
              },
              screen.name,
            );
          }}
        >
          {screens.length > 0 && (
            <fieldset className="two" disabled={busy}>
              <label>
                Pantalla para ver la película
                <select
                  value={screen?.id ?? ""}
                  onChange={(e) => setSelected(e.target.value)}
                >
                  <option disabled value="">
                    Elige una TV
                  </option>
                  {screens.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              {screen &&
                !screen.guest &&
                !(shelf.relay && screen.grants.length) && (
                  <PermissionDays
                    key={shelf.relay ? screen.id : undefined}
                    explicit={shelf.relay}
                    received={!shelf.relay}
                  />
                )}
            </fieldset>
          )}
          <div className="arrivals">
            {shelf.editions.map((edition) => {
              const visible = screen?.grants.find(
                (g) => g.project === edition.id,
              );
              return (
                <section className="arrival" key={edition.id}>
                  <Film aria-hidden />
                  <div>
                    <h3>{edition.title}</h3>
                    <small>
                      Versión {edition.revision} · {clock(edition.frames / 30)}{" "}
                      ·{" "}
                      {edition.quality === "light"
                        ? "Copia ligera"
                        : "Calidad original"}{" "}
                      · {size(edition.bytes)}
                    </small>
                    <small>
                      {edition.chapters > 0
                        ? edition.chapters + " capítulos"
                        : "Sin capítulos"}{" "}
                      ·{" "}
                      {edition.subtitles
                        ? subtitles(edition.captionLanguage)
                        : "Sin subtítulos"}
                    </small>
                    {screen &&
                      (visible ? (
                        <p>
                          Disponible en {screen.name} hasta el{" "}
                          <time
                            dateTime={new Date(
                              visible.film.expires,
                            ).toISOString()}
                          >
                            {localDate(visible.film.expires)}
                          </time>
                        </p>
                      ) : (
                        <button
                          className="primary"
                          disabled={busy}
                          value={edition.manifest}
                        >
                          <Tv /> Mostrar en {screen.name}
                        </button>
                      ))}
                  </div>
                </section>
              );
            })}
          </div>
        </form>
      )}
      {screen && !shelf.relay && (
        <small>
          Al dar permiso se comprueban los archivos y se guarda una copia para
          esa pantalla. Puedes retirarla desde el nombre de la TV. La carpeta
          recibida seguirá siendo tuya.
        </small>
      )}
    </>
  );
}
