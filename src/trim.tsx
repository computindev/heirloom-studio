import { setOriginalReduction } from "./mix";
import { editableFrames } from "./photo-time";
import { useMemo, useState, type Ref } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Volume2,
  VolumeX,
  Sparkles,
} from "lucide-react";
import { albumPhotos } from "./cutaway";
import { lengthOf, type Sequence } from "./arrange";
import type { Project } from "./schemas/commands";
import type { KeptMoment } from "./schemas/contracts";
import { handles, replaceAt, review, roll, rollLimits, slip } from "./cutting";

type Editor = {
  p: Project;
  acts: Sequence;
  apply: (acts: Sequence, at: number) => void;
};
export function Suggestions({
  p,
  acts,
  apply,
  keptMoment,
}: Editor & { keptMoment?: KeptMoment }) {
  const options = useMemo(
    () => review(p, acts, keptMoment ?? null),
    [p, acts, keptMoment],
  );
  const [hidden, hide] = useState<string[]>([]);
  const pending = options.filter((x) => !hidden.includes(x.key));
  const option = pending[0];
  if (!option) return null;
  const { at, detail, title } = option;
  const next = option.acts.flat()[at];
  const clip = p.catalog!.clips.find((x) => x.clipId === next.clipId)!;
  return (
    <aside className="advice" aria-label="Sugerencia de montaje">
      <img alt="" src={"/api/media/" + p.id + "/" + clip.keyframeIds[1]} />
      <div>
        <span>
          <Sparkles size={13} /> Toma {at + 1} ·{" "}
          {pending.length === 1
            ? "Una sugerencia"
            : pending.length + " sugerencias"}
        </span>
        <b>{title}</b>
        <small>{detail}</small>
      </div>
      <div className="actions">
        <button onClick={() => hide([...hidden, option.key])}>Omitir</button>
        <button onClick={() => apply(option.acts, at)}>
          Probar en borrador
        </button>
      </div>
    </aside>
  );
}
export const timecode = (f: number) => {
  const write = (x: number) => String(x).padStart(2, "0");
  return [Math.floor(f / 1800), Math.floor(f / 30) % 60, f % 30]
    .map(write)
    .join(":");
};
function Steps({
  name,
  min,
  max,
  onChange,
}: {
  name: string;
  min: number;
  max: number;
  onChange: (d: number) => void;
}) {
  return (
    <div className="steps">
      <b>{name}</b>
      <div>
        {[-5, -1, 1, 5].map((d) => (
          <button
            key={d}
            disabled={d < min || d > max}
            title={name + " · " + d + " f"}
            aria-label={name + " " + (d > 0 ? "+" : "") + d + " f"}
            onClick={() => onChange(d)}
          >
            {d < 0 && <ChevronLeft size={13} />}
            {Math.abs(d)}
            {d > 0 && <ChevronRight size={13} />}
          </button>
        ))}
      </div>
    </div>
  );
}
export function Trim({
  p,
  acts,
  at,
  apply,
  levelRef,
}: { at: number; levelRef?: Ref<HTMLSelectElement> } & Editor) {
  const cuts = acts.flat(),
    c = cuts[at],
    clip = p.catalog!.clips.find((x) => x.clipId === c.clipId)!;
  const photos = useMemo(() => albumPhotos(p.catalog!), [p.catalog]);
  const chosenPhoto = photos.find(
    ({ c: x }) => x.clipId === c.cutawayPhotoId,
  )?.c;
  const capacity = editableFrames(clip);
  const h = handles(cuts, at, capacity);
  const voices = (clip.voice?.length ? clip.voice : clip.transcript) ?? [];
  const levels = p.evidence?.[c.clipId]?.levels;
  const bars = useMemo(() => {
    if (!levels) return [];
    const stride = Math.max(1, Math.ceil(levels.length / 200));
    const bins: number[] = [];
    for (let start = 0; start < levels.length; start += stride) {
      let peak = 0;
      for (let i = start; i < Math.min(levels.length, start + stride); i++)
        peak = Math.max(peak, parseInt(levels[i], 16));
      bins.push(peak);
    }
    return bins;
  }, [levels]);
  const limits = rollLimits(cuts, at, capacity);
  return (
    <div className="precision">
      {bars.length > 0 && (
        <div className="waveRow">
          <div>
            <b>Nivel de la grabación</b>
            <small>
              Fragmento elegido · {timecode(c.inFrame)} – {timecode(c.outFrame)}
            </small>
            {voices.length > 0 && (
              <small className="voiceKey">
                Voz detectada ·{" "}
                {voices.length === 1 ? "1 tramo" : voices.length + " tramos"}
              </small>
            )}
          </div>
          <svg
            role="img"
            aria-label="Nivel del audio original y tramo elegido"
            viewBox={"0 0 " + bars.length + " 34"}
            preserveAspectRatio="none"
          >
            <rect
              x={(bars.length * c.inFrame) / clip.frames}
              y="0"
              width={(bars.length * lengthOf(c)) / clip.frames}
              height="34"
              fill="#ffebdc"
            />
            {bars.map((bin, i) => {
              const position = ((i + 0.5) * clip.frames) / bars.length;
              return (
                <rect
                  key={i}
                  x={i + 0.08}
                  y={16.5 - bin}
                  height={bin * 2 + 1}
                  width=".84"
                  fill={
                    position >= c.inFrame && position < c.outFrame
                      ? "#c34e27"
                      : "#abb0a8"
                  }
                />
              );
            })}
            {voices.map((v, i) => (
              <rect
                key={"voice-" + i}
                x={(bars.length * v.inFrame) / clip.frames}
                y="31"
                height="3"
                width={(bars.length * (v.outFrame - v.inFrame)) / clip.frames}
                fill="#265649"
              />
            ))}
          </svg>
        </div>
      )}
      <div className="sourceReadout">
        <b>
          {clip.photo ? "Foto" : "Vídeo"} · {lengthOf(c)} f
        </b>
        <span>
          {timecode(c.inFrame)} – {timecode(c.outFrame)}
        </span>
        {clip.hasAudio && (
          <button
            aria-pressed={c.keepOriginalAudio}
            disabled={!!c.cutawayPhotoId}
            onClick={() =>
              apply(
                replaceAt(acts, at, {
                  ...c,
                  keepOriginalAudio: !c.keepOriginalAudio,
                }),
                at,
              )
            }
          >
            {c.keepOriginalAudio ? (
              <Volume2 size={15} />
            ) : (
              <VolumeX size={15} />
            )}
            Sonido original {c.keepOriginalAudio ? "activo" : "silenciado"}
          </button>
        )}
        {clip.hasAudio && c.keepOriginalAudio && (
          <label>
            Nivel original de esta toma
            <select
              ref={levelRef}
              value={c.originalReduction ?? 0}
              onChange={(e) =>
                apply(
                  replaceAt(
                    acts,
                    at,
                    setOriginalReduction(c, Number(e.currentTarget.value)),
                  ),
                  at,
                )
              }
            >
              <option value={0}>0 dB</option>
              <option value={6}>−6 dB</option>
              <option value={9}>−9 dB</option>
            </select>
          </label>
        )}
      </div>
      {clip.hasAudio && c.keepOriginalAudio && !!c.originalReduction && (
        <small>
          Baja toda la grabación de esta toma, incluidas las voces. Escucha la
          entrada y la salida. Elige 0 dB para recuperar el nivel anterior.
        </small>
      )}
      {clip.hasAudio &&
        c.keepOriginalAudio &&
        lengthOf(c) >= 60 &&
        photos.length > 0 && (
          <div className="voicePhoto">
            <label>
              Foto sobre la voz
              <select
                aria-label="Foto sobre la voz"
                value={c.cutawayPhotoId ?? ""}
                onChange={(event) => {
                  const { cutawayPhotoId: oldPhoto, ...recording } = c;
                  const id = event.currentTarget.value;
                  if (id === oldPhoto) return;
                  apply(
                    replaceAt(
                      acts,
                      at,
                      id ? { ...recording, cutawayPhotoId: id } : recording,
                    ),
                    at,
                  );
                }}
              >
                <option value="">
                  {p.voiceNote?.detail
                    ? "Sin ampliación ni foto superpuesta"
                    : "Solo el vídeo"}
                </option>
                {photos.map(({ c: x, index }) => (
                  <option key={x.clipId} value={x.clipId}>
                    {!p.voiceNote && index + " · "}
                    {x.description}
                  </option>
                ))}
              </select>
            </label>
            {chosenPhoto ? (
              <>
                <img
                  src={"/api/media/" + p.id + "/" + chosenPhoto.keyframeIds[1]}
                  alt={chosenPhoto.description}
                />
                <small>
                  {p.voiceNote?.detail
                    ? "La voz sigue sonando. Elige «Sin ampliación ni foto superpuesta» para recuperar la imagen completa."
                    : "La voz continúa bajo la foto. Elige «Solo el vídeo» para poder silenciarla."}
                </small>
              </>
            ) : (
              <small>
                La foto aparece a mitad de la toma sin cortar el sonido
                original.
              </small>
            )}
          </div>
        )}
      {!clip.photo && (
        <Steps
          name="Desplazar fragmento"
          min={-h.before}
          max={h.after}
          onChange={(d) => apply(slip(acts, at, d, capacity), at)}
        />
      )}
      {at < cuts.length - 1 && (
        <Steps
          name="Mover corte siguiente"
          {...limits}
          onChange={(d) => apply(roll(acts, at, d, capacity), at)}
        />
      )}
      <small>
        {clip.photo
          ? "La foto conserva el encuadre original."
          : "Desplaza el fragmento para elegir otro instante de la misma toma."}{" "}
        {at < cuts.length - 1
          ? "Mover el corte reparte el tiempo entre las dos tomas. "
          : ""}
        {limits.musicPauseLimited &&
          "El corte solo se puede mover hasta donde se conserve la pausa de la música. "}
        Cada paso equivale a 1 o 5 fotogramas a 30 fps. La duración total se
        mantiene.
      </small>
    </div>
  );
}
