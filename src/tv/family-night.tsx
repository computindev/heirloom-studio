import {
  ArrowLeft,
  Check,
  ChevronRight,
  Clock3,
  ListOrdered,
  Minus,
  Play,
  Plus,
} from "lucide-react";
import { Brand, clock } from "./client";
import type { Film } from "./contract";

const frameLimit = 10 * 60 * 30;
const duration = (frames: number) => clock(Math.ceil(frames / 30));

export function FamilyNight({
  films,
  program,
  review,
  toggle,
  next,
  back,
}: {
  films: Film[];
  program: Film[];
  review: boolean;
  toggle: (id: string) => void;
  next: () => void;
  back: () => void;
}) {
  const total = program.reduce((sum, film) => sum + film.frames, 0);
  const ready = program.length >= 2 && total <= frameLimit;
  return (
    <main className="family-night">
      <header>
        <Brand />
        <span>
          <Clock3 aria-hidden /> Hasta 10 min
        </span>
      </header>
      <section className="program-title">
        <h1>{review ? "El programa de esta noche" : "Noche en familia"}</h1>
        <p>
          {review
            ? "Todos los cortos empiezan desde el principio. Pulsa Atrás durante la noche para pausar y decidir si quieres salir."
            : "Elige dos o más cortos en el orden en que quieres verlos. Pulsa OK para añadir o quitar."}
        </p>
      </section>
      <ol
        className={"program-list" + (review ? " reviewed" : "")}
        aria-label={review ? "Orden de reproducción" : "Cortos para elegir"}
      >
        {(review ? program : films).map((film, i) => {
          const place = program.findIndex((f) => f.id === film.id);
          const chosen = place >= 0;
          const tooLong = !chosen && total + film.frames > frameLimit;
          return (
            <li key={film.id} data-row>
              <button
                data-start={!review && i === 0 ? true : undefined}
                aria-pressed={review ? undefined : chosen}
                aria-disabled={tooLong || undefined}
                onClick={() => {
                  if (!tooLong) toggle(film.id);
                }}
              >
                <img
                  alt=""
                  src={"/watch/" + film.id + "/" + film.cover + ".jpg"}
                />
                <span className="program-title-block">
                  <strong>{film.title}</strong>
                  <small>
                    Versión {film.revision} · {duration(film.frames)}
                    {tooLong && " · El programa superaría los 10 min"}
                  </small>
                </span>
                {chosen && (
                  <span className="program-place">
                    <span className="sr-only">Puesto </span>
                    {place + 1}
                  </span>
                )}
                {review ? (
                  <>
                    <Minus aria-hidden />
                    <small>Quitar</small>
                  </>
                ) : chosen ? (
                  <Check aria-hidden />
                ) : (
                  <Plus aria-hidden />
                )}
              </button>
            </li>
          );
        })}
      </ol>
      <footer>
        <div className="program-total" role="status">
          <ListOrdered aria-hidden />
          <span>
            {program.length} {program.length === 1 ? "corto" : "cortos"} ·{" "}
            <b>{duration(total)}</b> en total
          </span>
        </div>
        <div data-row>
          <button
            data-start={review || undefined}
            aria-disabled={!ready || undefined}
            onClick={() => {
              if (ready) next();
            }}
          >
            {review ? (
              <Play fill="currentColor" aria-hidden />
            ) : (
              <ChevronRight aria-hidden />
            )}
            {review ? "Empezar la noche" : "Revisar programa"}
          </button>
          <button onClick={back}>
            <ArrowLeft aria-hidden /> {review ? "Cambiar selección" : "Volver"}
          </button>
        </div>
      </footer>
    </main>
  );
}
