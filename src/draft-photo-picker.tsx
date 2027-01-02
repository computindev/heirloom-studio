import { similarPhotos } from "./story-photos";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Images } from "lucide-react";
import { projectSignal } from "./agent/project-signal";
import type { Sequence } from "./arrange";
import type { DraftEdit } from "./draft";
import { draftPhotoChoices, replaceDraftPhoto } from "./draft-photo";
import { PhotoLook } from "./photo-look";
import type { Catalog } from "./schemas/contracts";
import type { Project } from "./schemas/commands";
import { draftReviewSignal } from "./server/functions/api";

export function DraftPhotoPicker({
  p,
  edit,
  at,
  disabled,
  apply,
}: {
  p: Project;
  edit: DraftEdit;
  at: number;
  disabled: boolean;
  apply: (acts: Sequence, target: number) => void;
}) {
  const [photos, compare] = useState<readonly Catalog["clips"][number][]>();
  const [checking, check] = useState(false);
  const [error, report] = useState("");
  const request = useRef<AbortController | null>(null);
  const signal = projectSignal(p);
  function close() {
    request.current?.abort();
    request.current = null;
    check(false);
    report("");
    compare(undefined);
  }
  useLayoutEffect(() => {
    close();
    return () => {
      request.current?.abort();
    };
  }, [edit, at, signal, disabled]);
  const alternatives = useMemo(
    () => draftPhotoChoices(p, edit, at),
    [p, edit, at],
  );
  if (!alternatives.length) return null;
  const catalog = p.catalog!.clips;
  const selected = edit.acts.flat()[at];
  const original = catalog.find((c) => c.clipId === selected.clipId)!;
  const numbers = new Map(catalog.map((c, i) => [c.clipId, i + 1]));

  async function choose(index: number) {
    const chosen = photos?.[index];
    if (request.current || disabled || !index || !chosen) return;
    const guard = new AbortController();
    request.current = guard;
    check(true);
    report("");
    try {
      const latest = await draftReviewSignal({
        data: p.id,
        signal: guard.signal,
      });
      if (guard.signal.aborted) return;
      const acts = latest === signal && replaceDraftPhoto(p, edit, at, chosen);
      if (!acts) {
        report(
          latest === null
            ? "El montaje cambió o su catálogo no coincide. Conserva el borrador y revisa el proyecto antes de cambiar la foto."
            : "El montaje cambió. Espera a que se actualice el proyecto y vuelve a elegir la toma.",
        );
        return;
      }
      close();
      apply(acts, at);
    } catch {
      if (!guard.signal.aborted)
        report("No se pudo comprobar el montaje. Vuelve a intentarlo.");
    } finally {
      if (request.current === guard) {
        request.current = null;
        check(false);
      }
    }
  }
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={(e) => {
          e.currentTarget.focus({ preventScroll: true });
          document.dispatchEvent(new Event("heirloom:pause"));
          compare([original, ...alternatives]);
        }}
      >
        <Images size={16} aria-hidden /> Comparar fotos
      </button>
      {photos && (
        <PhotoLook
          title={"Toma " + (at + 1) + " · Comparar fotos"}
          detail="Solo cambia la imagen del borrador. Se mantienen la duración y el sonido."
          thumbnails
          stills={photos.map((c, i) => ({
            id: c.clipId,
            poster: "/api/media/" + p.id + "/" + c.keyframeIds[0],
            label: "Foto " + numbers.get(c.clipId),
            description: c.description,
            kind:
              i === 0
                ? "Actual"
                : similarPhotos(original, c)
                  ? "Parecida"
                  : "Del álbum",
          }))}
          selected={0}
          portrait={p.format === "portrait"}
          busy={checking}
          choose={choose}
          close={close}
          error={error}
        />
      )}
    </>
  );
}
