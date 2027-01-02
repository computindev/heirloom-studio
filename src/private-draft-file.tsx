import { useLayoutEffect, useRef, useState } from "react";
import { projectSignal } from "./agent/project-signal";
import { CompareEdits } from "./compare";
import { checkedListening, type EditStep } from "./draft";
import {
  draftFileLimit,
  invalidDraftFile,
  DraftFileError,
  readDraftFile,
  staleDraftFile,
  writeDraftFile,
  type DraftCopy,
} from "./draft-file";
import { sameMoment } from "./kept-moment";
import {
  finishChanges,
  reviewVersion,
  selectionChange,
} from "./proposal-review";
import type { Project } from "./schemas/commands";
import { draftReviewSignal } from "./server/functions/api";
import { timecode } from "./trim";

function Changes({
  p,
  open,
  file,
}: {
  p: Project;
  open: EditStep;
  file: EditStep;
}) {
  const before = reviewVersion(
    open.edit.acts,
    p.catalog!,
    open.edit.finish,
    open.edit.keptMoment,
  );
  const after = reviewVersion(
    file.edit.acts,
    p.catalog!,
    file.edit.finish,
    file.edit.keptMoment,
  );
  const changes: { label: string; saved: string; proposal: string }[] =
    finishChanges(before, after);
  function protection(step: EditStep) {
    const mark = step.edit.keptMoment;
    if (!mark) return "Sin toma protegida";
    const source = p.catalog!.clips.find((c) => c.clipId === mark.clipId);
    return (
      (mark.answer ? "Respuesta protegida · " : "") +
      (source?.description || "Toma protegida") +
      " · " +
      timecode(mark.inFrame) +
      " – " +
      timecode(mark.outFrame)
    );
  }
  if (!sameMoment(open.edit.keptMoment, file.edit.keptMoment))
    changes.push({
      label: "Protección",
      saved: protection(open),
      proposal: protection(file),
    });
  return (
    <>
      <p>{selectionChange(before, after)}</p>
      {!!changes.length && (
        <ul>
          {changes.map((x) => (
            <li key={x.label}>
              <b>{x.label}</b> · {x.saved} <span aria-label="pasa a">→</span>{" "}
              {x.proposal}
            </li>
          ))}
        </ul>
      )}
      <CompareEdits
        p={p}
        acts={file.edit.acts}
        finish={file.edit.finish}
        fileReview={{ open: open.edit, incoming: file.edit }}
      />
    </>
  );
}

