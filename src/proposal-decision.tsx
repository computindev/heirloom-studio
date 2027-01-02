import { useId, useMemo, useState } from "react";
import { sameMoment } from "./kept-moment";
import { proposalAnswerChoices } from "./proposal-answer";
import { ProposalBrief } from "./proposal-brief";
import { HearAnswer } from "./workbench";
import type { Project } from "./schemas/commands";
import type { KeptMoment } from "./schemas/contracts";
import { timecode } from "./trim";

// Mount once per proposal ID. A second request at the same project revision
// must never inherit a choice, a playback position or an approval.
export function ProposalDecision({
  p,
  busy,
  drafting,
  onAccept,
  onDiscard,
}: {
  p: Project;
  busy: boolean;
  drafting: boolean;
  onAccept: (mark?: KeptMoment) => void;
  onDiscard: () => void;
}) {
  const group = useId();
  const [reviewingSaved, setReviewingSaved] = useState(false);
  const [context, extend] = useState(false);
  const [selection, choose] = useState<KeptMoment>();
  const request = p.proposalReviewAnswerFor;
  const options = useMemo(
    () => (request ? proposalAnswerChoices(p, context) : []),
    [p, request, context],
  );
  const selected = selection && options.find((o) => sameMoment(o, selection));
  const at = p.edl?.acts.flat().findIndex((c) => c.cutId === request) ?? -1;
  const clip = p.catalog?.clips.find((c) => c.clipId === options[0]?.clipId);
  const blocked = busy || drafting || reviewingSaved;
  return (
    <>
      {p.catalog && p.edl && (
        <ProposalBrief
          p={p}
          proposedAnswer={selected}
          onReview={(side) =>
            setReviewingSaved(side !== "closed" && side !== "proposal")
          }
        />
      )}
      {request && (
        <section className="answerReview" aria-labelledby={group}>
          <h4 id={group}>¿Qué respuesta quieres conservar?</h4>
          {clip && options.length ? (
            <>
              <p>
                Toma {at + 1} · Escucha el original y elige una respuesta. Al
                exportar se guardan juntos el cambio de imagen y la voz con sus
                pausas.
              </p>
              <label className="answerContext">
                <input
                  type="checkbox"
                  checked={context}
                  disabled={busy}
                  onChange={(e) => {
                    choose(undefined);
                    extend(e.currentTarget.checked);
                  }}
                />
                Incluir el contexto audible antes y después
              </label>
              {options.map((answer, i) => (
                <div
                  className="answerChoice"
                  key={[context, answer.inFrame, answer.outFrame].join("/")}
                >
                  <label>
                    <input
                      type="radio"
                      name={group}
                      disabled={busy}
                      checked={answer === selected}
                      onChange={() => choose(answer)}
                    />
                    Respuesta {i + 1} ·{" "}
                    {((answer.outFrame - answer.inFrame) / 30).toLocaleString(
                      "es-CL",
                      { maximumFractionDigits: 2 },
                    )}{" "}
                    s
                  </label>
                  <HearAnswer p={p} original={clip} answer={answer} />
                </div>
              ))}
              <small role="status">
                {selected
                  ? "Elegida · Original " +
                    timecode(selected.inFrame) +
                    " – " +
                    timecode(selected.outFrame) +
                    " · sin guardar"
                  : "Elige una respuesta para poder exportar."}
              </small>
            </>
          ) : (
            <p role="status">
              No hay una respuesta completa disponible en esta toma. Puedes
              descartar esta propuesta y revisar el original en Montaje.
            </p>
          )}
        </section>
      )}
      {reviewingSaved && (
        <small role="status">
          Vuelve a Propuesta para aprobar los cambios.
        </small>
      )}
      {drafting && (
        <small>
          Guarda o descarta el borrador antes de aceptar otra versión.
        </small>
      )}
      <div className="actions">
        {(!request || options.length > 0) && (
          <button
            className="primary"
            disabled={blocked || (!!request && !selected)}
            onClick={() => {
              document.dispatchEvent(new Event("heirloom:pause"));
              onAccept(selected);
            }}
          >
            {request ? "Proteger y exportar" : "Aceptar y exportar"}
          </button>
        )}
        <button disabled={busy} onClick={onDiscard}>
          Descartar
        </button>
      </div>
    </>
  );
}
