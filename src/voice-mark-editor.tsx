import { useEffect, useRef, useState } from "react";
import { ClipPreview } from "./clip-explorer";
import { clipTime, previewClock } from "./clip-search";
import { canMarkRange, markLimits, safeMarkWords } from "./voice-mark";
import type { Catalog } from "./schemas/contracts";
import type { VoiceMark, YearUpdate } from "./server/editorial/years";

type Recording = Catalog["clips"][number];
type Actions = Extract<
  YearUpdate["action"],
  { kind: "markVoice" | "unmarkVoice" }
>;
type Props = {
  clip: Recording;
  projectId: string;
  saved?: VoiceMark;
  year: number;
  busy: boolean;
  edit: (action: Actions, success: string) => Promise<boolean>;
};

function seconds(frame: number) {
  return String(Math.round((frame * 1000) / 30) / 1000);
}
function frame(value: string) {
  return value.trim() ? Math.round(Number(value) * 30) : NaN;
}

export function VoiceMarkEditor({
  clip,
  projectId,
  saved,
  year,
  edit,
  busy,
}: Props) {
  const container = useRef<HTMLDetailsElement>(null);
  const [start, from] = useState(seconds(saved?.inFrame ?? 0));
  const [end, until] = useState(
    seconds(saved?.outFrame ?? Math.min(clip.frames, markLimits.maxFrames)),
  );
  const [words, write] = useState(saved?.words ?? "");
  const [preview, listen] = useState(false);
  const [heard, confirm] = useState(false);
  const [notice, show] = useState("");
  const inFrame = frame(start),
    outFrame = frame(end);
  const rangeOK = canMarkRange(clip, inFrame, outFrame);
  const { sourceHash } = clip;
  const earlier = Math.max(0, inFrame - 15),
    later = Math.min(clip.frames, outFrame + 15);
  function extend(a: number, b: number) {
    reset();
    from(seconds(a));
    until(seconds(b));
    document.dispatchEvent(new Event("heirloom:pause"));
    listen(true);
  }
  const unchanged =
    saved &&
    inFrame === saved.inFrame &&
    outFrame === saved.outFrame &&
    words.trim() === saved.words;
  const ready = rangeOK && heard && safeMarkWords(words) && !busy && !unchanged;
  function reset() {
    listen(false);
    confirm(false);
    show("");
  }
  useEffect(() => {
    const box = container.current!;
    const parent = box.parentElement?.closest("details");
    function close() {
      if (!parent?.open || !box.open) listen(false);
    }
    parent?.addEventListener("toggle", close);
    document.addEventListener("heirloom:pause", reset);
    return () => {
      parent?.removeEventListener("toggle", close);
      document.removeEventListener("heirloom:pause", reset);
    };
  }, []);
  return (
    <details
      className="voiceMark"
      ref={container}
      onToggle={(e) => {
        if (!e.currentTarget.open) listen(false);
      }}
    >
      <summary>
        {saved
          ? "Frase marcada por ti · " +
            previewClock(saved.inFrame, saved.outFrame)
          : "Marcar una frase que escuché"}
      </summary>
      <form
        autoComplete="off"
        className="yearFields"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!ready) return;
          listen(false);
          if (
            !(await edit(
              {
                kind: "markVoice",
                mark: { sourceHash, inFrame, outFrame, words: words.trim() },
              },
              "Frase guardada en este estudio.",
            ))
          )
            show("Revisa el aviso de las notas antes de continuar.");
        }}
      >
        <p>
          Clip de {year} · {clipTime(clip.frames)}. Escucha un tramo de hasta 30
          segundos y escribe lo que oyes.
        </p>
        <div className="voiceMarkTime">
          <label>
            Desde (s)
            <input
              type="number"
              min="0"
              max={seconds(clip.frames)}
              step="any"
              inputMode="decimal"
              value={start}
              disabled={busy}
              onChange={(e) => {
                reset();
                from(e.target.value);
              }}
            />
          </label>
          <label>
            Hasta (s)
            <input
              type="number"
              min="0"
              max={seconds(clip.frames)}
              step="any"
              inputMode="decimal"
              value={end}
              disabled={busy}
              onChange={(e) => {
                reset();
                until(e.target.value);
              }}
            />
          </label>
        </div>
        {!rangeOK && (
          <small role="status">
            Elige entre 0,2 y 30 segundos dentro de este clip. Se omiten las
            conversaciones delicadas y el audio reservado.
          </small>
        )}
        <button
          type="button"
          disabled={!rangeOK || busy}
          onClick={() => {
            if (!preview) document.dispatchEvent(new Event("heirloom:pause"));
            listen(!preview);
          }}
        >
          {preview ? "Cerrar fragmento" : "Escuchar fragmento"}
        </button>
        {rangeOK && (
          <div className="actions">
            <button
              type="button"
              disabled={
                busy ||
                earlier === inFrame ||
                !canMarkRange(clip, earlier, outFrame)
              }
              onClick={() => extend(earlier, outFrame)}
            >
              Oír desde antes
            </button>
            <button
              type="button"
              disabled={
                busy ||
                later === outFrame ||
                !canMarkRange(clip, inFrame, later)
              }
              onClick={() => extend(inFrame, later)}
            >
              Oír un poco más
            </button>
            <small>Amplía el fragmento hasta medio segundo por vez.</small>
          </div>
        )}
        {rangeOK && preview && (
          <div
            onPlaying={(e) => {
              if (
                e.target instanceof HTMLVideoElement &&
                !e.target.muted &&
                e.target.volume > 0
              )
                confirm(true);
            }}
          >
            <ClipPreview
              clip={clip}
              src={`/api/media/${projectId}/${clip.proxyId}`}
              frame={inFrame}
              outFrame={outFrame}
              excerptOnly
            />
          </div>
        )}
        <label>
          Palabras que escuché
          <textarea
            rows={2}
            autoComplete="off"
            spellCheck={false}
            maxLength={markLimits.words}
            value={words}
            disabled={busy}
            onChange={(e) => {
              write(e.target.value);
              show("");
            }}
          />
        </label>
        {!!words && !safeMarkWords(words) && (
          <small role="status">
            Usa palabras de la grabación y deja fuera las frases delicadas.
          </small>
        )}
        <small>
          Una frase privada por original. Se consulta al elegir «Escuchar la
          misma frase en distintos años». El texto no se añade al vídeo ni a las
          copias de notas o proyectos. Puedes llevarte las frases que elijas en
          «Copiar o recuperar frases marcadas». Si cambias o eliminas la nota,
          se borra la frase.
        </small>
        {!heard && !unchanged && (
          <small>Reproduce el fragmento con sonido para guardar.</small>
        )}
        <div className="actions">
          <button className="primary" disabled={!ready}>
            {saved ? "Actualizar frase" : "Guardar frase"}
          </button>
          {saved && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (
                  !window.confirm(
                    "¿Quitar la frase de este original? Se conserva la nota de año.",
                  )
                )
                  return;
                listen(false);
                void edit(
                  { kind: "unmarkVoice", sourceHash },
                  "Frase eliminada. La nota se conserva.",
                );
              }}
            >
              Eliminar frase
            </button>
          )}
        </div>
        {notice && <small role="alert">{notice}</small>}
      </form>
    </details>
  );
}
