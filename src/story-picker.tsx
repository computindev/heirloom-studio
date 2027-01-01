import { archivalSilence } from "./archival-silence";
import { useMemo, useRef, useState } from "react";
import { Clapperboard, Volume2, Check } from "lucide-react";
import {
  storyPhotoGroups,
  storyWithPhotos,
  type PhotoChoice,
} from "./story-photos";
import { clean } from "./arrange";
import { exchanges } from "./dialogue";
import { ClipPreview } from "./clip-explorer";
import { previewNeedsReview } from "./clip-search";
import type { Project } from "./schemas/commands";
import { Preview } from "./workbench";
import "./story-picker.css";

const unchanged: PhotoChoice[] = [];

function PhotoComparison({
  p,
  groups,
  choices,
  busy,
  change,
}: {
  p: Project;
  groups: ReturnType<typeof storyPhotoGroups>;
  choices: PhotoChoice[];
  busy: boolean;
  change: (choices: PhotoChoice[], index: number) => void;
}) {
  const [current, setCurrent] = useState(0);
  const { photos, cutId, index } = groups[current];
  const choice = choices.find((c) => c.cutId === cutId);
  const others = choices.filter((c) => c.cutId !== cutId);
  return (
    <details className="storyPhotos">
      <summary>
        Comparar fotos parecidas
        {choices.length > 0 &&
          " · " +
            choices.length +
            (choices.length === 1 ? " cambio" : " cambios")}
      </summary>
      <small>
        Fíjate en los gestos. Prueba otra foto sin cambiar la duración ni el
        sonido.
      </small>
      {groups.length > 1 ? (
        <select
          aria-label="Toma para comparar"
          value={current}
          onChange={(e) => setCurrent(Number(e.target.value))}
        >
          {groups.map((g, i) => (
            <option key={g.cutId} value={i}>
              Toma {g.index + 1}
              {choices.some((c) => c.cutId === g.cutId) && " · cambiada"}
            </option>
          ))}
        </select>
      ) : (
        <strong>Toma {index + 1}</strong>
      )}
      <div key={cutId} className="storyStills">
        {photos.map((photo, i) => {
          const active = (choice?.clipId ?? photos[0].clipId) === photo.clipId;
          return (
            <button
              type="button"
              key={photo.clipId}
              disabled={busy || others.some((c) => c.clipId === photo.clipId)}
              aria-pressed={active}
              onClick={() =>
                change(
                  i === 0
                    ? others
                    : [...others, { cutId, clipId: photo.clipId }],
                  index,
                )
              }
            >
              <img
                alt=""
                loading="lazy"
                src={"/api/media/" + p.id + "/" + photo.keyframeIds[0]}
              />
              <span>
                {active && <Check aria-hidden />} Foto{" "}
                {p.catalog!.clips.indexOf(photo) + 1}
                {i === 0 && " · Sugerida"}
              </span>
            </button>
          );
        })}
      </div>
      {choice && (
        <button
          disabled={busy}
          type="button"
          onClick={() => change(others, index)}
        >
          Deshacer cambio de foto
        </button>
      )}
    </details>
  );
}