export function PrivateDraftFile({
  p,
  current,
  previous,
  changed,
  disabled,
  pendingRecovery,
  onReview,
  restore,
}: {
  p: Project;
  current: EditStep;
  previous?: EditStep;
  changed: boolean;
  disabled: boolean;
  pendingRecovery: boolean;
  onReview: (open: boolean) => void;
  restore: (file: DraftCopy) => void;
}) {
  const [includePrevious, include] = useState(false);
  const [copy, offer] = useState<DraftCopy>();
  const [error, warn] = useState("");
  const [notice, report] = useState("");
  const [checking, check] = useState(false);
  const reviewing = !!copy || checking;
  useLayoutEffect(() => {
    onReview(reviewing);
    return () => onReview(false);
  }, [onReview, reviewing]);
  const request = useRef(0);
  const opener = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // Do this in the same commit that mounts the review. A later frame can
  // otherwise interrupt a selection or paste in a field the owner has moved to.
  useLayoutEffect(() => {
    if (copy && document.activeElement === opener.current)
      heading.current?.focus();
  }, [copy]);
  const signal = projectSignal(p);
  const blocked = pendingRecovery || disabled;
  // Clear private review data on a different local decision, changed subject,
  // or unmount. A slow file read or signal reply cannot re-open a dismissed copy.
  useLayoutEffect(() => {
    dismiss();
    return () => {
      request.current++;
    };
  }, [current.edit, signal, blocked]);

  function dismiss() {
    request.current++;
    offer(undefined);
    warn("");
    report("");
    include(false);
    check(false);
  }

  function download() {
    try {
      const raw = writeDraftFile(
        p,
        current,
        includePrevious ? previous : undefined,
      );
      const blob = new Blob([raw], { type: "application/json" });
      if (blob.size > draftFileLimit) throw Error();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "heirloom-borrador-privado.json";
      try {
        link.click();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      include(false);
      warn("");
      report(
        "Descarga solicitada. Para continuar, abre el archivo en este proyecto. Para descartarlo, bórralo de tu dispositivo.",
      );
    } catch {
      warn("No se pudo descargar la copia de este montaje.");
    }
  }

  async function review(file?: File) {
    const id = ++request.current;
    const inspected = copy;
    if (file) offer(undefined);
    warn("");
    report("");
    check(true);
    try {
      if (file && file.size > draftFileLimit)
        throw new DraftFileError("El archivo supera 1 MB.");
      const next = file ? readDraftFile(p, await file.text()) : inspected;
      if (!next || request.current !== id) return;
      if (
        !(await checkedListening(p, next.current.edit)) ||
        (next.previous && !(await checkedListening(p, next.previous.edit)))
      )
        throw new DraftFileError(staleDraftFile);
      if (request.current !== id) return;
      // Only the project ID goes to the owner endpoint. Recheck at selection
      // and at application, including while another Studio tab is editing.
      const latest = await draftReviewSignal({ data: p.id }).catch(() => {
        throw new DraftFileError(
          "No se pudo comprobar la versión del proyecto. Vuelve a abrir el archivo.",
        );
      });
      if (request.current !== id) return;
      if (latest !== signal) throw new DraftFileError(staleDraftFile);
      if (file) {
        offer(next);
      } else {
        offer(undefined);
        restore(next);
        opener.current?.focus();
      }
    } catch (cause) {
      if (request.current !== id) return;
      offer(undefined);
      warn(cause instanceof DraftFileError ? cause.message : invalidDraftFile);
    } finally {
      if (request.current === id) check(false);
    }
  }

  return (
    <details
      className="privateDraft"
      onToggle={(e) => {
        if (e.target === e.currentTarget && !e.currentTarget.open) dismiss();
      }}
    >
      <summary>Continuar otro día</summary>
      <div className="stack">
        {changed && (
          <div className="stack">
            <p>
              Guarda un archivo privado con los cortes, el sonido, la toma
              protegida y los rótulos del montaje. Cualquiera con el archivo
              puede leerlo. Se abre en la versión {p.revision} de este proyecto.
            </p>
            {previous && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={includePrevious}
                  onChange={(e) => include(e.currentTarget.checked)}
                />
                Incluir el paso anterior para deshacer el último cambio. Puede
                contener títulos o tomas que quitaste.
              </label>
            )}
            <div className="actions">
              <button type="button" onClick={download}>
                Descargar copia del borrador
              </button>
            </div>
          </div>
        )}
        {pendingRecovery ? (
          <p>Recupera o descarta primero el borrador de esta pestaña.</p>
        ) : (
          <label>
            Abrir una copia para revisar
            <input
              ref={opener}
              type="file"
              accept=".json,application/json"
              disabled={disabled}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                if (file) void review(file);
              }}
            />
          </label>
        )}
        {checking && <small role="status">Comprobando la versión…</small>}
        {notice && <small role="status">{notice}</small>}
        {!!error && <p role="alert">{error}</p>}
        {copy && (
          <section className="stack" aria-label="Revisión del borrador">
            <h3 tabIndex={-1} ref={heading}>
              Revisar el borrador de la versión {p.revision}
            </h3>
            <Changes p={p} open={current} file={copy.current} />
            {copy.previous && (
              <small>
                Esta copia incluye un paso anterior. Puedes volver a él con
                Deshacer.
              </small>
            )}
            <div className="actions">
              <button
                type="button"
                onClick={() => {
                  dismiss();
                  opener.current?.focus();
                }}
              >
                Cerrar sin usar
              </button>
              <button
                type="button"
                disabled={blocked || checking}
                onClick={() => void review()}
              >
                Usar como borrador
              </button>
            </div>
          </section>
        )}
      </div>
    </details>
  );
}
