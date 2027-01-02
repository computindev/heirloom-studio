import { pausedSource } from "./mix";
import { archivalSilence } from "./archival-silence";
import { useMemo, useRef, useState } from "react";
import { ArrowRight, Headphones } from "lucide-react";
import { clean } from "./arrange";
import { CompareEdits, type InspectMoment } from "./compare";
import type { ReviewSide } from "./comparison";
import {
  reviewVersion,
  reviewPhotoReplacement,
  recordingDb,
  reviewRecordingLevels,
  finishChanges,
  reviewStops,
  selectionChange,
} from "./proposal-review";
import type { KeptMoment } from "./schemas/contracts";
import type { Project } from "./schemas/commands";
import { timecode } from "./trim";
import "./proposal-brief.css";

type Version = ReturnType<typeof reviewVersion>;
const decimal = new Intl.NumberFormat("es", { maximumFractionDigits: 1 });
const seconds = (frames: number) => decimal.format(frames / 30) + "\u00a0s";
const count = (n: number, one: string, many: string) =>
  n + " " + (n === 1 ? one : many);
const shots = (n: number) => count(n, "toma", "tomas");
const nameOf = (version: Version, id: string) =>
  version.clips.get(id)?.description || "Clip";

function VersionTable({
  archival,
  saved,
  proposal,
  revision,
}: {
  archival: boolean;
  saved: Version;
  proposal: Version;
  revision: number;
}) {
  const rows: [string, (v: Version) => string][] = [
    [
      "Duración",
      (v) =>
        v.frames % 1800 === 0 ? v.frames / 1800 + " min" : seconds(v.frames),
    ],
    ["Tomas", (v) => String(v.shots)],
    [
      "Imagen",
      (v) =>
        [
          count(v.photos, "foto", "fotos"),
          count(v.shots - v.photos, "vídeo", "vídeos"),
        ].join(" · "),
    ],
  ];
  if (archival) rows.push(["Sonido", () => "Silencio original"]);
  else
    rows.push(
      [
        "Sonido original",
        (v) => shots(v.audioShots) + " · " + seconds(v.audioFrames),
      ],
      [
        "Música en pausa",
        (v) =>
          count(v.pauses, "pausa", "pausas") + " · " + seconds(v.pausedFrames),
      ],
    );
  if (saved.overlays || proposal.overlays)
    rows.push(["Fotos sobre vídeo", (v) => String(v.overlays)]);
  return (
    <table className="versionTotals" aria-label="Comparación de versiones">
      <thead>
        <tr>
          <td />
          <th scope="col">
            Guardada <span>· v{revision}</span>
          </th>
          <th scope="col">Propuesta</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td>{value(saved)}</td>
            <td>{value(proposal)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ActDetails({
  archival,
  display,
  side,
  inspect,
}: {
  archival: boolean;
  display: Version;
  side: "saved" | "proposal";
  inspect: InspectMoment;
}) {
  const [open, setOpen] = useState(false);
  let index = 0;
  return (
    <details
      className="shotRegister"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>Detalle de las tomas por acto</summary>
      {open && (
        <>
          <p className="registerCaption">
            {side === "saved"
              ? "Detalle de la versión guardada"
              : "Detalle de la propuesta"}
          </p>
          <small>
            Fotogramas a 30 fps. La salida indica el primer fotograma excluido.
          </small>
          {display.acts.map((act, i) => {
            const first = index;
            index += act.length;
            return (
              <details key={side + i}>
                <summary>
                  Acto {i + 1} · {shots(act.length)}
                </summary>
                <ol start={first + 1}>
                  {act.map((cut, j) => {
                    const ordinal = first + j + 1;
                    const shot = display.timeline.shots[ordinal - 1];
                    return (
                      <li key={ordinal}>
                        <div>
                          <b>
                            {ordinal}. {nameOf(display, cut.clipId)}
                          </b>
                          <small>
                            Entrada {cut.inFrame} f · Salida {cut.outFrame} f ·{" "}
                            {seconds(shot.end - shot.start)}
                          </small>
                          <small>
                            {cut.closingSound
                              ? "Continúa la grabación"
                              : cut.keepOriginalAudio
                                ? "Audio original"
                                : "Sin audio original"}
                            {cut.keepOriginalAudio &&
                              cut.originalReduction &&
                              " −" + cut.originalReduction + " dB"}{" "}
                            ·{" "}
                            {archival || cut.muteMusic
                              ? "Sin música"
                              : pausedSource(cut)
                                ? "Música con pausa"
                                : "Con música"}
                            {shot.overlay &&
                              " · Foto superpuesta: " +
                                nameOf(display, cut.cutawayPhotoId!)}
                          </small>
                        </div>
                        <button
                          type="button"
                          aria-label={`Comparar toma ${ordinal} · ${timecode(shot.start)}`}
                          onClick={() => inspect(side, shot.start)}
                        >
                          {timecode(shot.start)}{" "}
                          <ArrowRight aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </details>
            );
          })}
        </>
      )}
    </details>
  );
}

function RequestedPhoto({
  p,
  saved,
  proposal,
}: {
  p: Project;
  saved: Version;
  proposal: Version;
}) {
  const at = p
    .edl!.acts.flat()
    .findIndex((cut) => cut.cutId === p.proposalReviewAnswerFor);
  const next = proposal.timeline.shots[at];
  const showing = !!next?.cut.cutawayPhotoId;
  const shot = showing ? next : saved.timeline.shots[at];
  const photo = p.catalog!.clips.findIndex(
    (c) => c.clipId === shot?.cut.cutawayPhotoId && c.photo,
  );
  if (photo < 0 || !shot?.overlay) return null;
  const source = p.catalog!.clips[photo];
  const title =
    (showing ? "Foto propuesta c" : "Foto que se retira c") + (photo + 1);
  return (
    <figure className="requestedPhoto">
      <img
        src={"/api/media/" + p.id + "/" + source.keyframeIds[1]}
        alt={title}
      />
      <figcaption>
        <strong>{title}</strong>
        <p>
          Toma {at + 1} ·{" "}
          {showing ? (
            <>
              La foto cubre {seconds(shot.overlay.end - shot.overlay.start)} de
              la grabación. Comprueba que la imagen y la voz cuentan la misma
              historia.
            </>
          ) : (
            "Volverás a ver el vídeo durante toda la toma."
          )}
        </p>
      </figcaption>
    </figure>
  );
}

export function ProposalBrief({
  p,
  onReview,
  proposedAnswer,
}: {
  p: Project;
  proposedAnswer?: KeptMoment;
  onReview: (side: ReviewSide) => void;
}) {
  const saved = useMemo(
    () => reviewVersion(clean(p.edl!), p.catalog!, p.finish, p.edl!.keptMoment),
    [p.edl, p.catalog, p.finish],
  );
  const finish =
    p.proposalSource === "history"
      ? p.proposalFinish
      : (p.proposalFinish ?? p.finish);
  const proposal = useMemo(
    () =>
      reviewVersion(
        clean(p.proposal!),
        p.catalog!,
        finish,
        proposedAnswer ?? p.edl!.keptMoment,
      ),
    [p.proposal, p.catalog, finish, p.edl, proposedAnswer],
  );
  const changes = finishChanges(saved, proposal);
  const { recordingLevelChanges: levels, separateRecordingLevels: separate } =
    useMemo(
      () => reviewRecordingLevels(saved.timeline, proposal.timeline),
      [saved, proposal],
    );
  const photo = useMemo(
    () =>
      reviewPhotoReplacement(
        saved.timeline,
        proposal.timeline,
        saved.clips.values(),
      ),
    [saved, proposal],
  );
  const stops = useMemo(
    () => reviewStops(saved, proposal, levels),
    [saved, proposal, levels],
  );
  const inspect = useRef<InspectMoment>(null);
  const [audition, setAudition] = useState<ReviewSide>("closed");
  const showSaved = audition !== "closed" && audition !== "proposal";
  const [choice, choose] = useState("");
  const stop = stops.find((s) => s.kind === choice) ?? stops[0];
  return (
    <>
      {p.proposalReviewAnswerFor ? (
        <RequestedPhoto p={p} saved={saved} proposal={proposal} />
      ) : (
        <p className="reviewLead">{selectionChange(saved, proposal)}</p>
      )}
      {photo && (
        <div className="replacementPhotos">
          {(
            [
              ["Guardada", photo.beforePhoto],
              ["Propuesta", photo.afterPhoto],
            ] as const
          ).map(([side, number]) => {
            const source = p.catalog!.clips[number - 1];
            return (
              <figure key={side}>
                <img
                  src={"/api/media/" + p.id + "/" + source.keyframeIds[0]}
                  alt={source.description ?? ""}
                />
                <figcaption>
                  {side} · Foto {number}
                </figcaption>
              </figure>
            );
          })}
        </div>
      )}
      <div className="reviewColumns">
        <div>
          <VersionTable
            archival={p.musicId === archivalSilence}
            saved={saved}
            proposal={proposal}
            revision={p.revision}
          />
          {proposal.sources === 1 && proposal.shots > 1 ? (
            <p className="reviewNote">
              {proposal.photos === 0
                ? "Las tomas proceden de una sola grabación."
                : "Las tomas proceden de un solo archivo."}
            </p>
          ) : (
            proposal.audioSources === 1 &&
            proposal.audioShots > 0 && (
              <p className="reviewNote">
                El sonido original de la propuesta procede de una sola
                grabación.
              </p>
            )
          )}
        </div>
        <div className="reviewGuide">
          {!!levels.length && (
            <div className="recordingLevels">
              <h4>Nivel del original por toma</h4>
              <p className="reviewNote">
                Cada botón indica el ajuste de esa toma. Escucharás la mezcla de
                cada versión.
              </p>
              {levels.map((level) => (
                <fieldset key={level.proposal.frame}>
                  <legend>
                    Toma {level.proposal.shot} ·{" "}
                    {nameOf(proposal, level.clipId)} ·{" "}
                    {timecode(level.proposal.frame)}
                  </legend>
                  <div className="actions">
                    {(["saved", "proposal"] as const).map((side) => {
                      const position = level[side];
                      return (
                        <button
                          type="button"
                          key={side}
                          onClick={() =>
                            inspect.current?.(side, position.frame, {
                              level,
                              play: true,
                            })
                          }
                        >
                          Escuchar {side === "saved" ? "guardada" : "propuesta"}
                          {side === "saved" &&
                            position.shot !== level.proposal.shot &&
                            ` · toma ${position.shot}`}
                          {" · "}
                          {recordingDb(position.reduction)}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              ))}
            </div>
          )}
          {!!separate.length && (
            <div className="recordingLevels">
              <h4>Niveles en fragmentos distintos</h4>
              <p className="reviewNote">
                Estos fragmentos no comparten un mismo instante de audio. Abre
                cada uno por separado.
              </p>
              {separate.map(({ side, frame, shot, clipId, reduction }) => (
                <fieldset key={side + frame}>
                  <legend>
                    {side === "saved" ? "Guardada" : "Propuesta"} · Toma {shot}{" "}
                    · {nameOf(side === "saved" ? saved : proposal, clipId)} ·{" "}
                    {timecode(frame)}
                  </legend>
                  <button
                    type="button"
                    onClick={() => inspect.current?.(side, frame)}
                  >
                    Ver fragmento · {recordingDb(reduction)}
                  </button>
                </fieldset>
              ))}
            </div>
          )}
          {!!changes.length && (
            <div>
              <h4>Acabado que cambia</h4>
              <dl>
                {changes.map((c) => (
                  <div key={c.label}>
                    <dt>{c.label}</dt>
                    <dd>
                      <span>{c.saved}</span> <span aria-label="pasa a">→</span>{" "}
                      <b>{c.proposal}</b>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
          {stop && (
            <div>
              <label>
                Momento para comparar
                <select
                  value={stop.kind}
                  onChange={(e) => choose(e.currentTarget.value)}
                >
                  {stops.map((s) => (
                    <option key={s.kind} value={s.kind}>
                      {s.label} ·{" "}
                      {s.side === "saved" ? "guardada" : "propuesta"}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="reviewJump"
                onClick={() =>
                  inspect.current?.(
                    stop.side,
                    stop.frame,
                    stop.level ? { level: stop.level } : undefined,
                  )
                }
              >
                <Headphones aria-hidden="true" /> Ir al momento{" "}
                <span>{timecode(stop.frame)}</span>
              </button>
            </div>
          )}
        </div>
      </div>
      <CompareEdits
        p={p}
        acts={proposal.acts}
        proposedAnswer={proposedAnswer}
        finish={finish}
        onReview={(side) => {
          setAudition(side);
          onReview(side);
        }}
        inspectRef={inspect}
      />
      <ActDetails
        archival={p.musicId === archivalSilence}
        display={showSaved ? saved : proposal}
        side={showSaved ? "saved" : "proposal"}
        inspect={(side, frame) => inspect.current?.(side, frame)}
      />
    </>
  );
}
