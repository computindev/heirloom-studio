import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { recoveryKey } from "./draft";
import { takeVoiceReply } from "./library-finder-handoff";
import type { ReplyPlacement } from "./keep-reply";
import { useNotebookChanges } from "./notebook-notifications";
import type { Project } from "./schemas/commands";
import { voiceReply } from "./server/functions/finder";
import { previewClock } from "./clip-search";
import { timecode } from "./trim";

type Review = NonNullable<Awaited<ReturnType<typeof voiceReply>>>;
const expired =
  "El fragmento o la edición ya no están disponibles. Vuelve a Inicio para revisar la sugerencia.";
const held =
  "Ya hay decisiones pendientes. Revisa tu borrador o la propuesta antes de añadir la voz.";

function sameEdition(p: Project, review: Review) {
  return (
    p.id === review.projectId &&
    p.revision === review.revision &&
    p.output?.id === review.movieId &&
    p.output.receipt?.final.sha256 === review.sha256 &&
    p.edl?.catalogHash === review.catalog
  );
}

export function VoiceReplyReview({
  p,
  blocked,
  apply,
}: {
  p: Project;
  blocked: boolean;
  apply: (placement: ReplyPlacement) => void;
}) {
  const [token, setToken] = useState<string>();
  const [review, setReview] = useState<Review | null>();
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const next = takeVoiceReply(p.id);
    if (next) setToken(next);
  }, [p.id]);

  useEffect(() => {
    if (token) panel.current?.focus();
  }, [token]);

  function cancel() {
    request.current?.abort();
    request.current = null;
  }
  async function check(accept = false) {
    cancel();
    if (!token || blocked) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const result = await voiceReply({
        data: token,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!result || !sameEdition(p, result)) return setReview(null);
      if (accept) {
        // Storage can change while the movie hash is being checked.
        if (
          sessionStorage.getItem(recoveryKey(p)) ||
          JSON.stringify(result) !== JSON.stringify(review) ||
          "error" in result.placement
        )
          return setReview(null);
        setToken(undefined);
        document.dispatchEvent(new Event("heirloom:pause"));
        apply(result.placement);
      } else {
        setReview(result);
      }
    } catch {
      if (!controller.signal.aborted) setReview(null);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  const movie = p.output?.id,
    sha = p.output?.receipt?.final.sha256;
  useLayoutEffect(() => {
    setReview(undefined);
    if (token && !blocked) void check();
    return cancel;
  }, [token, blocked, p.revision, movie, sha, p.edl?.catalogHash]);
  useNotebookChanges(() => {
    setReview(undefined);
    void check();
  }, !!token && !blocked);

  if (!token) return null;
  const problem = blocked
    ? held
    : review === null || (review && !sameEdition(p, review))
      ? expired
      : review && "error" in review.placement
        ? review.placement.error
        : undefined;
  const plan = review && !("error" in review.placement) && review.placement;
  return (
    <section
      ref={panel}
      tabIndex={-1}
      className="recovery"
      aria-label="Una voz para el montaje"
    >
      <div aria-live="polite">
        <b>Una voz para el montaje</b>
        {problem ? (
          <small>{problem}</small>
        ) : plan ? (
          <>
            <small>
              Después de la toma {plan.after} · {timecode(plan.frame)}.{" "}
              {plan.reason}
            </small>
            <small>
              Clip {review.clipNumber} ·{" "}
              {previewClock(plan.shot.inFrame, plan.shot.outFrame)} ·{" +"}
              {((plan.shot.outFrame - plan.shot.inFrame) / 30).toLocaleString(
                "es-ES",
                { maximumFractionDigits: 2 },
              )}{" "}
              s de sonido original sin música.
            </small>
          </>
        ) : (
          <small>Comprobando la edición y el permiso para esta voz…</small>
        )}
      </div>
      <button
        onClick={() => {
          cancel();
          setToken(undefined);
        }}
      >
        Dejar el montaje como está
      </button>
      {!problem && plan && (
        <button
          className="primary"
          disabled={busy}
          onClick={() => void check(true)}
        >
          Añadir al borrador
        </button>
      )}
    </section>
  );
}
