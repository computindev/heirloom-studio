import { useMemo, useRef, useState } from "react";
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
    look.softenAmbience && "Ambiente suave al exportar",
  ]
    .filter(Boolean)
    .join(" · ");
}
export function CompareEdits({
  p,
  acts,
  finish,
  cursor,
}: {
  p: Project;
  acts: Sequence;
  finish?: Look;
  cursor?: { shot: number; focus: (shot: number) => void };
}) {
  const current = useMemo(() => clean(p.edl!), [p.edl]);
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
        a.cutawayPhotoId !== c.cutawayPhotoId ||
        a.keepOriginalAudio !== c.keepOriginalAudio ||
        !!a.muteMusic !== !!c.muteMusic
        ? [i]
        : [];
    },
  );
  const creditOnly =
    (finish?.credit ?? "") !== (p.finish?.credit ?? "") &&
    (finish?.title ?? "") === (p.finish?.title ?? "");
  const first = changed[0] ?? (creditOnly ? after.length - 1 : 0);
  const [open, setOpen] = useState(false);
  const [useNew, select] = useState(first < after.length);
  const [position, setPosition] = useState(first);
  const [offset, startAt] = useState(0);
  const memory = useRef({ frame: 0, mute: false, loop: false });
  function switchVersion(toNew: boolean) {
    if (toNew === useNew) return;
    const timeline = toNew ? after : before;
    let frame = memory.current.frame;
    let index = 0;
    while (index < timeline.length - 1 && frame >= lengthOf(timeline[index])) {
      frame -= lengthOf(timeline[index]);
      index++;
    }
    select(toNew);
    jump(index);
    startAt(Math.min(frame, lengthOf(timeline[index]) - 1));
  }
  const at =
    cursor && (useNew || position < after.length) ? cursor.shot - 1 : position;
  function jump(index: number) {
    startAt(0);
    setPosition(index);
    cursor?.focus(Math.min(index + 1, after.length));
  }
  const changeCount = changed.length;
  const sequence = useNew ? acts : current;
  const cuts = useNew ? after : before;
  const look = (useNew ? finish : p.finish) ?? base;
  const draft = useMemo(
    () => ({ acts: sequence, finish: look }),
    [sequence, look],
  );
  const selected = Math.min(at, cuts.length - 1);
  const seconds = (cuts.reduce((n, c) => n + lengthOf(c), 0) / 30).toFixed(1);
  const next = changed.find((i) => i > at) ?? changed[0];
  return (
    <details
      className="compareEdits"
      onToggle={(e) => {
        const showing = e.currentTarget.open;
        if (showing) jump(position);
        setOpen(showing);
      }}
    >
      <summary>
        {open && cursor ? "Cerrar comparación" : "Comparar cortes y sonido"} ·{" "}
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
              onClick={() => switchVersion(false)}
            >
              Versión guardada
            </button>
            <button
              type="button"
              aria-pressed={useNew}
              onClick={() => switchVersion(true)}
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
            {cuts[selected].cutawayPhotoId && " · Foto sobre la grabación"}
            {at >= cuts.length && " · Esta versión termina antes"}
          </small>
          <Preview
            key={String(useNew)}
            p={p}
            draft={draft}
            at={selected}
            jump={jump}
            memory={memory}
            initialOffset={offset}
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
