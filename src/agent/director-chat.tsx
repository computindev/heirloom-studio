import { chatAnswerCut } from "../proposal-answer";
import { canCompareWind } from "../wind";
import { archivalSilence } from "../archival-silence";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowUp,
  Check,
  CircleStop,
  Clapperboard,
  MessageCircle,
  Undo2,
  X,
} from "lucide-react";
import {
  RecordingSuggestion,
  type ListeningSuggestion,
} from "../recording-suggestion";
import type { ReviewSide } from "../comparison";
import { CompareEdits } from "../compare";
import { albumPhotos, canIllustrate } from "../cutaway";
import { draftPhotoChoices } from "../draft-photo";
import { clean } from "../arrange";
import { closingPhotos, photoRuns } from "../music-bridge";
import { answerAudioCuts, firstReturnShot, pausedSource } from "../mix";
import { review } from "../cutting";
import type { Project } from "../schemas/commands";
import { configured } from "../schemas/google";
import { chatTurn, chatSettings } from "../server/functions/assistant";
import { DirectorTarget, useDirectorTools } from "./target";
import { placeHistoryLanguage, placeHistoryReply } from "./place-history";
import "./director-chat.css";
import { agentModels, type Candidate, type Provider, type Turn } from "./types";

import {
  isEdit,
  remember,
  messageContext,
  undoLastEdit,
  type Entry,
} from "./history";
type ChatProps = {
  p: Project;
  busy: boolean;
  drafting: boolean;
  hasGemini: boolean;
  listening?: ListeningSuggestion;
  serverError: string;
  stage: (draft: Candidate, reviewAnswerFor?: string) => Promise<boolean>;
};
const providerName = { local: "Local", gemini: "Gemini", openai: "OpenAI" };
const remoteData =
  "mi petición y hasta tres mensajes anteriores a este proveedor, la toma elegida, duración y mezcla de las tomas de referencia";
