import { useId, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import "./story-picker.css";

type Still = {
  id: string;
  poster: string;
  label: string;
  description?: string;
  taken?: boolean;
  kind: string;
};

export function PhotoLook({
  stills,
  selected,
  title,
  portrait,
  busy,
  choose,
  close,
  error,
  thumbnails = false,
  detail,
}: {
  stills: Still[];
  selected: number;
  title: string;
  portrait: boolean;
  busy: boolean;
  choose: (index: number) => void;
  close: () => void;
  error?: string;
  thumbnails?: boolean;
  detail?: string;
}) {
  const [view, setView] = useState(selected);
  const [loaded, setLoaded] = useState("");
  const [failed, setFailed] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.querySelector<HTMLInputElement>("input:checked")?.focus();
    return () => element.close();
  }, []);
  const details = useId();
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
        <div>
          <h3 id="storyLookTitle">{title}</h3>
          {detail && <small>{detail}</small>}
        </div>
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
        <img
          key={still.poster}
          src={still.poster}
          alt={still.label}
          aria-describedby={still.description ? details + view : undefined}
          onLoad={() => {
            setLoaded(still.poster);
            setFailed("");
          }}
          onError={() => {
            setLoaded("");
            setFailed(still.poster);
          }}
        />
        <figcaption aria-live="polite">
          <strong>{still.label}</strong>
          <span>
            {still.kind} ·{" "}
            {view === selected
              ? "En esta toma"
              : "La toma usa la " + stills[selected].label.toLowerCase()}
          </span>
        </figcaption>
      </figure>
      <fieldset data-thumbnails={thumbnails || undefined}>
        <legend className="sr-only">Ver foto en grande</legend>
        {stills.map((item, i) => (
          <label key={item.id}>
            {thumbnails && <img loading="lazy" src={item.poster} alt="" />}
            <input
              type="radio"
              name="storyLookPhoto"
              aria-describedby={item.description ? details + i : undefined}
              disabled={busy || item.taken}
              checked={view === i}
              onChange={() => setView(i)}
            />
            {item.label}
            {item.taken && " · En otra toma"}
          </label>
        ))}
      </fieldset>
      {stills.map((item, i) =>
        item.description ? (
          <span key={item.id} id={details + i} hidden>
            {item.description}
          </span>
        ) : null,
      )}
      {(error || failed === still.poster) && (
        <small role="alert">{error || "No se pudo mostrar esta foto."}</small>
      )}
      <button
        type="button"
        disabled={
          busy || view === selected || still.taken || loaded !== still.poster
        }
        onClick={() => choose(view)}
      >
        Usar en esta toma
      </button>
    </dialog>
  );
}
