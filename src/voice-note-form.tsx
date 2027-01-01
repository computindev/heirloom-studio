import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { voiceAudio, voicePhotos, voiceRanges, voiceLimit } from "./voice-note";

function usePreview(file?: File) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) {
      setUrl("");
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}
function Photo({ file }: { file: File }) {
  const src = usePreview(file);
  return src ? (
    <img
      src={src}
      alt={file.name}
      style={{ objectFit: "contain", width: "100%", height: "100%" }}
    />
  ) : null;
}
export function VoiceNoteForm({
  onBusy,
}: {
  onBusy: (value: boolean) => void;
}) {
  const [memo, setMemo] = useState<File>(),
    [photos, setPhotos] = useState<File[]>([]);
  const [seconds, setSeconds] = useState(0),
    [at, seek] = useState(0);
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
    memo?.name.toLowerCase().endsWith(".mp3") && seconds <= 60.3
      ? Math.min(1800, estimated)
      : estimated;
  const canReview =
    !!memo &&
    !!title.trim() &&
    !!credit.trim() &&
    photos.length >= 3 &&
    seconds >= 2 * photos.length &&
    frames <= 1800;
  const index = canReview
    ? Math.max(
        0,
        voiceRanges(frames, photos.length).findIndex(
          (r) => r.outFrame > Math.min(frames - 1, Math.floor(at * 30)),
        ),
      )
    : 0;
  const create = useMutation({
    mutationFn: async () => {
      const data = new FormData();
      data.append("memo", memo!);
      photos.forEach((f) => data.append("photo", f));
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
      if (!res.ok) throw Error(await res.text());
      return (await res.json()).projectId as string;
    },
    onMutate: () => onBusy(true),
    onSuccess: (id) => location.assign("/projects/" + encodeURIComponent(id)),
    onError: () => onBusy(false),
  });
  function edit() {
    setReview(false);
    allow(false);
    create.reset();
    setCommandId(crypto.randomUUID());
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
                <Photo file={f} />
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
                onClick={() => setPhotos(photos.filter((_, j) => i !== j))}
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
          <div className="voiceScreen">
            <Photo file={photos[index]} />
          </div>
          <small className="voiceCaption">
            Foto {index + 1} de {photos.length} ·{" "}
            <span title={photos[index].name}>{photos[index].name}</span>
          </small>
        </>
      )}
      {url && (
        <audio
          key={url + String(review)}
          controls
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
          onError={() =>
            setError(
              "No se puede escuchar este audio. Prueba con una copia WAV o MP3.",
            )
          }
        />
      )}
      {seconds > 0 && !review && (
        <small>
          {memo?.name} · {seconds.toFixed(1)} s
          {frames > 1800
            ? " · Elige una grabación de hasta 60 s."
            : seconds < Math.max(3, photos.length) * 2
              ? " · Esta grabación necesita al menos 2 s por foto."
              : ""}
        </small>
      )}
      {error && <p role="alert">{error}</p>}
      {!review ? (
        <button
          className="primary"
          disabled={!canReview}
          onClick={() => {
            seek(0);
            setReview(true);
          }}
        >
          Revisar mi historia
        </button>
      ) : (
        <>
          <p>
            Heirloom guardará una copia local de la grabación y las fotos. Al
            guardar una copia portátil, elige incluir originales para llevar
            también el archivo de audio tal como lo recibiste.
          </p>
          <label className="consent">
            <input
              type="checkbox"
              checked={permission}
              disabled={create.isPending}
              onChange={(e) => allow(e.target.checked)}
            />{" "}
            Tengo permiso para usar esta voz y estas fotos en una película
            familiar local.
          </label>
          {create.isError && <p role="alert">{create.error.message}</p>}
          <button
            className="primary"
            disabled={!permission || create.isPending}
            onClick={() => create.mutate()}
          >
            {create.isPending
              ? "Preparando la película…"
              : "Crear película local"}
          </button>
          <button disabled={create.isPending} onClick={edit}>
            Volver a la selección
          </button>
        </>
      )}
    </section>
  );
}