export function StoryPicker({
  p,
  busy,
  onChoose,
}: {
  p: Project;
  busy: boolean;
  onChoose: (id: string, photos: PhotoChoice[]) => void;
}) {
  const [selected, select] = useState(0);
  const [at, jump] = useState(0);
  const audition = useRef<((shot: number) => void) | null>(null);
  const ideas = p.stories!;
  const story = ideas[selected];
  const [byStory, setByStory] = useState<Record<string, PhotoChoice[]>>({});
  const choices = byStory[story.id] ?? unchanged;
  const groups = useMemo(
    () => storyPhotoGroups(story.edl, p.catalog!),
    [story, p.catalog],
  );
  const lookup = useMemo(
    () => new Map(p.catalog!.clips.map((c) => [c.clipId, c])),
    [p.catalog],
  );
  const draft = useMemo(
    () => ({
      acts: clean(storyWithPhotos(story.edl, groups, choices)),
      finish: p.finish ?? {
        color: "natural" as const,
        dissolve: false,
        title: "",
        credit: "",
      },
    }),
    [story, groups, choices, p.finish],
  );
  const excerpt = story.voiceExcerpt ?? story.soundExcerpt;
  const hasAmbience = ideas.some((s) => s.soundExcerpt);
  const source = excerpt && lookup.get(excerpt.clipId);
  const canAudition = !!(
    source &&
    p.protectVoices &&
    !previewNeedsReview(source, excerpt.inFrame, excerpt.outFrame)
  );
  const compareVoices = ideas.some((s) => s.voiceExcerpt);
  const cuts = draft.acts.flat();
  const imageCount = cuts.filter((c) => lookup.get(c.clipId)?.photo).length;
  const recorded = (c: (typeof cuts)[number]) =>
    c.keepOriginalAudio &&
    exchanges(lookup.get(c.clipId)!).some(
      (v) => v.inFrame < c.outFrame && v.outFrame > c.inFrame,
    );
  const spoken = story.kind === "voice" ? 1 : cuts.findIndex(recorded);
  const continuous =
    (story.kind === "voice" || story.kind === "ambience") &&
    lookup.size === 1 &&
    cuts.every(
      (x, i) =>
        !i ||
        (x.clipId === cuts[i - 1].clipId && x.inFrame === cuts[i - 1].outFrame),
    );
  const duration = (story.edl.durationFrames / 30).toLocaleString("es", {
    maximumFractionDigits: 1,
  });
  return (
    <section className="storyPicker" aria-label="Historias del álbum">
      <div className="storyHeading">
        <h2>
          {compareVoices
            ? "¿Qué momento de la grabación quieres conservar?"
            : ideas.length > 1
              ? "¿Cómo quieres recordarlo?"
              : "Tu historia, antes de exportar"}
        </h2>
        <p>
          {compareVoices ? (
            <>
              Prueba hasta tres fragmentos con voz. La película durará{" "}
              {duration} s.
            </>
          ) : (
            <>
              {p.catalog!.clips.length}{" "}
              {p.catalog!.clips.length === 1
                ? "archivo distinto"
                : "archivos distintos"}{" "}
              · {duration} s · Prueba local
            </>
          )}
        </p>
        {hasAmbience && (
          <p id="storySoundNotice">
            Al elegir «Escuchar el ambiente» oirás el sonido original. Puede
            incluir voces que no se detectaron. Revísalo antes de compartir.
          </p>
        )}
        {p.catalog!.clips.filter((c) => c.photo).length >= 2 && (
          <a href={"/projects/" + p.id + "/catalog#recuerdos"}>
            Buscar recuerdos entre años
          </a>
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
          const preferred = byStory[s.id]?.find((c) => c.cutId === shot.cutId);
          const img = lookup.get(preferred?.clipId ?? shot.clipId)!;
          const thumbnail =
            (compareVoices || hasAmbience || s.kind === "voice") &&
            lookup.size === 1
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
              disabled={busy}
              aria-pressed={i === selected}
              aria-describedby={s.soundExcerpt ? "storySoundNotice" : undefined}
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
        {excerpt ? (
          <figure
            className="storyExcerpt"
            aria-label="Fragmento de la grabación original"
          >
            {source && canAudition ? (
              <ClipPreview
                key={story.id}
                src={`/api/media/${p.id}/${source.proxyId}`}
                clip={source}
                frame={excerpt.inFrame}
                outFrame={excerpt.outFrame}
                clipSnapshot={excerpt.clipSnapshot}
                excerptOnly
              />
            ) : (
              <p role="alert">Este fragmento ya no está disponible.</p>
            )}
          </figure>
        ) : (
          <Preview
            key={story.id}
            p={p}
            draft={draft}
            at={at}
            jump={jump}
            auditionRef={audition}
          />
        )}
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
          {groups.length > 0 && (
            <PhotoComparison
              key={story.id}
              p={p}
              groups={groups}
              choices={choices}
              busy={busy}
              change={(next, index) => {
                document.dispatchEvent(new Event("heirloom:pause"));
                setByStory({ ...byStory, [story.id]: next });
                jump(index);
              }}
            />
          )}
          {!excerpt && spoken !== -1 && (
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
            disabled={busy || (!!excerpt && !canAudition)}
            onClick={() => onChoose(story.id, choices)}
          >
            <Clapperboard size={18} /> Crear esta película
          </button>
          <small>
            Podrás editarla después.{" "}
            {p.musicId === archivalSilence
              ? "Las transiciones se aplican al exportar."
              : "La mezcla final y las transiciones se aplican al exportar."}
          </small>
        </div>
      </div>
    </section>
  );
}
