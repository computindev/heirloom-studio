import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  type PhotoDetail,
  detailTiming,
  detailLabel,
  detailView,
  detailZoom,
  voiceAudio,
  voicePhotos,
  voiceRanges,
  voiceLimit,
} from "./voice-note";

function usePreview(file?: File) {
  const [preview, setPreview] = useState<{ file: File; url: string }>();
  useEffect(() => {
    if (!file) {
      setPreview(undefined);
      return;
    }
    const next = URL.createObjectURL(file);
    setPreview({ file, url: next });
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return preview?.file === file ? preview?.url : undefined;
}
const regions = [
  "Arriba a la izquierda",
  "Arriba al centro",
  "Arriba a la derecha",
  "Centro a la izquierda",
  "Centro",
  "Centro a la derecha",
  "Abajo a la izquierda",
  "Abajo al centro",
  "Abajo a la derecha",
];

function Photo({
  file,
  cell,
  choose,
  onReady,
}: {
  file: File;
  cell?: number;
  choose?: (cell: number) => void;
  onReady?: (file: File, ok: boolean) => void;
}) {
  // In older Chromium the children of a size-query container can
  // disappear when the image changes inside an open <details>.
  // Fit the photo and its grid to the very same box after each resize.
  const frame = useRef<HTMLDivElement>(null);
  const [box, fit] = useState<{ width: number; height: number }>();
  useEffect(() => {
    if (!frame.current) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      fit({ width, height });
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  const src = usePreview(file);
  const [size, measure] = useState<{ src: string; ratio: number }>();
  const ratio = size?.src === src ? size?.ratio : undefined;
  const view = cell === undefined ? undefined : detailView(cell);
  const width = ratio && box ? Math.min(box.width, box.height * ratio) : 0;
  return (
    <div className="storyFrame" ref={frame}>
      {src && (
        <div style={ratio ? { width, height: width / ratio } : undefined}>
          <img
            key={src}
            src={src}
            alt={file.name}
            onLoad={(e) => {
              const img = e.currentTarget;
              measure({ src, ratio: img.naturalWidth / img.naturalHeight });
              onReady?.(file, true);
            }}
            onError={() => {
              measure(undefined);
              onReady?.(file, false);
            }}
            style={
              view && !choose
                ? {
                    transform: `scale(${detailZoom})`,
                    transformOrigin: `${view.x * 100}% ${view.y * 100}%`,
                  }
                : undefined
            }
          />
          {choose && width > 0 && (
            <div role="group" aria-label="Zona de la foto">
              {regions.map((text, i) => (
                <button
                  type="button"
                  key={text}
                  aria-label={text}
                  aria-pressed={cell === i}
                  title={text}
                  onClick={() => choose(i)}
                />
              ))}
              {view && (
                <span
                  className="detailArea"
                  aria-hidden
                  style={{
                    left: view.left * 100 + "%",
                    top: view.top * 100 + "%",
                    width: view.size * 100 + "%",
                    height: view.size * 100 + "%",
                  }}
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DetailPicker({
  photos,
  index,
  choice,
  when,
  onChoose,
  onListen,
  disabled,
}: {
  photos: File[];
  index: number;
  choice?: PhotoDetail;
  when?: { start: number; end: number };
  onChoose: (next?: PhotoDetail) => void;
  onListen: (start: number) => void;
  disabled: boolean;
}) {
  const [which, pick] = useState(index);
  const [loaded, ready] = useState<File>();
  const current = choice?.photo === which + 1 ? choice.cell : undefined;
  return (
    <details
      className="voiceDetail"
      onToggle={(e) => {
        if (e.currentTarget.open) pick(choice ? choice.photo - 1 : index);
      }}
    >
      <summary>
        {choice ? detailLabel(choice) : "Acercar un detalle de una foto"}
      </summary>
      <fieldset disabled={disabled} className="detailFields">
        <label>
          Foto para explorar
          <select value={which} onChange={(e) => pick(Number(e.target.value))}>
            {photos.map((file, i) => (
              <option key={i} value={i}>
                {i + 1} · {file.name}
              </option>
            ))}
          </select>
        </label>
        <small>
          Elige una zona. Se verá más grande un momento y volverá la foto
          entera. Puedes elegir un solo detalle en la historia.
        </small>
        <div className="detailMap">
          <Photo
            key={which}
            file={photos[which]}
            onReady={(file, ok) => ready(ok ? file : undefined)}
            cell={current}
            choose={(cell) => onChoose({ photo: which + 1, cell })}
          />
        </div>
        {loaded === photos[which] && (
          <label>
            Zona que quieres ampliar
            <select
              value={current ?? ""}
              onChange={(e) =>
                onChoose({ photo: which + 1, cell: Number(e.target.value) })
              }
            >
              <option disabled value="">
                Elige una zona
              </option>
              {regions.map((region, i) => (
                <option value={i} key={i}>
                  {region}
                </option>
              ))}
            </select>
          </label>
        )}
        <small role="status">
          {choice && when && (
            <>
              {detailLabel(choice)} · {regions[choice.cell]} ·{" "}
              {time(when.start)} – {time(when.end)}
            </>
          )}
        </small>
        {choice && when && (
          <>
            <button type="button" onClick={() => onListen(when.start)}>
              Probar con la voz
            </button>
            <button type="button" onClick={() => onChoose()}>
              Quitar el detalle
            </button>
            <small>
              Después puedes quitarlo en Montaje, en «Foto sobre la voz».
            </small>
          </>
        )}
      </fieldset>
    </details>
  );
}

const time = (frame: number) =>
  (frame / 30).toFixed(2).replace(".", ",") + " s";

export function VoiceNoteForm({
  onBusy,
}: {
  onBusy: (value: boolean) => void;
}) {
  const [memo, setMemo] = useState<File>(),
    [photos, setPhotos] = useState<File[]>([]);
  const [measuredFrames, setMeasuredFrames] = useState<number>();
  const [seconds, setSeconds] = useState(0),
    [at, seek] = useState(0);
  const player = useRef<HTMLAudioElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  function showPreview() {
    screen.current?.scrollIntoView({ block: "start", behavior: "instant" });
    player.current?.focus({ preventScroll: true });
  }
  const [playing, setPlaying] = useState(false);
  const [cuts, setCuts] = useState<number[]>();
  const [detail, setDetail] = useState<PhotoDetail>();
  const [unreadable, markUnreadable] = useState(new Set<File>());
  function readPhoto(file: File, ok: boolean) {
    markUnreadable((previous) => {
      if (previous.has(file) === !ok) return previous;
      const next = new Set(previous);
      if (ok) next.delete(file);
      else next.add(file);
      return next;
    });
  }
  const bad = photos.find((f) => unreadable.has(f));
  const [cueError, setCueError] = useState("");
  const [title, setTitle] = useState(""),
    [credit, setCredit] = useState("");
  const [permission, allow] = useState(false),
    [review, setReview] = useState(false);
  const [error, setError] = useState("");
  const [commandId, setCommandId] = useState(() => crypto.randomUUID());
  const url = usePreview(memo);
  // MP3 browser metadata may count encoder padding. The local decoder
  // checks the actual sample count before accepting the recording.
  const estimated = Math.ceil(seconds * 30);
  const frames =
    measuredFrames ??
    (memo?.name.toLowerCase().endsWith(".mp3") && seconds <= 60.3
      ? Math.min(1800, estimated)
      : estimated);
  const enoughTime =
    measuredFrames === undefined
      ? seconds >= 2 * Math.max(3, photos.length)
      : measuredFrames >= 60 * Math.max(3, photos.length);
  const canReview =
    !bad &&
    !!memo &&
    !!title.trim() &&
    !!credit.trim() &&
    photos.length >= 3 &&
    seconds > 0 &&
    enoughTime &&
    frames <= 1800;
  useEffect(() => {
    if (review) showPreview();
  }, [review]);
  useEffect(() => {
    if (!review || !playing) return;
    let raf = 0;
    function followPlayer() {
      if (player.current) seek(player.current.currentTime);
      raf = requestAnimationFrame(followPlayer);
    }
    followPlayer();
    return () => cancelAnimationFrame(raf);
  }, [review, playing]);
  const changes =
    cuts ??
    (canReview
      ? voiceRanges(frames, photos.length)
          .slice(1)
          .map((range) => range.inFrame)
      : []);
  const index = changes.filter((frame) => frame <= at * 30).length;
  const complete = cuts === undefined || cuts.length === photos.length - 1;
  const minCue = (cuts?.at(-1) ?? 0) + 60;
  const maxCue = frames - 60 * (photos.length - 1 - (cuts?.length ?? 0));
  const when =
    detail && complete && canReview
      ? detailTiming(detail, frames, photos.length, cuts)
      : undefined;
  const closeUp = when && at * 30 >= when.start && at * 30 < when.end;
  const create = useMutation({
    mutationFn: async () => {
      const data = new FormData();
      data.append("memo", memo!);
      photos.forEach((f) => data.append("photo", f));
      if (cuts !== undefined) data.set("cuts", JSON.stringify(cuts));
      if (detail) data.set("detail", JSON.stringify(detail));
      data.set("reviewFrames", String(frames));
      for (const [key, value] of Object.entries({
        name: title.trim(),
        credit: credit.trim(),
        permission: "local-voice-v1",
        commandId,
      }))
        data.set(key, value);
      const res = await fetch("/api/import", {
        method: "POST",
        headers: { "x-heirloom-import": "1", "x-heirloom-voice-note": "1" },
        body: data,
      });
      if (res.status === 409) {
        const { reviewFrames } = await res.json();
        if (
          Number.isInteger(reviewFrames) &&
          reviewFrames >= photos.length * 60 &&
          reviewFrames <= 1800
        ) {
          setMeasuredFrames(reviewFrames);
          setDetail(undefined);
          // Keep the valid prefix. Later cues may leave less than two
          // seconds each for the photos still to come.
          if (cuts)
            setCuts(
              cuts.filter(
                (frame, i) =>
                  frame <= reviewFrames - (photos.length - i - 1) * 60,
              ),
            );
          setCueError("");
          rewind();
          allow(false);
          setCommandId(crypto.randomUUID());
          throw Error(
            (detail
              ? "El detalle se quitó al cambiar la duración. Vuelve a elegirlo. "
              : "") +
              (cuts
                ? "Se revisaron las marcas según la duración de la grabación. "
                : "La duración comprobada en este dispositivo cambia el reparto de las fotos. ") +
              "Escucha de nuevo los cambios y confirma el permiso.",
          );
        }
      }
      if (!res.ok) throw Error(await res.text());
      return (await res.json()).projectId as string;
    },
    onMutate: () => onBusy(true),
    onSuccess: (id) => location.assign("/projects/" + encodeURIComponent(id)),
    onError: () => onBusy(false),
  });
  function changeCues(next: number[] | undefined) {
    setCuts(next);
    changeDetail();
  }
  function changeDetail(next?: PhotoDetail) {
    setDetail(next);
    setCueError("");
    allow(false);
    create.reset();
    setCommandId(crypto.randomUUID());
  }
  function mark() {
    if (!player.current || !cuts || complete) return;
    const frame = Math.round(player.current.currentTime * 30);
    if (!Number.isInteger(frame) || frame < minCue || frame > maxCue) {
      setCueError(
        "Cada foto necesita al menos 2 s. Marca este cambio entre " +
          time(minCue) +
          " y " +
          time(maxCue) +
          ".",
      );
      return;
    }
    changeCues([...cuts, frame]);
  }
  function rewind(to = 0) {
    if (!player.current) return;
    player.current.pause();
    player.current.currentTime = to;
    seek(to);
  }
  function edit() {
    changeCues(undefined);
    setPlaying(false);
    setReview(false);
  }
  return (
    <section className="stack voiceStory">
      <h2>Una historia en voz propia</h2>
      {!review ? (
        <>
          <p>
            Escoge una grabación y ordena de 3 a 5 fotos para acompañarla. La
            voz se conserva entera, sin música ni transcripción.
          </p>
          <label>
            Nombre de la película
            <input
              data-first-focus
              value={title}
              maxLength={80}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            ¿De quién es la voz?
            <input
              value={credit}
              maxLength={80}
              onChange={(e) => setCredit(e.target.value)}
              placeholder="Nombre o apodo para el crédito"
            />
          </label>
          <label>
            Grabación · WAV, M4A o MP3
            <input
              type="file"
              accept=".wav,.m4a,.mp3"
              onChange={(e) => {
                const f = e.target.files?.[0];
                setSeconds(0);
                setMeasuredFrames(undefined);
                seek(0);
                const valid =
                  f &&
                  f.size > 0 &&
                  f.size <= voiceLimit &&
                  voiceAudio.test(f.name);
                setMemo(valid ? f : undefined);
                setError(
                  f && !valid
                    ? "Elige una grabación compatible de hasta 32 MiB."
                    : "",
                );
              }}
            />
          </label>
          <small>Hasta 60 s de voz. Cada foto necesita al menos 2 s.</small>
          <label>
            Fotografías · JPG, PNG o WebP
            <input
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.webp"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (
                  photos.length + files.length > 5 ||
                  files.some(
                    (f) =>
                      !voicePhotos.test(f.name) ||
                      !f.size ||
                      f.size > voiceLimit,
                  )
                ) {
                  setError(
                    "Elige hasta 5 fotos compatibles, de hasta 32 MiB cada una.",
                  );
                  return;
                }
                setPhotos([...photos, ...files]);
                setError("");
              }}
            />
          </label>
          {photos.map((f, i) => (
            <div key={i} className="voiceRow">
              <div>
                <Photo file={f} onReady={readPhoto} />
              </div>
              <span title={f.name}>
                <b>{i + 1}</b> <span>{f.name}</span>
              </span>
              <button
                type="button"
                disabled={!i}
                aria-label={"Adelantar " + f.name}
                onClick={() => {
                  const next = [...photos];
                  [next[i - 1], next[i]] = [next[i], next[i - 1]];
                  setPhotos(next);
                }}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={"Quitar " + f.name}
                onClick={() => {
                  readPhoto(f, true);
                  setPhotos(photos.filter((_, j) => i !== j));
                }}
              >
                Quitar
              </button>
            </div>
          ))}
        </>
      ) : (
        <>
          <p>
            <strong>{title}</strong> · Voz de {credit}
          </p>
          <div className="voiceScreen" ref={screen}>
            {photos.map((file, i) => (
              <div key={i} hidden={i !== index}>
                <Photo
                  file={file}
                  onReady={readPhoto}
                  cell={
                    closeUp && detail?.photo === i + 1 ? detail.cell : undefined
                  }
                />
              </div>
            ))}
          </div>
          <small className="voiceCaption">
            {closeUp ? "Detalle · " : ""}Foto {index + 1} de {photos.length} ·{" "}
            <span title={photos[index].name}>{photos[index].name}</span>
          </small>
        </>
      )}
      {url && (
        <audio
          key={url + String(review)}
          ref={player}
          aria-label="Escuchar la grabación"
          controls
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onSeeked={(e) => seek(e.currentTarget.currentTime)}
          preload="metadata"
          src={url}
          onLoadedMetadata={(e) =>
            setSeconds(
              Number.isFinite(e.currentTarget.duration)
                ? e.currentTarget.duration
                : 0,
            )
          }
          onTimeUpdate={(e) => seek(e.currentTarget.currentTime)}
          onError={() => {
            setSeconds(0);
            setError(
              "No se puede escuchar este audio. Prueba con una copia WAV o MP3.",
            );
          }}
        />
      )}
      {seconds > 0 && !review && (
        <small>
          {memo?.name} ·{" "}
          {(measuredFrames === undefined
            ? seconds
            : measuredFrames / 30
          ).toFixed(1)}{" "}
          s
          {frames > 1800
            ? " · Elige una grabación de hasta 60 s."
            : !enoughTime
              ? " · Esta grabación necesita al menos 2 s por foto."
              : ""}
        </small>
      )}
      {bad && (
        <p role="alert">
          No se puede ver «{bad.name}».{" "}
          {review
            ? "Vuelve a la selección y elige otra copia."
            : "Quita esa foto o elige otra copia."}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {!review ? (
        <button
          className="primary"
          disabled={!canReview}
          onClick={() => {
            seek(0);
            setPlaying(false);
            setReview(true);
          }}
        >
          Revisar mi historia
        </button>
      ) : (
        <>
          {complete && canReview && (
            <DetailPicker
              photos={photos}
              index={index}
              choice={detail}
              when={when}
              onChoose={changeDetail}
              disabled={create.isPending}
              onListen={(start) => {
                rewind(Math.max(0, start / 30 - 1));
                showPreview();
                player.current
                  ?.play()
                  .catch(() =>
                    setError(
                      "Pulsa reproducir para probar el detalle con la voz.",
                    ),
                  );
              }}
            />
          )}
          <fieldset className="voiceTiming" disabled={create.isPending}>
            <legend>Cambios de foto</legend>
            {cuts === undefined ? (
              <>
                <p>Las fotos se reparten por igual a lo largo de la voz.</p>
                <button
                  type="button"
                  onClick={() => {
                    rewind();
                    changeCues([]);
                    showPreview();
                  }}
                >
                  Elegir cuándo cambia cada foto
                </button>
              </>
            ) : (
              <>
                <p>
                  Escucha la voz y marca la entrada de la siguiente foto.
                  También puedes pausar o buscar un instante en el reproductor.
                </p>
                <div role="status">
                  {complete
                    ? "Todos los cambios están marcados. Puedes volver a escuchar la historia."
                    : minCue === maxCue
                      ? "Solo queda un instante posible para la siguiente foto."
                      : "Siguiente cambio: foto " +
                        (cuts.length + 2) +
                        ", entre " +
                        time(minCue) +
                        " y " +
                        time(maxCue) +
                        "."}
                </div>
                {cueError && <p role="alert">{cueError}</p>}
                {!complete &&
                  (minCue === maxCue ? (
                    <button
                      type="button"
                      onClick={() => {
                        changeCues([...cuts, minCue]);
                        rewind(minCue / 30);
                      }}
                    >
                      Fijar foto {cuts.length + 2} en {time(minCue)}
                    </button>
                  ) : (
                    <button type="button" onClick={mark}>
                      Marcar entrada de la foto {cuts.length + 2}
                    </button>
                  ))}
                <ol aria-label="Entradas de las fotos">
                  {photos.map((file, i) => (
                    <li key={i}>
                      {file.name} ·{" "}
                      {i === 0
                        ? time(0)
                        : cuts[i - 1] === undefined
                          ? "Por marcar"
                          : time(cuts[i - 1])}
                    </li>
                  ))}
                </ol>
                {cuts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      rewind(Math.max(0, cuts[cuts.length - 1] / 30 - 1));
                      changeCues(cuts.slice(0, -1));
                    }}
                  >
                    Deshacer último cambio
                  </button>
                )}
                {complete && (
                  <button
                    type="button"
                    onClick={() => {
                      rewind();
                      showPreview();
                      player.current
                        ?.play()
                        .catch(() =>
                          setCueError(
                            "Pulsa reproducir para volver a escuchar la historia.",
                          ),
                        );
                    }}
                  >
                    Escuchar desde el principio
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    rewind();
                    changeCues(undefined);
                  }}
                >
                  Volver al reparto por igual
                </button>
              </>
            )}
          </fieldset>
          <p>
            {detail && when && (
              <>
                <strong>
                  {detailLabel(detail)} · {regions[detail.cell]}
                </strong>
                <br />
                Se verá de {time(when.start)} a {time(when.end)}.{" "}
              </>
            )}
            La voz se conserva entera. Después de crear la película, mover una
            toma también mueve su parte de la grabación.
          </p>
          <p>
            Heirloom guardará una copia local de la grabación y las fotos. Al
            guardar una copia portátil, elige incluir originales para llevar
            también el archivo de audio tal como lo recibiste.
          </p>
          <label className="consent">
            <input
              type="checkbox"
              checked={permission}
              disabled={!canReview || !complete || create.isPending}
              onChange={(e) => allow(e.target.checked)}
            />{" "}
            Tengo permiso para usar esta voz y estas fotos en una película
            familiar local.
          </label>
          {create.isError && <p role="alert">{create.error.message}</p>}
          <button
            className="primary"
            disabled={
              !canReview || !complete || !permission || create.isPending
            }
            onClick={() => create.mutate()}
          >
            {create.isPending
              ? "Preparando la película…"
              : "Crear película local"}
          </button>
          <button disabled={create.isPending} onClick={edit}>
            {detail
              ? "Volver a la selección y borrar los cambios"
              : cuts?.length
                ? "Volver a la selección y borrar las marcas"
                : "Volver a la selección"}
          </button>
        </>
      )}
    </section>
  );
}