export function DirectorChat({
  p,
  busy,
  drafting,
  hasGemini,
  listening,
  serverError,
  stage,
}: ChatProps) {
  useDirectorTools();
  const albumDescription = useId();
  const modal = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const active = useRef<AbortController | null>(null);
  const [open, show] = useState(false);
  const focusReview = useRef(false);
  useEffect(() => {
    // Closing the native dialog and refreshing the project are separate commits.
    if (!open && focusReview.current && p.proposalId) {
      focusReview.current = false;
      document.getElementById("pendingProposal")?.focus();
    }
  }, [open, p.proposalId]);
  const [selectedProvider, choose] = useState<Provider>("local");
  const localOnly = p.familyLocal || p.localOnly;
  const provider = localOnly ? "local" : selectedProvider;
  const [remote, authorize] = useState(false);
  const [useAnalysisKey, reuse] = useState(false);
  const [session, switchSession] = useState(0);
  const [shot, focus] = useState(1);
  const [request, selectShot] = useState(0);
  const [comparison, reviewSide] = useState<ReviewSide>("closed");
  const viewingSaved = comparison !== "closed" && comparison !== "proposal";
  const unrelated = comparison === "different" || comparison === "missing";
  const [message, write] = useState("");
  const [log, setLog] = useState<Entry[]>([]);
  const [feedback, inform] = useState("");
  const [waiting, waitFor] = useState("");
  const [staging, setStaging] = useState(false);
  const keys = useQuery({
    queryKey: ["agentKeys"],
    queryFn: () => chatSettings(),
    enabled: open && provider !== "local",
    retry: false,
  });
  const ask = useMutation({
    mutationFn: ({ data, signal }: { data: Turn; signal: AbortSignal }) =>
      chatTurn({ data, signal }),
    retry: false,
    networkMode: "always",
    gcTime: 0,
  });
  const edit = JSON.stringify([p.id, p.revision, p.run.id, p.edl!.catalogHash]);
  const outdated = log.some((entry) => entry.base !== edit);
  const candidateIndex = log.findLastIndex(isEdit);
  const candidate = outdated ? undefined : log[candidateIndex]?.candidate;
  const mix = candidate?.finish ?? p.finish;
  const cuts = (candidate?.acts ?? p.edl!.acts).flat();
  const recordings = answerAudioCuts(cuts, p.edl!.keptMoment);
  const selected = Math.min(shot, cuts.length);
  const clip = p.catalog!.clips.find(
    (c) => c.clipId === cuts[selected - 1].clipId,
  );
  const photos = albumPhotos(p.catalog!);
  const target = cuts[selected - 1];
  const stillChoices = useMemo(() => {
    if (!open || provider !== "local" || unrelated || outdated || !clip?.photo)
      return [];
    const edit = {
      acts: candidate?.acts ?? clean(p.edl!),
      keptMoment: p.edl!.keptMoment,
    };
    const numbers = new Map(p.catalog!.clips.map((c, i) => [c.clipId, i + 1]));
    return draftPhotoChoices(p, edit, selected - 1).map((c) => ({
      c,
      index: numbers.get(c.clipId)!,
    }));
  }, [p, selected, candidate, clip, open, provider, unrelated, outdated]);
  const showOverlay =
    !unrelated &&
    provider === "local" &&
    !outdated &&
    photos.length > 0 &&
    !!clip &&
    canIllustrate(target, clip);
  const tip = useMemo(
    () => (open && !log.length ? review(p, clean(p.edl!))[0] : undefined),
    [open, log.length, p],
  );
  const outside = provider !== "local";
  const hasKey =
    !outside ||
    (useAnalysisKey && provider === "gemini"
      ? hasGemini
      : configured(keys.data?.[provider] ?? "missing"));
  const inProgress = ["queued", "running"].includes(p.run.status);
  const problem = outdated
    ? "Cambió la versión del proyecto. Empieza otra conversación para trabajar con los cambios."
    : p.proposal
      ? "Acepta o descarta la propuesta pendiente antes de pedir otro cambio."
      : drafting
        ? "Guarda o descarta tu borrador en Montaje antes de pedir otros cambios de edición."
        : inProgress
          ? "Espera a que termine el trabajo."
          : "";
  const blocked = !!problem || busy || staging || !!waiting;
  const canSend = !blocked && !unrelated && hasKey && (!outside || remote);
  const currentListen =
    !outside && !blocked && !candidate && !viewingSaved ? listening : undefined;
  const canAskAboutPlace =
    !waiting && !staging && !!placeHistoryLanguage(message);

  useEffect(
    () => () => {
      active.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (!open) return;
    modal.current?.showModal();
    input.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (open) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [open, log, waiting]);

  function enter() {
    if (open) return;
    document.dispatchEvent(new Event("heirloom:pause"));
    for (const v of document.querySelectorAll("video, audio"))
      (v as HTMLMediaElement).pause();
    show(true);
  }
  function cancel() {
    active.current?.abort();
    active.current = null;
    waitFor("");
    ask.reset();
    inform(
      outside
        ? "Consulta cancelada. El proveedor podría cobrar la parte ya procesada."
        : "Petición cancelada.",
    );
  }
  function disconnect() {
    switchSession((s) => s + 1);
    authorize(false);
    reuse(false);
  }
  function close() {
    if (staging) return;
    if (active.current) cancel();
    modal.current?.close();
    show(false);
    authorize(false);
  }
  function startOver() {
    disconnect();
    setLog([]);
    write("");
    focus(1);
    inform("");
    input.current?.focus();
  }
  function pick(n: number) {
    if (
      !Number.isInteger(n) ||
      n < 1 ||
      n > cuts.length ||
      blocked ||
      active.current
    )
      throw Error("Toma no disponible.");
    enter();
    focus(n);
    selectShot((k) => k + 1);
  }
  async function sendMessage(raw: string, fromAgent = false) {
    const text = raw.trim();
    const placeLanguage = placeHistoryLanguage(text);
    if (placeLanguage && !fromAgent && !active.current && !staging) {
      inform("");
      setLog((old) =>
        remember(old, {
          ...placeHistoryReply(p.id, placeLanguage),
          message: text,
          provider: "local",
          session,
          base: edit,
        }),
      );
      write("");
      return;
    }
    if (
      !canSend ||
      active.current ||
      !text ||
      text.length > 600 ||
      (fromAgent && (provider !== "local" || !!message))
    ) {
      if (fromAgent)
        throw Error(
          "La edición local no está disponible. Revisa el estado del director.",
        );
      return;
    }
    if (/(?:sk-[\w.-]{16,}|AIza[\w-]{16,}|GOCSPX-[\w-]{16,})/.test(text)) {
      if (fromAgent) throw Error("Usa Conexiones para las credenciales.");
      inform("Las claves se guardan en Conexiones. Retírala del mensaje.");
      return;
    }
    enter();
    const controller = new AbortController();
    active.current = controller;
    inform("");
    waitFor(text);
    const data: Turn = {
      projectId: p.id,
      expectedRevision: p.revision,
      expectedCatalogHash: p.edl!.catalogHash,
      shot: selected,
      provider,
      message: text,
      ...(candidate ? { previous: candidate } : {}),
      context: outside ? messageContext(log, provider, session) : [],
      remote: outside && remote,
      useAnalysisKey: provider === "gemini" && useAnalysisKey,
    };
    try {
      const reply = await ask.mutateAsync({ data, signal: controller.signal });
      if (controller.signal.aborted) return;
      setLog((old) =>
        remember(old, {
          ...reply,
          message: text,
          provider,
          session,
          base: edit,
        }),
      );
      if (reply.candidate)
        focus(Math.min(selected, reply.candidate.acts.flat().length));
      if (!fromAgent) write("");
    } catch {
      if (controller.signal.aborted) return;
      inform("No se pudo consultar al director. Tu versión sigue guardada.");
      if (fromAgent) throw Error("No se pudo consultar al director local.");
    } finally {
      if (active.current === controller) {
        active.current = null;
        waitFor("");
        ask.reset();
        if (!fromAgent)
          requestAnimationFrame(() =>
            input.current?.focus({ preventScroll: true }),
          );
      }
    }
  }
  const answerFor = useMemo(
    () => candidate && chatAnswerCut(p, candidate),
    [p, candidate],
  );
  async function present(reviewAnswerFor?: string) {
    if (!candidate || blocked || viewingSaved || active.current) return;
    setStaging(true);
    inform("");
    try {
      if (await stage(candidate, reviewAnswerFor)) {
        startOver();
        modal.current?.close();
        focusReview.current = true;
        show(false);
      } else inform("No se pudo guardar la propuesta.");
    } finally {
      setStaging(false);
    }
  }
  const status = JSON.stringify({
    revision: p.revision,
    shots: cuts.length,
    selected,
    directorOpen: open,
    draft: drafting,
    proposal: !!p.proposal,
    candidate: !!candidate,
    changes: log[candidateIndex]?.changes.length ?? 0,
    running: inProgress || !!waiting || busy || staging,
    localReady: canSend && !outside && !message,
    comparison,
    recordingCheck: currentListen?.cue,
  });
  const example = (text: string) => {
    write(text);
    input.current?.focus();
  };
  return (
    <>
      <DirectorTarget
        value={status}
        aria-label="Director de montaje local"
        onOpenStudio={enter}
        onChooseShot={pick}
        onPrepareLocal={(text) => sendMessage(text, true)}
      >
        <button
          type="button"
          className="openDirector"
          onClick={enter}
          aria-haspopup="dialog"
        >
          <MessageCircle aria-hidden /> Hablar con el director
        </button>
      </DirectorTarget>
      {open && (
        <dialog
          ref={modal}
          className="directorChat"
          aria-labelledby="directorHeading"
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
        >
          <div className="chatHeader">
            <div>
              <span className="chatName">
                <Clapperboard size={16} aria-hidden /> Director de montaje
              </span>
              <h2 id="directorHeading">{p.name}</h2>
            </div>
            <button
              type="button"
              className="icon"
              aria-label="Cerrar director"
              disabled={staging}
              onClick={close}
            >
              <X />
            </button>
          </div>
          <div className="chatBody">
            {!log.length && !waiting && !problem && (
              <div className="chatIntro">
                <h3>¿Qué te gustaría cambiar?</h3>
                <p>
                  Prueba una idea y compárala con la versión {p.revision}. Tú
                  decides qué conservar.
                </p>
                {currentListen && (
                  <RecordingSuggestion
                    key={[p.id, p.output?.id, currentListen.cue.shot].join("/")}
                    p={p}
                    suggestion={currentListen}
                    action={"Seleccionar toma " + currentListen.cue.shot}
                    choose={() => {
                      pick(currentListen.cue.shot);
                      input.current?.focus();
                    }}
                    onDismiss={() => input.current?.focus()}
                  />
                )}
                {tip && !outside && (
                  <div className="directorTip">
                    <strong>
                      Toma {tip.at + 1} · {tip.title}
                    </strong>
                    <p>{tip.detail}</p>
                    <button
                      type="button"
                      disabled={blocked}
                      onClick={() => void sendMessage("Aplica la sugerencia 1")}
                    >
                      Probar esta idea
                    </button>
                  </div>
                )}
                <div className="actions">
                  {[
                    "Revisa el montaje",
                    ...(canCompareWind(p, p.edl!.acts, mix, !!p.edl!.keptMoment)
                      ? [
                          mix?.reduceWind
                            ? "Deja el sonido original sin filtro"
                            : "Reduce el viento",
                        ]
                      : []),
                    ...(p.musicId === archivalSilence
                      ? []
                      : [
                          "Quita la música",
                          ...(mix?.quietEnding
                            ? [
                                ...(!mix.photoEnding &&
                                closingPhotos(
                                  recordings,
                                  p.catalog!.clips,
                                  mix.duckDb,
                                )
                                  ? [
                                      "Mantener la música baja al pasar a las fotos",
                                    ]
                                  : []),
                                "Recupera la música del final",
                              ]
                            : ["Un final más tranquilo"]),
                          ...(mix?.quietReturn
                            ? ["Recupera la entrada habitual de la música"]
                            : firstReturnShot(cuts) >= 0
                              ? ["Suaviza la vuelta de la música"]
                              : []),
                          ...(mix?.musicBridge
                            ? ["Recupera la música habitual entre las tomas"]
                            : mix?.duckDb !== 0 &&
                                photoRuns(recordings, p.catalog!.clips).length
                              ? ["Suaviza la música entre las tomas"]
                              : []),
                        ]),
                    ...(photos.some(
                      ({ c }) =>
                        !cuts.some(
                          (x) =>
                            x.clipId === c.clipId ||
                            x.cutawayPhotoId === c.clipId,
                        ),
                    )
                      ? ["Incluye más fotos"]
                      : []),
                    "Haz una versión para los abuelos",
                    "Título: Una tarde juntos",
                    "Color cálido; encadenado suave",
                  ].map((text) => (
                    <button
                      type="button"
                      disabled={blocked}
                      key={text}
                      onClick={() => example(text)}
                    >
                      {text}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div
              role="log"
              aria-label="Conversación con el director"
              className="chatLog"
              aria-relevant="additions"
            >
              {log.map((entry) => (
                <div className="chatTurn" key={entry.number}>
                  <p className="chatUser">{entry.message}</p>
                  <small>
                    {providerName[entry.provider]}
                    {entry.tokens != null
                      ? " · " + entry.tokens + " tokens"
                      : entry.provider === "local"
                        ? " · Sin coste de API"
                        : " · Uso sin confirmar"}
                  </small>
                  <p role={entry.error ? "alert" : undefined}>{entry.answer}</p>
                  {entry.nextStep?.kind === "open_place_history" && (
                    <Link
                      to="/projects/$projectId/catalog"
                      params={{ projectId: p.id }}
                      search={{ escuchar: undefined }}
                      hash="lugares"
                      preload={false}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {placeHistoryLanguage(entry.message) === "en"
                        ? "Compare places across years (opens in a new tab)"
                        : "Comparar lugares entre años (abre en otra pestaña)"}
                    </Link>
                  )}
                  {!!entry.changes.length && (
                    <ul>
                      {entry.changes.map((change, j) => (
                        <li key={j}>{change}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
              {!!waiting && (
                <div className="chatTurn">
                  <p className="chatUser">{waiting}</p>
                  <small role="status">Revisando el montaje…</small>
                </div>
              )}
            </div>
            {!outdated && candidateIndex >= 0 && !inProgress && (
              <div className="chatCandidate">
                {candidate && (
                  <CompareEdits
                    key={log[candidateIndex].number}
                    p={p}
                    acts={candidate.acts}
                    finish={candidate.finish}
                    cursor={{ shot: selected, request, focus }}
                    onReview={reviewSide}
                  />
                )}
                <div className="actions">
                  <button
                    type="button"
                    disabled={blocked || log[candidateIndex].boundary}
                    onClick={() => {
                      setLog(undoLastEdit);
                      inform("");
                    }}
                  >
                    <Undo2 /> Deshacer cambio
                  </button>
                  {candidate && (
                    <button
                      type="button"
                      disabled={blocked || viewingSaved}
                      className="primary"
                      onClick={() => void present()}
                    >
                      <Check />
                      {staging ? "Preparando…" : "Pasar a revisión"}
                    </button>
                  )}
                </div>
                {answerFor && (
                  <button
                    className="chooseAnswer"
                    type="button"
                    disabled={blocked || viewingSaved}
                    onClick={() => void present(answerFor)}
                  >
                    Elegir la respuesta al revisar
                  </button>
                )}
                {log[candidateIndex].boundary && (
                  <small>
                    Has llegado al inicio del historial disponible. Empezar de
                    nuevo descarta toda la prueba y conserva la versión
                    guardada.
                  </small>
                )}
                {candidate && (
                  <small>
                    {viewingSaved
                      ? "Vuelve a Propuesta para pasarla a revisión."
                      : answerFor
                        ? "Puedes revisar solo el cambio de foto o elegir también qué parte de la conversación quieres proteger."
                        : "Podrás aceptar o descartar la propuesta antes de exportar."}
                  </small>
                )}
              </div>
            )}
            <div ref={bottom} />
          </div>
          <form
            className="chatComposer"
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(message);
            }}
          >
            {!!problem && <p role="status">{problem}</p>}
            {unrelated && (
              <p role="status">
                Este momento cambió. Vuelve a Propuesta o elige una toma para
                editar.
              </p>
            )}
            {!!feedback && (
              <p role="alert">
                {feedback} {serverError}
              </p>
            )}
            <div className="chatChoices">
              <label>
                Director
                <select
                  value={provider}
                  disabled={blocked}
                  onChange={(e) => {
                    disconnect();
                    choose(e.target.value as Provider);
                    inform("");
                  }}
                >
                  <option value="local">
                    {p.localOnly ? "Local" : "Local · sin clave"}
                  </option>
                  <option value="gemini" disabled={localOnly}>
                    Gemini
                  </option>
                  <option value="openai" disabled={localOnly}>
                    OpenAI
                  </option>
                </select>
              </label>
              {clip?.keyframeIds[1] && !outdated && (
                <img
                  className="shotStill"
                  alt=""
                  src={"/api/media/" + p.id + "/" + clip.keyframeIds[1]}
                />
              )}
              <label>
                Toma seleccionada
                <select
                  value={selected}
                  disabled={blocked}
                  onChange={(e) => pick(Number(e.target.value))}
                >
                  {cuts.map((cut, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1} · {((cut.outFrame - cut.inFrame) / 30).toFixed(1)}{" "}
                      s
                      {cut.originalReduction &&
                        ` · Original −${cut.originalReduction} dB`}
                      {cut.muteMusic
                        ? " · Sin música"
                        : pausedSource(cut)
                          ? " · Música con pausa"
                          : ""}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {(showOverlay || stillChoices.length > 0) && (
              <details className="chatAlbum">
                <summary>
                  {showOverlay
                    ? (target.cutawayPhotoId
                        ? "Cambiar la foto"
                        : "Elegir una foto") +
                      " sobre la toma " +
                      selected
                    : "Cambiar la foto de la toma " + selected}
                </summary>
                <small>
                  {showOverlay
                    ? "La grabación seguirá sonando. Revisa la foto antes de aplicar el cambio."
                    : "Elige otra foto del álbum para el mismo intervalo."}
                </small>
                <div
                  className="chatAlbumStrip"
                  aria-label="Fotos del álbum"
                  role="group"
                >
                  {(showOverlay ? photos : stillChoices).map(({ c, index }) => (
                    <button
                      key={c.clipId}
                      type="button"
                      disabled={blocked || !!message.trim()}
                      aria-describedby={
                        c.description ? albumDescription + index : undefined
                      }
                      aria-pressed={target.cutawayPhotoId === c.clipId}
                      onClick={(e) => {
                        const section = e.currentTarget.closest("details");
                        if (section) section.open = false;
                        example(
                          showOverlay
                            ? "Pon la foto " + index + " en la toma " + selected
                            : `Cambia la foto de la toma ${selected} por la foto ${index}`,
                        );
                      }}
                    >
                      <img
                        loading="lazy"
                        src={
                          "/api/media/" +
                          p.id +
                          "/" +
                          c.keyframeIds[showOverlay ? 1 : 0]
                        }
                        alt=""
                      />
                      Foto {index}
                      {c.description && (
                        <span id={albumDescription + index} hidden>
                          {c.description}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                {message.trim() && (
                  <small>Envía o borra tu mensaje para elegir una foto.</small>
                )}
              </details>
            )}
            {outside && (
              <div className="providerNotice">
                <small>
                  {agentModels[provider]} · No se adjuntan fotos, vídeos,
                  nombres de archivo ni transcripciones.
                </small>
                {provider === "gemini" && hasGemini && (
                  <label>
                    <input
                      type="checkbox"
                      checked={useAnalysisKey}
                      disabled={blocked}
                      onChange={(e) => {
                        disconnect();
                        reuse(e.target.checked);
                      }}
                    />
                    Usar la clave de análisis de Gemini para este chat
                  </label>
                )}
                {!hasKey ? (
                  <small>
                    {keys.isPending
                      ? "Comprobando la clave…"
                      : "Configura la clave en Mis proyectos → Conexiones → Director por chat."}
                  </small>
                ) : (
                  <label>
                    <input
                      type="checkbox"
                      checked={remote}
                      disabled={blocked}
                      onChange={(e) => authorize(e.target.checked)}
                    />
                    Autorizo el envío a {providerName[provider]} de {remoteData}
                    . Puede tener coste.
                  </label>
                )}
              </div>
            )}
            <div className="chatInput">
              <textarea
                aria-label="Mensaje para el director"
                placeholder={
                  problem
                    ? "P. ej. Muéstrame cómo ha cambiado este lugar con los años."
                    : p.musicId === archivalSilence
                      ? "P. ej. Deja más tiempo para la última foto."
                      : "P. ej. Conserva su voz y quita la música"
                }
                ref={input}
                value={waiting ? "" : message}
                maxLength={600}
                rows={2}
                disabled={!!waiting || staging}
                onChange={(e) => write(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    void sendMessage(message);
                  }
                }}
              />
              {waiting ? (
                <button
                  type="button"
                  aria-label="Cancelar consulta"
                  onClick={cancel}
                >
                  <CircleStop />
                </button>
              ) : (
                <button
                  type="submit"
                  className="primary"
                  aria-label="Enviar al director"
                  disabled={(!canSend && !canAskAboutPlace) || !message.trim()}
                >
                  <ArrowUp />
                </button>
              )}
            </div>
            <div className="row chatHint">
              <small>
                {outside
                  ? "Evita incluir datos privados en el mensaje."
                  : "Solo en este equipo. Separa los cambios con punto y coma."}
              </small>
              {!!log.length && (
                <button
                  type="button"
                  className="remove"
                  disabled={!!waiting || staging}
                  onClick={startOver}
                >
                  Empezar de nuevo
                </button>
              )}
            </div>
          </form>
        </dialog>
      )}
    </>
  );
}
