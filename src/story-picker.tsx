import { useMemo, useRef, useState } from "react";
import { Clapperboard, Volume2, Check } from "lucide-react";
import { clean } from "./arrange";
import { exchanges } from "./dialogue";
import type { Project } from "./schemas/commands";
import { Preview } from "./workbench";
import "./story-picker.css";

export function StoryPicker({
  p,
  busy,
  onChoose,
}: {
  p: Project;
  busy: boolean;
  onChoose: (id: string) => void;
}) {
  const [selected, select] = useState(0);
  const [at, jump] = useState(0);
  const audition = useRef<((shot: number) => void) | null>(null);
  const ideas = p.stories!;
  const story = ideas[selected];
  const lookup = useMemo(
    () => new Map(p.catalog!.clips.map((c) => [c.clipId, c])),
    [p.catalog],
  );
  const draft = useMemo(
    () => ({
      acts: clean(story.edl),
      finish: p.finish ?? {
        color: "natural" as const,
        dissolve: false,
        title: "",
        credit: "",
      },
    }),
    [story, p.finish],
  );
  const cuts = draft.acts.flat();
  const imageCount = cuts.filter((c) => lookup.get(c.clipId)?.photo).length;
  const recorded = (c: (typeof cuts)[number]) =>
    c.keepOriginalAudio &&
    exchanges(lookup.get(c.clipId)!).some(
      (v) => v.inFrame < c.outFrame && v.outFrame > c.inFrame,
    );
  const spoken = story.kind === "voice" ? 1 : cuts.findIndex(recorded);
  const continuous =
    story.kind === "voice" &&
    lookup.size === 1 &&
    cuts.every(
      (x, i) =>
        !i ||
        (x.clipId === cuts[i - 1].clipId && x.inFrame === cuts[i - 1].outFrame),
    );
  const duration = story.edl.durationFrames / 30;
  return (
    <section className="storyPicker" aria-label="Historias del álbum">
      <div className="storyHeading">
        <h2>
          {ideas.length > 1
            ? "¿Cómo quieres recordarlo?"
            : "Tu historia, antes de exportar"}
        </h2>
        <p>
          {p.catalog!.clips.length}{" "}
          {p.catalog!.clips.length === 1
            ? "archivo distinto"
            : "archivos distintos"}{" "}
          · {duration.toLocaleString("es", { maximumFractionDigits: 1 })} s ·
          Prueba local
        </p>
        {p.catalog!.clips.filter((c) => c.photo).length >= 2 && (
          <div className="actions">
            <a href={"/projects/" + p.id + "/catalog#un-dia"}>
              Buscar fotos de un mismo día
            </a>
            <a href={"/projects/" + p.id + "/catalog#recuerdos"}>
              Buscar recuerdos entre años
            </a>
          </div>
        )}
      </div>
      <div
        className="storyChoices"
        role="group"
        aria-label="Historias para probar"
      >
        {ideas.map((s, i) => {
          const shots = s.edl.acts.flat();
          const hero =
            s.kind === "voice"
              ? shots[1]
              : s.kind === "photos"
                ? (shots.find(
                    (c) =>
                      c.clipId !== shots[0].clipId &&
                      lookup.get(c.clipId)?.photo,
                  ) ?? shots.find((c) => lookup.get(c.clipId)?.photo))
                : s.kind === "pulse"
                  ? shots.find(
                      (c) => c.clipId !== ideas[0].edl.acts[0][0].clipId,
                    )
                  : shots[0];
          const shot = hero ?? shots[0];
          const img = lookup.get(shot.clipId)!;
          const thumbnail =
            s.kind === "voice" && lookup.size === 1
              ? img.keyframeIds.find((_, i) => {
                  const frame = p.evidence?.[img.clipId]?.sampleFrames?.[i];
                  return (
                    frame != null &&
                    frame >= shot.inFrame &&
                    frame < shot.outFrame
                  );
                })
              : img.keyframeIds[1];
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={i === selected}
              onClick={() => {
                if (i !== selected) {
                  select(i);
                  jump(0);
                }
              }}
            >
              {thumbnail && (
                <img alt="" src={"/api/media/" + p.id + "/" + thumbnail} />
              )}
              <span>{s.title}</span>
              {i === selected && <Check size={17} />}
            </button>
          );
        })}
      </div>
      <div className="storyScreen">
        <Preview
          key={story.id}
          p={p}
          draft={draft}
          at={at}
          jump={jump}
          auditionRef={audition}
        />
        <div className="storyNote" aria-live="polite">
          <h3>{story.title}</h3>
          <p>{story.detail}</p>
          <small>
            {continuous ? (
              "1 tramo continuo de vídeo"
            ) : (
              <>
                {imageCount} {imageCount === 1 ? "foto" : "fotos"} ·{" "}
                {cuts.length - imageCount}{" "}
                {cuts.length - imageCount === 1
                  ? "plano de vídeo"
                  : "planos de vídeo"}
              </>
            )}
          </small>
          {cuts[1] && !continuous && (
            <small>
              Segunda toma ·{" "}
              {recorded(cuts[1])
                ? "Voz original" + (cuts[1].muteMusic ? " sin música" : "")
                : lookup.get(cuts[1].clipId)?.photo
                  ? "Fotografía"
                  : cuts[1].keepOriginalAudio
                    ? "Sonido original"
                    : "Vídeo sin sonido original"}
            </small>
          )}
          {spoken !== -1 && (
            <button
              type="button"
              onClick={() => {
                if (story.kind === "voice" && lookup.size === 1)
                  audition.current?.(spoken);
                else jump(spoken);
              }}
            >
              <Volume2 size={18} /> Ir a la voz
            </button>
          )}
          <button
            className="primary"
            type="button"
            disabled={busy}
            onClick={() => onChoose(story.id)}
          >
            <Clapperboard size={18} /> Crear esta película
          </button>
          <small>
            Podrás editarla después. La mezcla final y las transiciones se
            aplican al exportar.
          </small>
        </div>
      </div>
    </section>
  );
}
