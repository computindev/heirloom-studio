import { useState } from "react";
import { clean, lengthOf, type Sequence } from "./arrange";
import type { Project } from "./schemas/commands";
import { Preview } from "./workbench";

type Look = NonNullable<Project["finish"]>;
const base: Look = { color: "natural", dissolve: false, title: "", credit: "" };

function finishDescription(look: Look) {
  const reduction = (db: number) => (db ? "−" + db : "0") + " dB";
  return [
    { natural: "Color natural", sun: "Color cálido", silver: "Blanco y negro" }[
      look.color
    ],
    look.crossfade
      ? "Encadenado suave"
      : look.dissolve
        ? "Fundido a negro"
        : "Corte directo",
    look.title && "Título «" + look.title + "»",
    look.credit && "Crédito «" + look.credit + "»",
    "Música con voces " + reduction(look.duckDb ?? 14),
    "Sonido original " + reduction(look.sourceReduction ?? 0),
  ]
    .filter(Boolean)
    .join(" · ");
}
export function CompareEdits({
  p,
  acts,
  finish,
}: {
  p: Project;
  acts: Sequence;
  finish?: Look;
}) {
  const current = clean(p.edl!);
  const before = current.flat(),
    after = acts.flat();
  const changed = (before.length > after.length ? before : after).flatMap(
    (_, i) => {
      const a = before[i],
        c = after[i];
      return !a ||
        !c ||
        a.clipId !== c.clipId ||
        a.inFrame !== c.inFrame ||
        a.outFrame !== c.outFrame ||
        a.keepOriginalAudio !== c.keepOriginalAudio ||
        !!a.muteMusic !== !!c.muteMusic
        ? [i]
        : [];
    },
  );
  const [open, setOpen] = useState(false);
  const [useNew, select] = useState((changed[0] ?? 0) < after.length);
  const [at, jump] = useState(changed[0] ?? 0);
  const changeCount = changed.length;
  const sequence = useNew ? acts : current;
  const cuts = useNew ? after : before;
  const look = (useNew ? finish : p.finish) ?? base;
  const selected = Math.min(at, cuts.length - 1);
  const seconds = (cuts.reduce((n, c) => n + lengthOf(c), 0) / 30).toFixed(1);
  const next = changed.find((i) => i > at) ?? changed[0];
  return (
    <details
      className="compareEdits"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        Comparar cortes y sonido ·{" "}
        {changeCount
          ? changeCount +
            (changeCount === 1 ? " toma distinta" : " tomas distintas")
          : "Mismos cortes"}
      </summary>
      {open && (
        <section aria-label="Comparación de montaje" className="stack">
          <div className="actions">
            <button
              type="button"
              aria-pressed={!useNew}
              onClick={() => select(false)}
            >
              Versión guardada
            </button>
            <button
              type="button"
              aria-pressed={useNew}
              onClick={() => select(true)}
            >
              Propuesta
            </button>
            {changed.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  select(next < after.length);
                  jump(next);
                }}
              >
                Siguiente cambio
              </button>
            )}
          </div>
          <small>
            Toma {selected + 1} de {cuts.length} ·{" "}
            {cuts[selected].keepOriginalAudio
              ? "Audio original"
              : "Sin audio original"}{" "}
            · {cuts[selected].muteMusic ? "Sin música" : "Con música"}
            {at >= cuts.length && " · Esta versión termina antes"}
          </small>
          <Preview
            key={String(useNew)}
            p={p}
            draft={{ acts: sequence, finish: look }}
            at={selected}
            jump={jump}
          />
          <small>
            {seconds} s · {cuts.length} tomas · {finishDescription(look)}
          </small>
          <small>
            Prueba con copias ligeras. Las transiciones y el acabado final se
            aplican al exportar.
          </small>
        </section>
      )}
    </details>
  );
}
