import { windOption } from "./wind";
import { archivalSilence } from "./archival-silence";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Clapperboard, Volume2, Check, Expand, X } from "lucide-react";
import {
  storyPhotoGroups,
  storyWithPhotos,
  type PhotoChoice,
} from "./story-photos";
import { clean } from "./arrange";
import { exchanges } from "./dialogue";
import { firstVoiceCue, FirstVoiceNotice } from "./first-voice";
import { ClipPreview } from "./clip-explorer";
import { previewNeedsReview } from "./clip-search";
import type { Project } from "./schemas/commands";
import { Preview } from "./workbench";
import "./story-picker.css";

const unchanged: PhotoChoice[] = [];

type Still = {
  id: string;
  poster: string;
  label: string;
  taken: boolean;
};

function PhotoLook({
  stills,
  selected,
  shot,
  portrait,
  busy,
  choose,
  close,
}: {
  stills: Still[];
  selected: number;
  shot: number;
  portrait: boolean;
  busy: boolean;
  choose: (index: number) => void;
  close: () => void;
}) {
  const [view, setView] = useState(selected);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.querySelector<HTMLInputElement>("input:checked")?.focus();
    return () => element.close();
  }, []);
  const still = stills[view];
  return (
    <dialog
      ref={dialog}
      className="storyPhotoLook"
      aria-labelledby="storyLookTitle"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="storyLookHeading">
        <h3 id="storyLookTitle">Toma {shot} · Fotos parecidas</h3>
        <button
          type="button"
          className="icon"
          aria-label="Cerrar"
          onClick={close}
        >
          <X aria-hidden />
        </button>
      </div>
      <figure data-portrait={portrait}>
        <img src={still.poster} alt={still.label} />
        <figcaption aria-live="polite">
          <strong>{still.label}</strong>
          <span>
            {view === 0 ? "Sugerida" : "Alternativa"} ·{" "}
            {view === selected
              ? "En esta toma"
              : "La toma usa la " + stills[selected].label.toLowerCase()}
          </span>
        </figcaption>
      </figure>
      <fieldset>
        <legend className="sr-only">Ver foto en grande</legend>
        {stills.map((item, i) => (
          <label key={item.id}>
            <input
              type="radio"
              name="storyLookPhoto"
              disabled={busy || item.taken}
              checked={view === i}
              onChange={() => setView(i)}
            />
            {item.label}
            {item.taken && " · En otra toma"}
          </label>
        ))}
      </fieldset>
      <button
        type="button"
        disabled={busy || view === selected || still.taken}
        onClick={() => {
          choose(view);
          close();
        }}
      >
        Usar en esta toma
      </button>
    </dialog>
  );
}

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
  const [looking, setLooking] = useState(false);
  const { photos, cutId, index } = groups[current];
  const choice = choices.find((c) => c.cutId === cutId);
  const others = choices.filter((c) => c.cutId !== cutId);
  const stills = photos.map((photo) => ({
    id: photo.clipId,
    poster: "/api/media/" + p.id + "/" + photo.keyframeIds[0],
    label: "Foto " + (p.catalog!.clips.indexOf(photo) + 1),
    taken: others.some((c) => c.clipId === photo.clipId),
  }));
  const selected = choice ? stills.findIndex((s) => s.id === choice.clipId) : 0;
  const choose = (i: number) => {
    change(
      i === 0 ? others : [...others, { cutId, clipId: stills[i].id }],
      index,
    );
  };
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
        {stills.map((still, i) => (
          <button
            type="button"
            key={still.id}
            disabled={busy || still.taken}
            aria-pressed={i === selected}
            onClick={() => choose(i)}
          >
            <img alt="" loading="lazy" src={still.poster} />
            <span>
              {i === selected && <Check aria-hidden />} {still.label}
              {i === 0 && " · Sugerida"}
              {still.taken && " · En otra toma"}
            </span>
          </button>
        ))}
      </div>
      <button
        type="button"
        disabled={busy}
        aria-haspopup="dialog"
        onClick={(e) => {
          e.currentTarget.focus({ preventScroll: true });
          document.dispatchEvent(new Event("heirloom:pause"));
          setLooking(true);
        }}
      >
        <Expand aria-hidden /> Comparar en grande
      </button>
      {looking && (
        <PhotoLook
          stills={stills}
          selected={selected}
          shot={index + 1}
          portrait={p.format === "portrait"}
          busy={busy}
          choose={choose}
          close={() => setLooking(false)}
        />
      )}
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
  onChoose: (id: string, photos: PhotoChoice[], reduceWind?: boolean) => void;
}) {
  const [selected, select] = useState(0);
  const [at, jump] = useState(0);
  const audition = useRef<((shot: number) => void) | null>(null);
  const ideas = p.stories!;
  const story = ideas[selected];
  const [reduceWind, setReduceWind] = useState(false);
  const [ready, setReady] = useState(false);
  const compareWind =
    windOption(p, story) && !!p.editingDigests?.[story.soundExcerpt!.clipId];
  const [byStory, setByStory] = useState<Record<string, PhotoChoice[]>>({});
  const choices = byStory[story.id] ?? unchanged;
  const pendingStories = ideas
    .filter((s) => byStory[s.id]?.length)
    .map((s) => "«" + s.title + "»");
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
  const voiceCue = useMemo(() => firstVoiceCue(p, selected + 1), [p, selected]);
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
  const reviewSequence =
    !!voiceCue && story.kind === "sequence" && lookup.size === 1;
  const continuous =
    (story.kind === "voice" ||
      story.kind === "ambience" ||
      (story.kind === "sequence" && hasAmbience) ||
      reviewSequence) &&
    lookup.size === 1 &&
    cuts.every(
      (x, i) =>
        !i ||
        (x.clipId === cuts[i - 1].clipId && x.inFrame === cuts[i - 1].outFrame),
    );
  const samePicture =
    hasAmbience && ideas.some((s) => s.soundExcerpt?.inFrame === 0);
  // Look at the same uninterrupted picture while comparing sound. Three
  // technical acts would otherwise restart the player twice and make
  // "Repetir toma" loop just the first third. Keep the real EDL untouched.
  const preview = useMemo(() => {
    if (!continuous || !hasAmbience || story.kind !== "sequence") return draft;
    const takes = draft.acts.flat();
    if (
      takes.some(
        (take) =>
          take.keepOriginalAudio || take.muteMusic || take.cutawayPhotoId,
      )
    )
      return draft;
    return {
      ...draft,
      acts: [[{ ...takes[0], outFrame: takes.at(-1)!.outFrame }]],
    };
  }, [continuous, hasAmbience, story.kind, draft]);
  const duration = (story.edl.durationFrames / 30).toLocaleString("es", {
    maximumFractionDigits: 1,
  });
  return (
    <section className="storyPicker" aria-label="Historias del álbum">
      <div className="storyHeading">
        <h2>
          {compareVoices
            ? "¿Qué momento de la grabación quieres conservar?"
            : samePicture
              ? "¿Qué quieres escuchar?"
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
                  setReduceWind(false);
                  setReady(false);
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
            data-format={p.format}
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
                recording={
                  compareWind
                    ? { runId: p.run.id, reduceWind, ready: setReady }
                    : undefined
                }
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
            draft={preview}
            at={at}
            jump={jump}
            auditionRef={audition}
          />
        )}
        <div className="storyNote" aria-live="polite">
          <h3>{story.title}</h3>
          {compareWind && canAudition && (
            <div>
              <label className="ambienceCheck">
                <input
                  type="checkbox"
                  checked={reduceWind}
                  disabled={busy}
                  aria-describedby="windNotice"
                  onChange={(e) => {
                    setReady(false);
                    setReduceWind(e.currentTarget.checked);
                  }}
                />
                Reducir viento
              </label>
              <small id="windNotice">
                Atenúa los graves y puede cambiar otros sonidos. Escucha las dos
                opciones antes de elegir.
              </small>
            </div>
          )}
          {!reviewSequence && <p>{story.detail}</p>}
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
          {voiceCue && (
            <FirstVoiceNotice
              cue={voiceCue}
              id={p.id}
              story={selected + 1}
              keepStoryOpen={selected > 0 || pendingStories.length > 0}
            />
          )}
          {cuts[1] && !continuous && !voiceCue && (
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
          {pendingStories.length > 0 && (
            <small className="storyPhotoNotice">
              Cambios de foto sin guardar en {pendingStories.join(", ")}. Si
              sales o recargas, se pierden. «Crear esta película» guarda solo la
              historia seleccionada.
            </small>
          )}
          <button
            className="primary"
            type="button"
            disabled={
              busy || (!!excerpt && !canAudition) || (reduceWind && !ready)
            }
            onClick={() =>
              onChoose(story.id, choices, compareWind && reduceWind)
            }
          >
            <Clapperboard size={18} /> Crear esta película
          </button>
          <small>
            Podrás editarla después.{" "}
            {compareWind
              ? "El sonido de la prueba es el de la película."
              : p.musicId === archivalSilence
                ? "Las transiciones se aplican al exportar."
                : "La mezcla final y las transiciones se aplican al exportar."}
          </small>
        </div>
      </div>
    </section>
  );
}
