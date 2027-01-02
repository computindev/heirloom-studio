import { mixBytes } from "./workspace-space";
import { archivalSilence } from "./archival-silence";
import { voiceSilence } from "./voice-note";
import { VoiceNoteForm } from "./voice-note-form";
import { GoogleConnections } from "./google-connections";
import { DirectorChat } from "./agent/director-chat";
import { currentReview, type OwnerReview } from "./agent/owner-review";
import { useProjectUpdates } from "./use-project-updates";
import { frameClock as time, exportStatus } from "./export-state";
import {
  canFinishHere,
  canReopenStories,
  localOtherCut,
  otherCutNotices,
  readyForAssembly,
  shorterTarget,
} from "./assembly";
import { recoveryKey } from "./draft";
import { momentAt, sameMoment } from "./kept-moment";
import { configured, type GoogleAction } from "./schemas/google";
import { FolderPreview } from "./family-import";
import { familyFolderChoices } from "./server/functions/years";
import {
  moods,
  albumLength,
  projectAlbum,
  importedAlbumVersion,
  type measureAlbum,
} from "./album";
import { scoreFor } from "./scores";
import { OneDayReview } from "./one-day-review";
import { FollowupCard, FollowupBookmark } from "./notebook-followup";
import { FamilyCredits, ProjectYears, ReturnIdea } from "./years";
import {
  earlierVoice,
  firstVoiceCue,
  FirstVoiceNotice,
  voiceEvidence,
  voiceScope,
} from "./first-voice";
import { previewClock } from "./clip-search";
import { StoryPicker } from "./story-picker";
import { StoryChapters } from "./story-chapters";
import { Portable, RecoverCopy } from "./portable";
import { ExportComparison } from "./export-comparison";
import { recordingCheck } from "./recording-check";
import type { ListeningSuggestion } from "./recording-suggestion";
import { firstRecording } from "./first-recording";
import { Workbench } from "./workbench";
import { VersionHistory } from "./version-history";
import { ProposalDecision } from "./proposal-decision";
import { acceptProposalAnswer } from "./proposal-answer";
import { clean } from "./arrange";
import { laughterEvents } from "./dialogue";
import { ImportPanel } from "./import-panel";
import { clipForCue } from "./library-finder-contract";
import { PrivatePairs } from "./private-pairs";
import { LibraryFinder } from "./library-finder";
import { takeMemoryCue } from "./library-finder-handoff";
import { formats, type Format } from "./schemas/formats";
import {
  useState,
  useId,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useCallback,
  type ReactNode,
} from "react";
import { ListeningNotice, useClipExplorer, ClipPreview } from "./clip-explorer";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, useStore } from "@tanstack/react-form";
import {
  getCoreRowModel,
  useReactTable,
  flexRender,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  Cable,
  ArrowLeft,
  Plus,
  LayoutGrid,
  List,
  Play,
  Clock3,
  Film,
  ArrowUpRight,
  Folder,
  Clapperboard,
  ChevronRight,
  X,
  Volume2,
  VolumeX,
  Scissors,
  RefreshCw,
  ArrowUp,
  ArrowDown,
  Search,
} from "lucide-react";
import {
  folderAlbum,
  library,
  send,
  trackDuration,
  type StudioOrder,
} from "./server/functions/api";
import type { Command, Library, Project } from "./schemas/commands";
import type { Catalog, Edl } from "./schemas/contracts";
const media = (p: Project, id: string) => "/api/media/" + p.id + "/" + id;
const url = (p: Project, path = "") =>
  "/projects/" + p.id + (path ? "/" + path : "");
const pending = (p: Project) => ["queued", "running"].includes(p.run.status);
const poster = (p: Project) =>
  p.catalog && media(p, p.catalog.clips[0].keyframeIds[1]);
const status = (p: Project) =>
  ({
    queued: "En cola",
    running: p.run.stage,
    failed: "Error",
    cancelled: "Cancelado",
    succeeded: p.stories?.length ? "Elige una historia" : "Listo",
  })[p.run.status];
function useLibrary() {
  return useQuery({
    queryKey: ["library"],
    queryFn: () => library(),
    refetchInterval: (q) =>
      q.state.data?.projects.some(pending) ? 2000 : false,
  });
}

function ImportNotice({
  disabled,
  check,
}: {
  disabled: boolean;
  check: () => void;
}) {
  return (
    <div className="notice row importsOffline">
      <span role="status">
        No se puede leer la carpeta de originales. Tus proyectos guardados
        siguen disponibles.
      </span>
      <button disabled={disabled} onClick={check}>
        Comprobar carpeta
      </button>
    </div>
  );
}

function useCommand() {
  const q = useQueryClient();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const submit = useCallback(
    async (data: StudioOrder, onAccepted?: () => void) => {
      setBusy(true);
      setError("");
      try {
        const r = await send({ data });
        if (!r.ok) {
          setError(r.error);
          await q.invalidateQueries({ queryKey: ["library"] });
          return;
        }
        onAccepted?.();
        await q.invalidateQueries({ queryKey: ["library"] });
        return r;
      } catch {
        setError("No se pudo conectar al estudio.");
      } finally {
        setBusy(false);
      }
    },
    [q],
  );
  return { submit, error, busy };
}
function Modal({
  returnTo,
  label,
  stickyTitle,
  children,
  close,
  blocked,
}: {
  returnTo?: React.RefObject<HTMLInputElement | null>;
  label: string;
  stickyTitle?: boolean;
  blocked?: boolean;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const opener = returnTo?.current ?? document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (
        opener instanceof HTMLElement &&
        opener.isConnected &&
        !dialog.contains(opener)
      )
        opener.focus({ preventScroll: !returnTo });
    };
  }, []);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.scrollTop = 0;
    dialog
      .querySelector<HTMLElement>("[data-first-focus],video[controls]")
      ?.focus({ preventScroll: true });
  }, [label]);
  const dismiss = (
    <button
      type="button"
      className="icon close"
      aria-label="Cerrar"
      disabled={blocked}
      onClick={close}
    >
      <X />
    </button>
  );
  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        if (!blocked) close();
      }}
      onClick={(e) => {
        if (!blocked && e.target === ref.current) close();
      }}
    >
      <div className="modal stack">
        {stickyTitle ? (
          <div className="projectHeading">
            <h2>{label}</h2>
            {dismiss}
          </div>
        ) : (
          dismiss
        )}
        {children}
      </div>
    </dialog>
  );
}
function mediaCount(photos: number, videos: number) {
  return `${photos} ${photos === 1 ? "foto" : "fotos"} · ${videos} ${videos === 1 ? "vídeo" : "vídeos"}`;
}
function Create({
  data,
  close,
  settings,
}: {
  data: Library;
  close: () => void;
  settings: () => void;
}) {
  const [voiceNote, selectVoiceNote] = useState(false);
  const gemini = configured(data.google.gemini);
  const { submit, busy, error } = useCommand();
  const [mode, setMode] = useState<NonNullable<Project["mode"]>>("manual");
  const [style, setStyle] = useState<NonNullable<Project["style"]>>("classic");
  const [protectVoices, care] = useState(true);
  const [explore, setExplore] = useState(false);
  const discover = mode === "manual" && explore;
  const [language, selectLanguage] = useState<"es" | "en">("es");
  const [interpret, listen] = useState(false);
  const [adapt, autoScore] = useState(true);
  const available =
    mode === "automatic" ? gemini : mode === "manual" && data.whisper;
  const interpretDialogue = !!(available && protectVoices && interpret);
  const [transition, setTransition] = useState("cut");
  const [measurement, setAlbum] = useState<
    Awaited<ReturnType<typeof measureAlbum>> & { version?: string }
  >();
  const photoDecision = useRef<HTMLInputElement>(null);
  const photoReminder = useId();
  const durationEdited = useRef(false);
  const durationFocused = useRef(false);
  const [showTitle, toggleTitle] = useState(false);
  const [importing, setImporting] = useState(false);
  const [format, setFormat] = useState<Format>("wide");
  const [photoChoice, setPhotoChoice] = useState<{
    version: string;
    include: boolean;
  }>();
  const [consentVersion, allow] = useState<string>();
  const [limitedVersion, confirmLimits] = useState<string>();
  function resetConsent() {
    allow(undefined);
    confirmLimits(undefined);
  }
  const [bpm, setBpm] = useState(""),
    [first, setFirst] = useState("0");
  // A background Query refresh can insert a new first folder before the
  // person starts typing. The form and consent belong to this selection.
  const [defaults] = useState(() => ({
    name: "",
    // An accepted family return can sort before a person's usual albums.
    // Do not silently change the initial project to a restricted selection.
    folderId:
      data.folders.find((folder) => !folder.familyLocal)?.id ??
      data.folders[0]?.id ??
      "",
    musicId: data.music[0]?.id || "",
    seconds: data.music[0]?.label === "Prueba · Ambiente.wav" ? 6 : 30,
  }));
  const form = useForm({
    defaultValues: defaults,
    onSubmit: async ({ value: v }) => {
      if (unavailable || reviewing || importing || busy || tooLong || measuring)
        return;
      const order = {
        action: "create",
        commandId: crypto.randomUUID(),
        mode,
        style,
        format,
        photos: familyLocal ? familyPhotos > 0 : photos,
        ...(familyLocal
          ? {
              familySelection: familyItems.map((item) => item.sourceHash),
              familyCreditReview: familyItems.map((item) => item.creditReview),
            }
          : {}),
        finish:
          showTitle || transition !== "cut"
            ? {
                color: "natural",
                title: showTitle ? v.name.trim().slice(0, 44) : "",
                ...(showTitle ? { lowerTitle: true } : {}),
                credit: "",
                dissolve: transition === "dip",
                crossfade: transition === "cross",
              }
            : undefined,
        protectVoices: !archival && protectVoices && mode !== "fixture",
        discover,
        speechLanguage:
          !archival && interpretDialogue && mode === "manual"
            ? language
            : undefined,
        interpretDialogue: !archival && interpretDialogue,
        adaptScore:
          !discover &&
          (mode === "automatic" || language === "es") &&
          interpretDialogue &&
          adapt &&
          !!scoreFor(v.musicId),
        consent: mode === "automatic" && consent,
        limitedUse: mode === "automatic" && limitedUse,
        tempo:
          !archival && !scoreFor(v.musicId) && bpm
            ? { bpm: Number(bpm), first: Number(first) }
            : undefined,
        name: v.name,
        folderId: v.folderId,
        musicId: v.musicId,
        targetFrames: Math.round(v.seconds * 30),
      } satisfies Command;
      const r = await submit(
        inventory ? { command: order, albumVersion: inventory.version } : order,
      );
      if (r) location.assign("/projects/" + r.projectId);
      else if (familyLocal) await familyQuery.refetch();
      else await albumQuery.refetch();
    },
  });
  const { folderId, musicId, seconds } = useStore(form.store, (s) => s.values);
  const archival = musicId === archivalSilence;
  const selectedFolder = data.folders.find((f) => f.id === folderId);
  const familyLocal = !!selectedFolder?.familyLocal;
  const albumQuery = useQuery({
    queryKey: ["folderAlbum", folderId, selectedFolder?.fromGoogle],
    queryFn: () => folderAlbum({ data: folderId }),
    enabled: !!selectedFolder && !familyLocal && !voiceNote,
    retry: false,
    gcTime: 0,
  });
  const inventory =
    familyLocal || !selectedFolder || albumQuery.isError
      ? null
      : albumQuery.data;
  const reviewing = !familyLocal && albumQuery.isFetching;
  const version = inventory?.version;
  const consent = !!version && consentVersion === version;
  const limitedUse = !!version && limitedVersion === version;
  const storedVersion = useMemo(
    () => importedAlbumVersion(folderId),
    [folderId, version],
  );
  const importedLocally =
    mode === "manual" &&
    inventory &&
    !inventory.fromGoogle &&
    storedVersion === version;
  const defaultChoice = inventory?.photos
    ? importedLocally
      ? true
      : undefined
    : false;
  const choice =
    photoChoice && photoChoice.version === version
      ? photoChoice.include
      : defaultChoice;
  const photos = choice === true;
  const selection = inventory && projectAlbum(inventory, choice);
  const needsPhotos =
    inventory &&
    inventory.photos > 0 &&
    (choice === undefined || (!inventory.videos && !photos));
  useEffect(resetConsent, [version]);
  function choosePhotos(include: boolean) {
    if (version) setPhotoChoice({ version, include });
    resetConsent();
  }
  const album =
    familyLocal ||
    (measurement?.version === version &&
      choice !== undefined &&
      photos === !!measurement?.photos)
      ? measurement
      : undefined;
  const [omitted, omit] = useState<{ id: string; hashes: string[] }>({
    id: "",
    hashes: [],
  });
  const [watching, watch] = useState("");
  useEffect(() => watch(""), [folderId]);
  const familyQuery = useQuery({
    queryKey: ["familyFolder", folderId],
    enabled: familyLocal,
    queryFn: () => familyFolderChoices({ data: folderId }),
    gcTime: 0,
    retry: false,
  });
  const familyOptions = familyQuery.data?.ok ? familyQuery.data.value : [];
  const familyItems = familyOptions.filter(
    (item) =>
      omitted.id !== folderId || !omitted.hashes.includes(item.sourceHash),
  );
  const familyPhotos = familyItems.filter((item) => item.photo).length;
  const familySeconds = familyItems.length
    ? albumLength(
        familyPhotos,
        familyItems.filter((item) => !item.photo).map(() => null),
      )
    : undefined;
  useEffect(() => {
    if (familyLocal) {
      setMode("manual");
      resetConsent();
    }
  }, [familyLocal]);
  const unavailable =
    (familyLocal ? !familyItems.length : !selection || !!selection.issue) ||
    !data.folders.some((x) => x.id === folderId) ||
    (!archival && !data.music.some((x) => x.id === musicId));
  const ownTrack = !archival && !!musicId && !scoreFor(musicId);
  const { data: track, isFetching: measuring } = useQuery({
    queryKey: ["trackDuration", musicId],
    enabled: ownTrack,
    queryFn: () => trackDuration({ data: musicId }),
    retry: false,
  });
  const folderSeconds =
    inventory?.photos && selection && !selection.issue
      ? albumLength(selection.photos, Array(inventory.videos).fill(null))
      : undefined;
  const suggested = Math.min(
    album?.seconds ??
      (familyLocal ? familySeconds : folderSeconds) ??
      defaults.seconds,
    track ?? Infinity,
  );
  const tooLong = track != null && seconds > track;
  // A track probe can finish between selecting the old value and typing
  // the first digit. Replacing a focused number also clears its selection.
  useEffect(() => {
    if (!durationEdited.current && !durationFocused.current && suggested >= 1.5)
      form.setFieldValue("seconds", suggested);
  }, [suggested, form]);
  useEffect(() => {
    setBpm("");
    setFirst("0");
  }, [musicId]);
  useEffect(() => {
    if (unavailable) resetConsent();
  }, [unavailable]);
  if (voiceNote)
    return (
      <Modal
        label="Una historia en voz propia"
        blocked={importing}
        close={() => {
          if (!importing) close();
        }}
      >
        <VoiceNoteForm onBusy={setImporting} />
      </Modal>
    );
  return (
    <Modal label="Nuevo proyecto" stickyTitle blocked={importing} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          form.handleSubmit();
        }}
      >
        <ImportPanel
          archival={archival}
          onVoice={() => selectVoiceNote(true)}
          voiceDisabled={busy || importing}
          ready={configured(data.google.photos)}
          settings={settings}
          onBusy={setImporting}
          onImported={(folder, music, withPhotos, measured, version) => {
            if (folder) {
              omit({ id: "", hashes: [] });
              form.setFieldValue("folderId", folder);
              setPhotoChoice(
                version ? { version, include: withPhotos } : undefined,
              );
              setAlbum(measured && { ...measured, version });
              if (!archival && !music && !form.getFieldMeta("musicId")?.isDirty)
                form.setFieldValue("musicId", "walzer-tender");
            }
            if (!archival && music) form.setFieldValue("musicId", music);
            resetConsent();
          }}
        />
        <form.Field name="folderId">
          {(f) => (
            <label className="albumFolder">
              Carpeta de vídeos y fotos
              <select
                required
                value={f.state.value}
                disabled={importing}
                onChange={(e) => {
                  f.handleChange(e.target.value);
                  setPhotoChoice(undefined);
                  setAlbum(undefined);
                  omit({ id: "", hashes: [] });
                  resetConsent();
                }}
              >
                {!data.folders.some((x) => x.id === f.state.value) && (
                  <option value={f.state.value} disabled>
                    Elige una carpeta
                  </option>
                )}
                {data.folders.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </form.Field>
        {familyLocal ? (
          <details
            key={folderId}
            className="familyPanel"
            onToggle={(e) => {
              if (!e.currentTarget.open) watch("");
            }}
          >
            <summary>
              Elegir originales de la carpeta familiar ({familyItems.length})
            </summary>
            {familyQuery.isError || familyQuery.data?.ok === false ? (
              <p role="alert">
                No se pudo leer la selección aprobada.{" "}
                <button
                  type="button"
                  onClick={() => void familyQuery.refetch()}
                >
                  Reintentar
                </button>
              </p>
            ) : familyQuery.isPending ? (
              <small role="status">Leyendo los aportes…</small>
            ) : (
              <>
                <p>
                  Desmarca cualquier original que prefieras dejar fuera de este
                  nuevo proyecto.
                </p>
                {familyOptions.map((item, i) => (
                  <div className="familyRow" key={item.sourceHash}>
                    <label className="familyChoice">
                      <input
                        type="checkbox"
                        checked={familyItems.includes(item)}
                        onChange={(e) => {
                          const hashes =
                            omitted.id === folderId ? omitted.hashes : [];
                          omit({
                            id: folderId,
                            hashes: e.target.checked
                              ? hashes.filter((h) => h !== item.sourceHash)
                              : [...hashes, item.sourceHash],
                          });
                          setAlbum(undefined);
                        }}
                      />
                      {item.photo ? "Foto" : "Vídeo"} {i + 1}
                      {item.credit && " · " + item.credit}
                      {item.context && " · " + item.context}
                    </label>
                    <button
                      type="button"
                      aria-expanded={watching === item.sourceHash}
                      onClick={() =>
                        watch(
                          watching === item.sourceHash ? "" : item.sourceHash,
                        )
                      }
                    >
                      {watching === item.sourceHash
                        ? "Cerrar vista previa"
                        : "Ver original"}{" "}
                      · {item.photo ? "Foto" : "Vídeo"} {i + 1}
                    </button>
                    {watching === item.sourceHash && (
                      <FolderPreview
                        folderId={folderId}
                        sourceHash={item.sourceHash}
                        name={(item.photo ? "Foto " : "Vídeo ") + (i + 1)}
                        photo={item.photo}
                      />
                    )}
                  </div>
                ))}
              </>
            )}
          </details>
        ) : (
          <section className="albumSelection" aria-label="Álbum seleccionado">
            {inventory && selection ? (
              <>
                <div role="status" aria-label="Selección del proyecto">
                  En la carpeta ·{" "}
                  {mediaCount(inventory.photos, inventory.videos)}
                  {choice !== undefined && (
                    <div>
                      <strong>
                        Para este montaje ·{" "}
                        {mediaCount(selection.photos, inventory.videos)}
                      </strong>
                      {!selection.issue &&
                        selection.photos + inventory.videos > 1 && (
                          <small>
                            Studio elige momentos de esta selección según la
                            duración de la película.
                          </small>
                        )}
                    </div>
                  )}
                  {selection.issue &&
                    (choice !== undefined ||
                      !inventory.videos ||
                      !inventory.photos) && <div>{selection.issue}</div>}
                  {!selection.issue && selection.empty > 0 && (
                    <div>
                      Archivos vacíos en la selección · {selection.empty}
                    </div>
                  )}
                </div>
                {inventory.photos > 0 && inventory.videos > 0 ? (
                  <fieldset className="albumContents">
                    <legend>Qué incluir</legend>
                    <label className="consent">
                      <input
                        ref={photoDecision}
                        name="albumContents"
                        type="radio"
                        value="mixed"
                        checked={choice === true}
                        onChange={() => choosePhotos(true)}
                      />
                      Incluir fotos y vídeos
                    </label>
                    <label className="consent">
                      <input
                        name="albumContents"
                        type="radio"
                        value="videos"
                        checked={choice === false}
                        onChange={() => choosePhotos(false)}
                      />
                      Usar solo los vídeos
                    </label>
                  </fieldset>
                ) : inventory.photos > 0 ? (
                  <label className="consent">
                    <input
                      ref={photoDecision}
                      type="checkbox"
                      checked={photos}
                      onChange={(e) => choosePhotos(e.target.checked)}
                    />
                    Incluir fotos en la selección
                  </label>
                ) : null}
              </>
            ) : !selectedFolder ? (
              <small>Elige una carpeta para ver sus fotos y vídeos.</small>
            ) : reviewing ? (
              <small role="status">Contando fotos y vídeos…</small>
            ) : (
              <p role="alert">
                No se pudo leer la carpeta.{" "}
                <button type="button" onClick={() => void albumQuery.refetch()}>
                  Reintentar
                </button>
              </p>
            )}
          </section>
        )}
        {album && (
          <div className="albumHint">
            {familyLocal && (
              <span>
                {album.photos} {album.photos === 1 ? "foto" : "fotos"} ·{" "}
                {album.videos} {album.videos === 1 ? "vídeo" : "vídeos"}
              </span>
            )}
            <button
              type="button"
              disabled={measuring || suggested < 1.5}
              onClick={() => {
                form.setFieldValue("seconds", suggested);
                durationEdited.current = false;
              }}
            >
              Usar duración sugerida · {suggested} s
            </button>
          </div>
        )}
        <form.Field name="name">
          {(f) => (
            <label>
              Nombre del proyecto
              <input
                required
                maxLength={90}
                placeholder="Mi película"
                value={f.state.value}
                onChange={(e) => f.handleChange(e.target.value)}
              />
            </label>
          )}
        </form.Field>
        <form.Subscribe selector={(s) => s.values.musicId}>
          {(id) => (
            <div className="directions">
              <b>¿Qué quieres transmitir?</b>
              <div role="group" aria-label="Estilo y transición">
                {moods.map((m) => (
                  <button
                    type="button"
                    key={m.style}
                    aria-pressed={
                      style === m.style &&
                      transition === m.transition &&
                      (archival || !scoreFor(id) || id === m.music)
                    }
                    onClick={() => {
                      setStyle(m.style);
                      setTransition(m.transition);
                      if (!archival && (scoreFor(id) || !id))
                        form.setFieldValue("musicId", m.music);
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <small>
                {moods.find(
                  (m) =>
                    style === m.style &&
                    transition === m.transition &&
                    (archival || !scoreFor(id) || id === m.music),
                )?.description ??
                  "Elige un punto de partida y ajusta cada detalle."}{" "}
                {archival
                  ? "Todos los estilos conservan el silencio."
                  : scoreFor(id)
                    ? "La música de Walzer cambia con el estilo."
                    : "Se conserva tu pista."}
              </small>
            </div>
          )}
        </form.Subscribe>

        <form.Field name="musicId">
          {(f) => (
            <label>
              Pista musical
              <select
                required
                value={f.state.value}
                disabled={importing}
                onChange={(e) => {
                  f.handleChange(e.target.value);
                  resetConsent();
                }}
              >
                {!archival &&
                  !data.music.some((x) => x.id === f.state.value) && (
                    <option value={f.state.value} disabled>
                      Elige una pista
                    </option>
                  )}
                {mode === "manual" && (
                  <option value={archivalSilence}>
                    Conservar el silencio original
                  </option>
                )}
                {data.music.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </form.Field>

        <form.Subscribe selector={(s) => s.values.musicId}>
          {(id) => {
            if (archival)
              return (
                <small>
                  Para fotos y vídeos sin pista de audio. Studio comprueba toda
                  la selección en este equipo. La película y sus versiones se
                  reproducirán en silencio.
                </small>
              );
            const mood = scoreFor(id);
            return mood ? (
              <div className="audition">
                <strong>Escucha una muestra · 12 s</strong>
                <audio
                  controls
                  key={id}
                  preload="metadata"
                  aria-label={"Escuchar " + mood.label}
                  src={"/music/" + id + ".m4a"}
                />
                <small>
                  {mood.detail} Studio compone la pista completa en tu equipo
                  para la duración elegida.
                </small>
              </div>
            ) : (
              <small>
                Puedes usar tu propia pista WAV o MP3, o elegir una emoción de
                Walzer en la lista de música.
              </small>
            );
          }}
        </form.Subscribe>

        <label>
          Estilo de montaje
          <select
            value={style}
            onChange={(e) => setStyle(e.target.value as typeof style)}
          >
            <option value="classic">Crónica · orden original</option>
            <option value="intimate">Íntimo · planos largos</option>
            <option value="lively">Dinámico · más movimiento</option>
          </select>
        </label>
        <label>
          Transición entre actos
          <select
            value={transition}
            onChange={(e) => setTransition(e.target.value)}
          >
            <option value="cut">Corte directo</option>
            <option value="cross">Encadenado suave</option>
            <option value="dip">Fundido a negro</option>
          </select>
        </label>
        <label>
          Formato de salida
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as Format)}
          >
            {Object.entries(formats).map(([key, f]) => (
              <option value={key} key={key}>
                {f.label} · {f.width} × {f.height}
              </option>
            ))}
          </select>
        </label>
        <form.Field name="seconds">
          {(f) => (
            <label>
              Duración en segundos
              <input
                required
                type="number"
                min="1.5"
                step="0.1"
                max="600"
                value={f.state.value || ""}
                onFocus={() => {
                  durationFocused.current = true;
                }}
                onBlur={() => {
                  durationFocused.current = false;
                  if (!durationEdited.current && suggested >= 1.5)
                    form.setFieldValue("seconds", suggested);
                }}
                onChange={(e) => {
                  durationEdited.current = true;
                  f.handleChange(+e.target.value);
                }}
              />
            </label>
          )}
        </form.Field>
        {tooLong && (
          <p role="alert">
            La pista dura {track} s. Acorta la película o elige otra pista.
          </p>
        )}
        <label>
          Modo
          <select
            value={mode}
            aria-describedby={familyLocal ? "family-mode-note" : undefined}
            onChange={(e) => {
              setMode(e.target.value as typeof mode);
              listen(false);
              resetConsent();
            }}
          >
            <option value="manual">Manual · sin conexión</option>
            <option value="automatic" disabled={familyLocal || archival}>
              Automático · Gemini
            </option>
            <option value="fixture" disabled={familyLocal || archival}>
              Demostración · IA simulada
            </option>
          </select>
        </label>
        {familyLocal && (
          <small id="family-mode-note">
            La familia autorizó el montaje local. Encontrarás sus créditos y
            relatos en Clips.
          </small>
        )}

        <label className="consent">
          <input
            type="checkbox"
            checked={showTitle}
            onChange={(e) => toggleTitle(e.target.checked)}
          />
          Abrir con un título basado en el nombre · hasta 44 caracteres
        </label>
        {!archival && mode !== "fixture" && (
          <label className="consent care">
            <input
              type="checkbox"
              checked={protectVoices}
              onChange={(e) => care(e.target.checked)}
            />
            <span>
              Cuidar las voces
              <small>
                {mode === "manual"
                  ? "Detección local de voz. "
                  : "Usa el análisis autorizado. "}
                Puede activar el sonido original, alargar un plano y retirar la
                música para escuchar una conversación. Revisa el resultado antes
                de compartir.
              </small>
            </span>
          </label>
        )}
        {!archival && mode !== "fixture" && protectVoices && available && (
          <div className="listenOptions">
            <label className="consent">
              <input
                type="checkbox"
                checked={interpret}
                onChange={(e) => listen(e.target.checked)}
              />
              <span>
                Interpretar conversaciones
                <small>
                  {mode === "manual"
                    ? "Whisper transcribe en tu equipo sin enviar el audio."
                    : "Usa las frases y el contexto analizado por Gemini."}{" "}
                  Se guarda el texto en el proyecto para elegir qué conservar.
                  Revisa las sugerencias antes de compartir.
                </small>
              </span>
            </label>
            {interpretDialogue && mode === "manual" && (
              <label>
                Idioma de las voces
                <select
                  value={language}
                  onChange={(e) =>
                    selectLanguage(e.target.value === "en" ? "en" : "es")
                  }
                >
                  <option value="es">Español</option>
                  <option value="en">Inglés</option>
                </select>
                {language === "en" && (
                  <small>
                    Genera subtítulos en inglés. La lectura del tono emocional
                    está pensada para el español.
                  </small>
                )}
              </label>
            )}
            {interpretDialogue &&
              !discover &&
              (mode === "automatic" || language === "es") && (
                <form.Subscribe selector={(s) => s.values.musicId}>
                  {(id) =>
                    scoreFor(id) ? (
                      <label className="consent">
                        <input
                          type="checkbox"
                          checked={adapt}
                          onChange={(e) => autoScore(e.target.checked)}
                        />
                        <span>
                          Elegir la música según el diálogo
                          <small>
                            Walzer podrá cambiar la pista inicial. Si hay dudas,
                            conserva tu selección.
                          </small>
                        </span>
                      </label>
                    ) : (
                      <small>
                        Se mantiene tu pista. Las voces pueden quedar sin
                        música.
                      </small>
                    )
                  }
                </form.Subscribe>
              )}
          </div>
        )}
        {!archival && mode === "manual" && protectVoices && !data.whisper && (
          <details className="installWhisper">
            <summary>Interpretar conversaciones en español</summary>
            <small>
              La detección de voz ya funciona. Para interpretar las palabras sin
              conexión, instala whisper.cpp y el modelo multilingüe y reinicia
              Heirloom.{" "}
              <a
                href="https://github.com/computindev/heirloom-studio/blob/main/docs/conversaciones.md"
                target="_blank"
                rel="noreferrer"
              >
                Ver instrucciones
              </a>
            </small>
          </details>
        )}
        {mode === "fixture" && (
          <small>
            Los eventos y textos son ejemplos simulados. El audio del vídeo se
            conserva y el procesamiento es local.
          </small>
        )}
        {mode === "automatic" && !gemini && (
          <button type="button" onClick={settings} disabled={importing}>
            Configurar Gemini
          </button>
        )}
        {mode === "automatic" && gemini && (
          <label className="consent">
            <input
              required
              type="checkbox"
              checked={consent}
              disabled={!version}
              onChange={(e) => allow(e.target.checked ? version : undefined)}
            />
            <span>
              Autorizo enviar muestras, audio de clips, transcripciones y
              catálogo a Google Gemini para analizar y seleccionar cortes. Puede
              generar costes. El análisis visual se solicita por clip distinto y
              el audio puede requerir otra solicitud por vídeo. Un álbum grande
              puede consumir más cuota. La música permanece local.
              {seconds > 0 && Number.isFinite(seconds) && (
                <small>
                  Solo la mezcla final necesita{" "}
                  {(
                    mixBytes(Math.round(seconds * 30)) / 1_000_000
                  ).toLocaleString("es-CL", { maximumFractionDigits: 3 })}{" "}
                  MB en el disco del proyecto. Las copias temporales y el vídeo
                  ocupan espacio adicional.
                </small>
              )}
              <small>
                El nivel gratuito puede usar tus datos para mejorar modelos.
                Para contenido privado, revisa las condiciones de tu cuenta o
                elige Manual.
              </small>
            </span>
          </label>
        )}
        {mode === "automatic" && gemini && inventory?.fromGoogle && (
          <label className="consent">
            <input
              required
              type="checkbox"
              checked={limitedUse}
              disabled={!version}
              onChange={(e) =>
                confirmLimits(e.target.checked ? version : undefined)
              }
            />
            <span>
              Confirmo que mi proyecto de Gemini excluye el entrenamiento con el
              material de Google Fotos.
              <small>
                Si tienes dudas, elige Manual para conservar los archivos en tu
                equipo.
              </small>
            </span>
          </label>
        )}
        <form.Subscribe selector={(s) => s.values.musicId}>
          {(id) =>
            archival || scoreFor(id) ? null : (
              <details>
                <summary>
                  Ritmo · {bpm ? bpm + " BPM" : "Detectar automáticamente"}
                </summary>
                <div className="row">
                  <label>
                    BPM opcional
                    <input
                      type="number"
                      min="40"
                      max="240"
                      value={bpm}
                      onChange={(e) => setBpm(e.target.value)}
                    />
                  </label>
                  <label>
                    Primer pulso (s)
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="600"
                      value={first}
                      onChange={(e) => setFirst(e.target.value)}
                    />
                  </label>
                </div>
              </details>
            )
          }
        </form.Subscribe>
        {mode === "manual" && (
          <label className="consent care">
            <input
              type="checkbox"
              checked={explore}
              onChange={(e) => setExplore(e.target.checked)}
            />
            <span>
              Quiero elegir la historia antes de exportar
              <small>
                Verás ideas basadas en las fotos y los vídeos del álbum.{" "}
                {archival
                  ? "Podrás probarlas en silencio antes de crear la película."
                  : "Podrás probarlas con la pista elegida antes de crear la película."}
              </small>
            </span>
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        {needsPhotos && (
          <button
            id={photoReminder}
            type="button"
            onClick={() => {
              const input = photoDecision.current;
              if (!input) return;
              input.focus({ preventScroll: true });
              input.scrollIntoView({ block: "center" });
            }}
          >
            <ArrowUp aria-hidden="true" />
            {inventory.videos
              ? "Decidir si incluir las fotos"
              : "Revisar la selección de fotos"}
          </button>
        )}
        <button
          aria-describedby={needsPhotos ? photoReminder : undefined}
          disabled={
            unavailable ||
            reviewing ||
            importing ||
            measuring ||
            tooLong ||
            busy ||
            (mode === "automatic" && !gemini)
          }
          className="primary"
        >
          {discover ? "Descubrir historias" : "Crear montaje"} <ChevronRight />
        </button>
      </form>
    </Modal>
  );
}
function hasStoryChoice(p: Project) {
  return (
    !!p.stories?.length && !p.edl && !!p.catalog && p.run.status === "succeeded"
  );
}
function sourceCount(p: Project) {
  const clips = p.catalog?.clips;
  if (!clips) return;
  const photos = clips.reduce((count, clip) => count + Number(!!clip.photo), 0);
  return mediaCount(photos, clips.length - photos);
}
function Thumb({ p }: { p: Project }) {
  return (
    <div className="thumb">
      {poster(p) ? <img src={poster(p)} alt="" /> : <Film />}
      {p.edl && <span className="stamp">{time(p.edl.durationFrames)}</span>}
    </div>
  );
}
export function Home() {
  const { data, isError, refetch, isFetching } = useLibrary();
  const [connections, setConnections] = useState(false);
  const [pendingGoogle, signing] = useState<GoogleAction>();
  const settings = () => setConnections(true);
  const [create, setCreate] = useState(false),
    [list, setList] = useState(false),
    [term, setTerm] = useState("");
  if (!data)
    return (
      <p>
        {isError ? "No se pudo abrir el estudio local." : "Cargando proyectos…"}
      </p>
    );
  const [p, ...rest] = data.projects;
  const visible = rest.filter((x) =>
    x.name.toLowerCase().includes(term.toLowerCase()),
  );
  return (
    <div
      onPlayCapture={(event) => {
        // Coordinate the library players only. The editing monitor plays
        // picture and score together, even when both surfaces are mounted.
        const next = event.target;
        if (!(next instanceof HTMLMediaElement) || next.paused) return;
        if (document.hidden) return next.pause();
        for (const media of event.currentTarget.querySelectorAll<HTMLMediaElement>(
          "audio, video",
        )) {
          if (media !== next && !media.paused) media.pause();
        }
      }}
    >
      <div className="row heading">
        <h1>Mis proyectos</h1>
        <div className="actions homeActions">
          <button aria-label="Conexiones" title="Conexiones" onClick={settings}>
            <Cable />
            <span>Conexiones</span>
          </button>
          <button
            className="primary"
            disabled={data.importsUnavailable}
            onClick={() => setCreate(true)}
          >
            <Plus size={19} /> Nuevo proyecto
          </button>
        </div>
      </div>
      {data.importsUnavailable && (
        <ImportNotice disabled={isFetching} check={() => void refetch()} />
      )}
      {p && <FollowupCard projects={data.projects} />}
      {p && <LibraryFinder projects={data.projects} />}
      <PrivatePairs />
      {p ? (
        <section className="hero">
          {poster(p) && <img src={poster(p)} alt="" />}
          <div className="heroText">
            <div className="eyebrow">
              <span /> Última edición
            </div>
            <h2>{p.name}</h2>
            <div className="meta">
              {p.catalog && (
                <span>
                  <Film aria-hidden />
                  {sourceCount(p)}
                </span>
              )}
              {p.edl && (
                <span>
                  <Clock3 aria-hidden />
                  {time(p.edl.durationFrames)}
                </span>
              )}
              <span>
                {hasStoryChoice(p)
                  ? p.stories!.length === 1
                    ? "1 historia disponible"
                    : p.stories!.length + " historias disponibles"
                  : !p.edl || p.run.status !== "succeeded"
                    ? status(p)
                    : formats[p.format ?? "wide"].label}
              </span>
            </div>
            <div className="actions">
              <a className="btn light" href={url(p, p.edl ? "director" : "")}>
                <Clapperboard />{" "}
                {p.edl
                  ? "Editar montaje"
                  : hasStoryChoice(p)
                    ? "Elegir historia"
                    : "Abrir proyecto"}
              </a>
              {p.output && (
                <a href={url(p, "preview")} className="btn glass">
                  <Play fill="currentColor" /> Reproducir
                </a>
              )}
            </div>
          </div>
          {p.output && (
            <a
              className="play"
              href={url(p, "preview")}
              aria-label="Ver película"
            >
              <Play size={30} fill="currentColor" />
            </a>
          )}
        </section>
      ) : (
        <section className="empty">
          <Folder />
          <h2>Tu primera película</h2>
          <p>
            Empieza con tus fotos, vídeos o una nota de voz y fotos. Puedes
            hacer el montaje sin conexión.
          </p>
          <button
            disabled={data.importsUnavailable}
            onClick={() => setCreate(true)}
          >
            Elegir archivos locales
          </button>
        </section>
      )}
      {p && <ReturnIdea projects={data.projects} />}
      {rest.length > 0 && (
        <>
          <div className="row library">
            <h2>Más proyectos</h2>
            <div className="actions">
              <label className="search">
                <Search size={16} />
                <input
                  aria-label="Buscar proyectos"
                  placeholder="Buscar"
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                />
              </label>
              <div className="toggle">
                <button
                  className="icon"
                  aria-label="Cuadrícula"
                  aria-pressed={!list}
                  onClick={() => setList(false)}
                >
                  <LayoutGrid />
                </button>
                <button
                  className="icon"
                  aria-label="Lista"
                  aria-pressed={list}
                  onClick={() => setList(true)}
                >
                  <List />
                </button>
              </div>
            </div>
          </div>
          <div className={list ? "list" : "cards"}>
            {visible.map((x) => (
              <a key={x.id} className="tile" href={url(x)}>
                <Thumb p={x} />
                <div className="row info">
                  <div>
                    <h3>{x.name}</h3>
                    <small>
                      {x.catalog && sourceCount(x) + " · "}
                      {status(x)} ·{" "}
                      {new Date(x.updated).toLocaleDateString("es-ES", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </small>
                  </div>
                  <ArrowUpRight />
                </div>
              </a>
            ))}
          </div>
          {!visible.length && <p>No hay coincidencias.</p>}
        </>
      )}
      <RecoverCopy />
      {create && (
        <Create
          data={data}
          close={() => setCreate(false)}
          settings={settings}
        />
      )}
      {connections && (
        <Modal
          label="Conexiones"
          close={() => setConnections(false)}
          blocked={!!pendingGoogle}
        >
          <GoogleConnections
            status={data.google}
            pending={pendingGoogle}
            setPending={signing}
          />
        </Modal>
      )}
    </div>
  );
}
function Usage({ p }: { p: Project }) {
  if (!p.usage?.length) return null;
  return (
    <>
      {(["audio", "vision", "director"] as const).map((stage) => {
        const usage = p.usage?.filter((u) => u.stage === stage);
        if (!usage?.length) return null;
        return (
          <small key={stage}>
            {
              {
                vision: "Visión",
                audio: "Audio",
                director: "Director",
              }[stage]
            }{" "}
            · {[...new Set(usage.map((x) => x.model))].join(", ")} ·{" "}
            {usage.length} solicitudes ·{" "}
            {usage.reduce((n, x) => n + (x.total ?? x.input + x.output), 0)}{" "}
            tokens
          </small>
        );
      })}
      <small>
        IA ·{" "}
        {p.usage?.reduce((n, x) => n + (x.total ?? x.input + x.output), 0) ?? 0}{" "}
        tokens ·{" "}
        {p.usage?.some((x) => x.cost === null)
          ? "Coste desconocido"
          : "USD " +
            (p.usage?.reduce((n, x) => n + (x.cost ?? 0), 0) ?? 0).toFixed(6)}
      </small>
    </>
  );
}
const tabs = [
  ["index", "Resumen"],
  ["catalog", "Clips"],
  ["director", "Montaje"],
  ["preview", "Vista previa"],
];
export function ProjectView({
  id,
  view,
  listen = false,
  voiceStory,
  voiceOrigin,
  ownerReview,
}: {
  id: string;
  view: string;
  listen?: boolean;
  voiceStory?: number;
  voiceOrigin?: string;
  ownerReview?: OwnerReview;
}) {
  const { data, isError, refetch, isFetching } = useLibrary();
  const p = data?.projects.find((x) => x.id === id);
  useProjectUpdates(p);
  const { submit, error, busy } = useCommand();
  const [drafting, setDrafting] = useState(false);
  const [dismissed, dismiss] = useState("");
  const cue = useMemo(() => p && recordingCheck(p), [p]);
  const cut = cue && p?.edl?.acts.flat()[cue.shot - 1];
  const cueKey =
    p &&
    cut &&
    JSON.stringify([p.id, p.revision, cut.clipId, cut.inFrame, cut.outFrame]);
  const listening =
    cue && cueKey && dismissed !== cueKey && !drafting && !busy
      ? { cue, dismiss: () => dismiss(cueKey) }
      : undefined;
  useLayoutEffect(() => {
    if (!p) return;
    try {
      setDrafting(!!sessionStorage.getItem(recoveryKey(p)));
    } catch {
      /* The editor also reports in-memory changes. */
    }
  }, [id, p?.revision]);
  const reviewHeading =
    p && ownerReview && currentReview(p, ownerReview)
      ? ownerReview.kind === "pending_proposal"
        ? "pendingProposal"
        : "savedEditReview"
      : undefined;
  useEffect(() => {
    if (reviewHeading) document.getElementById(reviewHeading)?.focus();
  }, [id, reviewHeading]);
  if (!data || !p)
    return <p>{data || isError ? "Proyecto no disponible." : "Cargando…"}</p>;
  if (ownerReview && !reviewHeading)
    return (
      <section className="stack">
        <h1>Esta revisión ya no está disponible</h1>
        <p>Abre el proyecto para consultar su estado actual.</p>
        <a className="btn" href={url(p)}>
          Ver proyecto
        </a>
      </section>
    );
  const choosing = hasStoryChoice(p);
  const savedVoiceCue =
    view === "index" && !choosing && !drafting ? firstVoiceCue(p) : undefined;
  const receipt = p.output?.receipt;
  const sameRevision = p.output && p.output.revision === p.revision;
  const legacyQa = sameRevision && p.qa?.final?.passed ? p.qa : undefined;
  const canRecover = readyForAssembly(p);
  const offerLocal = canFinishHere(p);
  const final = receipt?.final ?? legacyQa?.final;
  const available = shorterTarget(p);
  const counts = p.selectionSummary;
  const run = (
    action:
      | "ingest"
      | "render"
      | "cancel"
      | "retry"
      | "index"
      | "localAssembly"
      | "finishHere"
      | "direct"
      | "qa"
      | "accept"
      | "discard",
    engine?: "ffmpeg" | "bloodshot",
  ) => {
    const base = {
      projectId: id,
      commandId: crypto.randomUUID(),
      expectedRevision: p.revision,
    };
    if (action === "cancel" || action === "retry" || action === "finishHere")
      return submit({ ...base, action, runId: p.run.id });
    if (action === "accept" || action === "discard") {
      if (!p.proposalId) return;
      return submit({ ...base, action, proposalId: p.proposalId });
    }
    return submit({ ...base, action, engine });
  };
  return (
    <>
      {data.importsUnavailable && (
        <ImportNotice disabled={isFetching} check={() => void refetch()} />
      )}
      <div className="row projectTools">
        <a className="back" href="/">
          <ArrowLeft size={16} /> Mis proyectos
        </a>
        {p.edl && p.catalog && (
          <DirectorChat
            key={p.id}
            p={p}
            listening={listening}
            hasGemini={configured(data.google.gemini)}
            busy={busy}
            drafting={drafting}
            serverError={error}
            stage={async (draft, reviewAnswerFor) =>
              !!(await submit({
                action: "propose",
                projectId: p.id,
                expectedRevision: p.revision,
                expectedCatalogHash: p.edl!.catalogHash,
                commandId: crypto.randomUUID(),
                draft: { acts: draft.acts },
                ...(draft.expectedEditHash && {
                  expectedEditHash: draft.expectedEditHash,
                }),
                ...(reviewAnswerFor
                  ? { reviewAnswerFor }
                  : { finish: draft.finish }),
              }))
            }
          />
        )}
      </div>
      <div className="row projectTitle">
        <h1>{p.name}</h1>
        <span className="badge">
          {p.localOnly
            ? "Solo en este equipo · "
            : p.mode === "fixture"
              ? "IA simulada · "
              : p.localAssembly
                ? "Análisis Gemini · Montaje local · "
                : p.mode === "automatic"
                  ? "Gemini · "
                  : ""}
          Versión {p.revision}
        </span>
      </div>
      <nav>
        {tabs
          .filter(
            ([path]) => !choosing || path === "index" || path === "catalog",
          )
          .map(([path, title]) => (
            <a
              key={path}
              href={url(p, path === "index" ? "" : path)}
              aria-current={path === view ? "page" : undefined}
            >
              {title}
            </a>
          ))}
      </nav>
      {pending(p) && (
        <div className="notice row">
          <div>
            {status(p)}{" "}
            {p.run.totalClips != null && (
              <span>
                · {p.run.completedClips} de {p.run.totalClips}
              </span>
            )}{" "}
            · {p.run.progress}%{" "}
            {p.run.frameProgress && (
              <span>
                {" "}
                · {p.run.frameProgress.done} de {p.run.frameProgress.total}{" "}
                fotogramas
              </span>
            )}
            <progress
              aria-label="Progreso de la película"
              value={p.run.progress}
              max="100"
            />
          </div>
          <button disabled={busy} onClick={() => run("cancel")}>
            Cancelar
          </button>
        </div>
      )}
      {["failed", "cancelled"].includes(p.run.status) && (
        <div
          className={
            canRecover || offerLocal || canReopenStories(p)
              ? "notice stack"
              : "notice row"
          }
        >
          <span role="alert">
            {canRecover &&
            p.run.error?.startsWith(
              "Gemini no devolvió el formato esperado para el montaje.",
            )
              ? "No se pudo completar el montaje de Gemini."
              : p.run.error || "Trabajo cancelado"}
          </span>
          {canRecover && (
            <span>
              El análisis de los clips está guardado. Puedes montar en este
              equipo sin gastar más cuota de Gemini.
            </span>
          )}
          {offerLocal && (
            <span>
              Si eliges «Terminar en este equipo», el montaje y el chat de este
              proyecto serán siempre locales. Usaremos los clips preparados sin
              las descripciones ni las transcripciones de Gemini. Los envíos y
              posibles cargos anteriores se mantienen.
            </span>
          )}
          <div className="actions">
            {canReopenStories(p) && (
              <button
                disabled={busy || drafting}
                title={
                  drafting
                    ? "Guarda o descarta el borrador en Montaje."
                    : undefined
                }
                onClick={async () => {
                  const result = await submit({
                    action: "reopenStories",
                    projectId: id,
                    commandId: crypto.randomUUID(),
                    expectedRevision: p.revision,
                    runId: p.run.id,
                  });
                  if (result && view !== "index") location.assign(url(p));
                }}
              >
                Elegir otra historia
              </button>
            )}
            {canRecover && (
              <button
                className="primary"
                disabled={busy}
                onClick={() => run("localAssembly")}
              >
                <Clapperboard /> Montar en local
              </button>
            )}
            {offerLocal && (
              <button
                className={canRecover ? undefined : "primary"}
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      "¿Terminar en este equipo y desactivar los proveedores externos para siempre en este proyecto?",
                    )
                  )
                    run("finishHere");
                }}
              >
                <Clapperboard /> Terminar en este equipo
              </button>
            )}
            {(canRecover || offerLocal) && !configured(data.google.gemini) ? (
              <small>
                Para reintentar con Gemini, configura la clave en Conexiones.
              </small>
            ) : (
              <button
                disabled={busy}
                onClick={() =>
                  run(
                    canRecover && p.run.operation === "localAssembly"
                      ? "direct"
                      : "retry",
                  )
                }
              >
                {canRecover
                  ? "Reintentar con Gemini"
                  : Object.keys(p.indexErrors ?? {}).length
                    ? "Reintentar pendientes con Gemini"
                    : "Reintentar"}
              </button>
            )}
          </div>
        </div>
      )}
      {!!p.usage?.length &&
        view !== "preview" &&
        (view === "index" || !sameRevision || p.run.status === "failed") && (
          <details className="usage">
            <summary>
              Consumo de IA · {p.usage.length} respuestas registradas
            </summary>
            <Usage p={p} />
          </details>
        )}
      {view === "catalog" &&
        (p.localAssembly || p.localOnly) &&
        sameRevision &&
        p.run.status === "succeeded" && (
          <div className="notice actions" role="status">
            <span>Montaje local listo.</span>
            <a className="btn primary" href={url(p, "preview")}>
              <Play /> Ver película
            </a>
          </div>
        )}
      {counts &&
        counts.duplicates > 0 &&
        !pending(p) &&
        (view === "index" || view === "catalog") && (
          <p className="notice">
            Agrupamos {counts.duplicates}{" "}
            {counts.duplicates === 1 ? "copia idéntica" : "copias idénticas"}{" "}
            entre los {counts.files} archivos. Tus originales siguen intactos.
          </p>
        )}
      {available !== undefined && (
        <button
          disabled={busy}
          onClick={() =>
            submit({
              action: "shorterTarget",
              targetFrames: available,
              expectedRevision: p.revision,
              commandId: crypto.randomUUID(),
              projectId: id,
            })
          }
        >
          Ajustar a {(available / 30).toFixed(2)} s y continuar
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {drafting && view !== "director" && (
        <p className="notice">
          Tienes cambios sin exportar en esta pestaña.{" "}
          <a href={url(p, "director")}>Revisar el borrador en Montaje</a>
        </p>
      )}
      {choosing && view !== "catalog" && (
        <StoryPicker
          key={p.run.id}
          p={p}
          busy={busy}
          onChoose={(storyId, photoChoices, reduceWind) =>
            submit({
              action: "chooseStory",
              commandId: crypto.randomUUID(),
              expectedRevision: p.revision,
              runId: p.run.id,
              projectId: p.id,
              storyId,
              ...(reduceWind ? { reduceWind: true as const } : {}),
              ...(photoChoices.length ? { photoChoices } : {}),
            })
          }
        />
      )}
      {view === "index" && !choosing && (
        <section className="summary">
          <Thumb p={p} />
          <div className="stack">
            <h2>{status(p)}</h2>
            <p>
              {(p.catalog || !pending(p)) && (
                <>{p.catalog?.clips.length ?? 0} clips · </>
              )}
              {time(p.edl?.durationFrames ?? p.targetFrames)} ·{" "}
              {receipt?.effective ??
                legacyQa?.engine ??
                p.run.effective ??
                p.engine ??
                "ffmpeg"}
            </p>
            <small>
              {p.musicId === archivalSilence
                ? "Silencio original · Sin banda sonora"
                : p.musicId === voiceSilence
                  ? "Sin música"
                  : data?.music.find((x) => x.id === p.musicId)?.label}
            </small>
            {savedVoiceCue && <FirstVoiceNotice cue={savedVoiceCue} p={p} />}
            {p.evidence && (
              <small>
                {Object.values(p.evidence).filter((x) => x.transfer).length}{" "}
                conversiones HDR a SDR ·{" "}
                {
                  Object.values(p.evidence).filter(
                    (x) => x.encoder === "videotoolbox",
                  ).length
                }{" "}
                clips con VideoToolbox
              </small>
            )}
            {p.grid && p.musicId !== archivalSilence && (
              <small>
                Ritmo ·{" "}
                {p.grid.method === "none"
                  ? "Sin pulso fiable"
                  : p.grid.method === "manual"
                    ? "Manual"
                    : "Estimado"}{" "}
                · {p.grid.beats.length} pulsos
              </small>
            )}
            <div className="actions">
              {p.edl && (
                <a className="btn primary" href={url(p, "director")}>
                  <Clapperboard /> Editar montaje
                </a>
              )}
              {p.output && (
                <a href={url(p, "preview")} className="btn">
                  <Play /> Reproducir
                </a>
              )}
            </div>
            {!pending(p) && (
              <div className="actions">
                <button
                  disabled={busy || drafting || p.archive?.originals === false}
                  onClick={() => {
                    if (
                      confirm(
                        p.voiceNote && !p.archive
                          ? "¿Volver al relato inicial? Se recuperarán la voz, las fotos y las marcas de la creación" +
                              (p.voiceNote.detail
                                ? ", incluida la ampliación"
                                : "") +
                              ". Se sustituirá el montaje actual."
                          : "¿Volver a importar y sustituir la selección actual?",
                      )
                    )
                      run("ingest");
                  }}
                >
                  Reimportar
                </button>
                {p.edl && (
                  <button disabled={busy} onClick={() => run("render")}>
                    Exportar de nuevo
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      )}
      {view === "index" && !choosing && !pending(p) && (
        <section className="act stack">
          <h3>Procesamiento</h3>
          {p.archive?.originals === false && (
            <small>
              Esta copia conserva el montaje sin los archivos importados. Puedes
              editar y exportar con las copias de edición.
            </small>
          )}
          <div className="actions">
            <button
              disabled={
                busy || drafting || !p.catalog || p.archive?.originals === false
              }
              onClick={() => run("index")}
            >
              Actualizar catálogo
            </button>
            <button
              disabled={
                busy ||
                drafting ||
                !!p.proposal ||
                !p.catalog ||
                !!Object.keys(p.indexErrors ?? {}).length
              }
              onClick={() => run("direct")}
            >
              Proponer otro montaje
            </button>
            <button disabled={busy || !p.edl} onClick={() => run("qa")}>
              Revisar fotogramas
            </button>
          </div>
          {p.musicId !== archivalSilence && (
            <label>
              Cambiar pista y volver a exportar
              <select
                disabled={busy || drafting}
                value={p.musicId}
                onChange={(e) =>
                  submit({
                    action: "music",
                    musicId: e.target.value,
                    projectId: id,
                    commandId: crypto.randomUUID(),
                    expectedRevision: p.revision,
                  })
                }
              >
                {p.voiceNote && p.musicId !== voiceSilence && (
                  <option value={voiceSilence}>Sin música</option>
                )}
                {!data.music.some((m) => m.id === p.musicId) && (
                  <option value={p.musicId}>
                    {p.musicId === voiceSilence
                      ? "Sin música"
                      : "Pista del proyecto"}
                  </option>
                )}
                {data?.music.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!p.proposal && p.run.otherCutNotice && (
            <p role="status">{otherCutNotices[p.run.otherCutNotice]}</p>
          )}
          {localOtherCut(p) ? (
            <small>
              {p.musicId === archivalSilence
                ? "Proponer otro montaje reorganiza las tomas en este equipo y conserva el silencio y la duración."
                : "Proponer otro montaje reorganiza las tomas en este equipo y conserva sus imágenes, su sonido y la duración."}
              {p.proposal &&
                " Acepta o descarta la propuesta antes de pedir otra."}
            </small>
          ) : (
            p.mode === "automatic" && (
              <small>
                Proponer otro montaje volverá a consultar al Director y puede
                generar costes.
              </small>
            )
          )}
        </section>
      )}
      {view === "index" && !pending(p) && (
        <ListeningNotice p={p} href={url(p, "catalog?escuchar=1#momentos")} />
      )}
      {p.proposal && p.proposalId && !pending(p) && (
        <section
          className="notice stack proposalNotice"
          aria-labelledby="pendingProposal"
        >
          <div className="reviewHeader">
            <h3 id="pendingProposal" tabIndex={-1}>
              Propuesta pendiente
            </h3>
            {p.proposalSource === "agent" && (
              <small>Propuesta del asistente · Sin exportar</small>
            )}
            {p.proposalFromRevision && (
              <small>
                Recuperación de la versión {p.proposalFromRevision}{" "}
                {p.musicId === archivalSilence
                  ? "con el silencio original"
                  : "con la pista actual"}
              </small>
            )}
          </div>
          <ProposalDecision
            key={p.proposalId}
            p={p}
            busy={busy}
            drafting={drafting}
            onAccept={async (mark) => {
              const result = mark
                ? await submit(
                    acceptProposalAnswer(p, mark, crypto.randomUUID()),
                  )
                : await run("accept");
              if (result && ownerReview) location.replace(url(p));
            }}
            onDiscard={() => void run("discard")}
          />
        </section>
      )}
      {view === "catalog" && !voiceStory && p.familyLocal && (
        <FamilyCredits key={p.id + "-aportes"} p={p} />
      )}
      {view === "catalog" &&
        (voiceStory ? (
          <OriginalVoiceReview
            key={JSON.stringify([id, voiceStory, voiceOrigin])}
            p={p}
            story={voiceStory}
            origin={voiceOrigin}
            drafting={drafting}
          />
        ) : (
          p.catalog && (
            <ClipTable key={id + String(listen)} p={p} listen={listen} />
          )
        ))}
      {reviewHeading === "savedEditReview" && (
        <section>
          <h2 id="savedEditReview" tabIndex={-1}>
            Revisar el montaje guardado
          </h2>
          <p>
            Escucha el audio original antes de decidir si quieres otro corte.
          </p>
        </section>
      )}
      {view === "director" && p.edl && p.catalog && (
        <div
          inert={busy && canReopenStories(p)}
          style={{ display: "contents" }}
        >
          <Director
            key={JSON.stringify([p.id, p.revision, p.edl])}
            p={p}
            drafting={drafting}
            setDrafting={setDrafting}
            voiceOrigin={voiceOrigin}
            listening={listening}
          />
        </div>
      )}
      {view === "preview" && p.output && (
        <section className="summary" data-format={p.format}>
          <ExportComparison
            key={p.id}
            p={p}
            native={!!data?.macScreen}
            media={media}
          />
          <div className="stack">
            <div>
              <small>Exportación del proyecto</small>
              <h2>Versión {p.output.revision}</h2>
            </div>
            {(!sameRevision ||
              (pending(p) && p.run.operation === "render")) && (
              <strong>
                Última exportación válida · Hay cambios pendientes
              </strong>
            )}
            <label>
              Motor de exportación
              <select
                disabled={pending(p) || busy}
                value={p.engine ?? "ffmpeg"}
                onChange={(e) =>
                  run("render", e.target.value as "bloodshot" | "ffmpeg")
                }
              >
                <option value="ffmpeg">FFmpeg</option>
                <option disabled={!data?.bloodshot} value="bloodshot">
                  Bloodshot ·{" "}
                  {data?.bloodshot ? "experimental" : "no disponible"}
                </option>
              </select>
            </label>
            {data?.bloodshotIssue && <small>{data.bloodshotIssue}</small>}
            {receipt?.fallback && (
              <small>
                Se usó FFmpeg en lugar de Bloodshot. {receipt.fallback}
              </small>
            )}
            {p.run.status === "failed" && p.run.fallback && (
              <small>Último intento · {p.run.fallback}</small>
            )}
            <p>
              {receipt?.effective ?? legacyQa?.engine ?? "Motor sin registrar"}{" "}
              {receipt?.version}
              {receipt?.backend && " (backend " + receipt.backend + ")"} ·{" "}
              {formats[p.format ?? "wide"].label}· 30 fps · {p.output.frames}{" "}
              frames · {Number((p.output.frames / 30).toFixed(2))} s
            </p>
            {final && (
              <small>
                {final.archivalSilence?.digitalZero
                  ? "Silencio original verificado · AAC estéreo a 48 kHz"
                  : final.lufs != null && final.peakDbtp != null
                    ? `${final.lufs} LUFS · ${final.peakDbtp} dBTP`
                    : "Nivel de audio sin registrar"}
                {receipt &&
                  " · " + (receipt.elapsed / 1000).toFixed(1) + " s de proceso"}
              </small>
            )}
            <details>
              <summary>Detalles del procesamiento</summary>
              {receipt?.reuse != null && (
                <small>
                  {receipt.reuse
                    ? "MP4 reutilizado"
                    : receipt.pictureReuse
                      ? "Imagen conservada · Mezcla nueva"
                      : "Render nuevo"}{" "}
                  · {receipt.stillHits ?? 0} de {receipt.stillCount ?? 0}{" "}
                  muestras reutilizadas
                </small>
              )}
              <small>Último intento</small>
              {Object.entries(p.timings ?? {}).map(([k, t]) => (
                <small key={k}>
                  {k} · {(t / 1000).toFixed(1)} s
                </small>
              ))}
              <Usage p={p} />
            </details>
            <Portable
              key={[
                p.id,
                p.revision,
                p.run.id,
                p.run.status,
                p.output.revision,
                p.output.id,
                p.output.receipt?.final.sha256,
              ].join("-")}
              p={p}
            />
          </div>
        </section>
      )}
      {view === "preview" && p.output && (
        <StoryChapters
          key={p.id}
          projectId={p.id}
          title={p.name}
          projects={data.projects}
        />
      )}
      {view === "preview" && !choosing && !p.output && (
        <p>El vídeo aparecerá aquí después de la verificación.</p>
      )}
      {!choosing && view !== "catalog" && (
        <VersionHistory
          p={p}
          disabled={busy || pending(p) || drafting}
          propose={(revision) =>
            submit({
              action: "restoreVersion",
              projectId: p.id,
              expectedRevision: p.revision,
              commandId: crypto.randomUUID(),
              revision,
            })
          }
        />
      )}
      {p.excluded.length > 0 && (
        <p>Archivos excluidos · {p.excluded.join(", ")}</p>
      )}
    </>
  );
}
type Clip = Catalog["clips"][number];
function OriginalVoiceReview({
  p,
  story,
  origin,
  drafting,
}: {
  p: Project;
  drafting: boolean;
  story: number;
  origin?: string;
}) {
  const cue =
    origin === voiceScope(p, story) ? firstVoiceCue(p, story) : undefined;
  const [selected, select] = useState<{
    clip: Clip;
    inFrame: number;
    outFrame: number;
  }>();
  const play = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    play.current?.focus();
  }, []);
  const clip = cue && p.catalog?.clips[cue.clipNumber - 1];
  const earlier = cue && clip && earlierVoice(clip, cue);
  // A proposal or a retry can temporarily hide the cue. Closing also
  // forgets the play request so that its return never starts audio.
  useLayoutEffect(() => {
    if (selected && selected.clip !== clip) select(undefined);
  }, [clip, selected]);
  return (
    <section
      className="act stack"
      id="voz-original"
      aria-label="Revisar el original"
    >
      <h2>Revisar el original</h2>
      {cue && clip ? (
        <>
          <p>
            {voiceEvidence(cue)} Escucha unos segundos de la grabación en este
            equipo.
          </p>
          <small>
            Fragmento del original · {previewClock(cue.inFrame, cue.outFrame)}
          </small>
          <button
            ref={play}
            type="button"
            onClick={() => select({ clip, ...cue })}
          >
            <Play aria-hidden /> Escuchar el clip {cue.clipNumber}
          </button>
          {earlier && (
            <>
              <small>
                También hay indicios de voz antes del salto ·{" "}
                {previewClock(earlier.inFrame, earlier.outFrame)}
              </small>
              <button
                type="button"
                onClick={() => select({ clip, ...earlier })}
              >
                <Play aria-hidden />
                Escuchar antes del salto
              </button>
            </>
          )}
          {p.edl && drafting && (
            <a className="btn" href={url(p, "director")}>
              Volver a mi borrador
            </a>
          )}
          {p.edl && !drafting && firstRecording(p) && (
            <a
              className="btn"
              href={
                url(p, "director") +
                "?" +
                new URLSearchParams({ sonido: voiceScope(p, 1) }) +
                "#sonido-original"
              }
            >
              Probar el sonido en Montaje
            </a>
          )}
          {selected?.clip === clip && (
            <Modal
              label={"Grabación original · Clip " + cue.clipNumber}
              close={() => select(undefined)}
            >
              <h2>Grabación original · Clip {cue.clipNumber}</h2>
              <ClipPreview
                src={media(p, clip.proxyId)}
                clip={clip}
                frame={selected.inFrame}
                outFrame={selected.outFrame}
              />
            </Modal>
          )}
        </>
      ) : (
        <p>Este fragmento ya no está disponible para revisar.</p>
      )}
      <a href={url(p)}>
        {p.edl ? "Volver al resumen" : "Volver a las historias"}
      </a>
      <a href={url(p, "catalog")}>Ver todos los clips</a>
    </section>
  );
}
function ClipTable({ p, listen }: { p: Project; listen: boolean }) {
  const [selected, set] = useState<{
    clip: Clip;
    frame: number;
    outFrame?: number;
    reviewAudio?: boolean;
    clipSnapshot?: string;
  }>();
  const { submit, busy, error } = useCommand();
  const open = useCallback(
    (clip: Clip, frame = 0, outFrame?: number) =>
      set({ clip, frame, outFrame }),
    [],
  );
  const { rows, controls, openClip, input } = useClipExplorer(p, open, listen);
  // flexRender mounts each cell callback as a component. Keep its identity
  // while opening a clip so the same trigger can take focus on return.
  const columns = useMemo<ColumnDef<Clip>[]>(() => {
    function events(
      clip: Clip,
      kind: "voice" | "laughter" | "transcript",
      label: string,
    ) {
      const list = kind === "laughter" ? laughterEvents(clip) : clip[kind];
      if (!clip.hasAudio) return "Sin pista";
      if (kind === "transcript") {
        const issue = p.evidence?.[clip.clipId]?.localTranscriptionIssue;
        if (issue === "unavailable") return "Transcripción no disponible";
        if (issue === "failed") return "No se pudo transcribir";
        if (!list?.length)
          return list ? "Sin texto utilizable" : "Sin texto guardado";
      }
      if (
        list === null ||
        (kind === "laughter" && !list.length && clip.laughter === null)
      )
        return "Sin analizar";

      if (!list.length) return "No detectada";
      return list.map((event, i) => (
        <button
          className="event"
          key={i}
          onClick={() => open(clip, event.inFrame, event.outFrame)}
        >
          <Play aria-hidden />{" "}
          <span>
            {"text" in event ? String(event.text) : label} ·{" "}
            {(event.inFrame / 30).toFixed(2)} s
          </span>
        </button>
      ));
    }
    return [
      {
        header: "Clip",
        cell: ({ row: { original: c } }) => (
          <>
            <button className="clip" onClick={() => openClip(c)}>
              <img
                loading="lazy"
                decoding="async"
                src={media(p, c.keyframeIds[1])}
                width={110}
                height={62}
                style={{ objectFit: "contain" }}
                alt=""
              />
              {c.description}
              <Play />
            </button>
            {p.indexErrors?.[c.clipId] && (
              <div className="retryClip">
                <small>{p.indexErrors[c.clipId]}</small>
                <button
                  disabled={busy || pending(p)}
                  onClick={() =>
                    submit({
                      action: "retryClip",
                      clipId: c.clipId,
                      projectId: p.id,
                      expectedRevision: p.revision,
                      commandId: crypto.randomUUID(),
                    })
                  }
                >
                  Reintentar este clip
                </button>
              </div>
            )}
          </>
        ),
      },
      {
        header: "Duración",
        cell: ({ row }) => (row.original.frames / 30).toFixed(2) + " s",
      },
      {
        header: "Audio",
        cell: ({ row }) => (row.original.hasAudio ? "Sí" : "No"),
      },
      {
        header: "Emoción",
        cell: ({ row }) => row.original.emotionScore ?? "—",
      },
      {
        header: "Calidad",
        cell: ({ row }) => row.original.visualQuality ?? "—",
      },
      {
        header: "Voz",
        cell: ({ row }) => events(row.original, "voice", "Posible voz"),
      },
      {
        header: "Risas",
        cell: ({ row }) => events(row.original, "laughter", "Risa"),
      },
      {
        header: "Transcripción",
        cell: ({ row }) => events(row.original, "transcript", "Frase"),
      },
    ];
  }, [p, open, openClip, submit, busy]);
  const t = useReactTable({
    data: rows,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });
  const [unavailableCue, setUnavailableCue] = useState(false);
  useEffect(() => {
    const cue = takeMemoryCue(p.id);
    if (!cue) return;
    const clip = clipForCue(p, cue);
    if (!clip) {
      setUnavailableCue(true);
      return;
    }
    set({
      clip,
      frame: cue.inFrame,
      outFrame: cue.outFrame,
      reviewAudio: cue.reviewAudio,
      clipSnapshot: cue.clipSnapshot,
    });
  }, [p]);
  return (
    <>
      <FollowupBookmark key={p.id + "-followup"} p={p} />
      {p.catalog!.clips.filter((c) => c.photo && !c.hasAudio).length >= 2 && (
        <OneDayReview p={p} key={p.id + "-day"} />
      )}
      <ProjectYears key={p.id} p={p} />
      {unavailableCue && (
        <p className="notice" role="status">
          Este momento ya no está disponible. Vuelve a buscarlo en Mis
          proyectos.
        </p>
      )}
      {controls}
      <div className="scroll">
        {error && <p role="alert">{error}</p>}
        {p.mode === "fixture" && (
          <p className="notice">
            Eventos y textos simulados. Pulsa un instante para reproducir el
            audio original.
          </p>
        )}
        <table>
          <thead>
            {t.getHeaderGroups().map((g) => (
              <tr key={g.id}>
                {g.headers.map((h) => (
                  <th key={h.id}>
                    {flexRender(h.column.columnDef.header, h.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {t.getRowModel().rows.map((r) => (
              <tr key={r.id}>
                {r.getVisibleCells().map((c) => (
                  <td key={c.id}>
                    {flexRender(c.column.columnDef.cell, c.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {selected && (
          <Modal
            returnTo={selected.clipSnapshot ? input : undefined}
            label={selected.clip.description || "Vista previa del clip"}
            close={() => set(undefined)}
          >
            <h2>{selected.clip.description}</h2>
            <ClipPreview
              src={media(p, selected.clip.proxyId)}
              {...selected}
              captions={
                p.mode !== "fixture" &&
                p.evidence?.[selected.clip.clipId]?.provider !== "fixture" &&
                !p.indexErrors?.[selected.clip.clipId]
              }
            />
            {p.mode === "fixture" && (
              <small>
                Los eventos son simulados. Estás escuchando el clip original.
              </small>
            )}
          </Modal>
        )}
      </div>
    </>
  );
}
type Cut = Edl["acts"][number][number];
function Director({
  p,
  drafting,
  setDrafting,
  listening,
  voiceOrigin,
}: {
  voiceOrigin?: string;
  listening?: ListeningSuggestion;
  p: Project;
  drafting: boolean;
  setDrafting: (dirty: boolean) => void;
}) {
  const { busy, submit, error } = useCommand();
  const [chosen, choose] = useState<Cut>(),
    [image, show] = useState("");
  const clips = p.catalog!.clips,
    acts = p.edl!.acts;
  const base = () => ({
    projectId: p.id,
    commandId: crypto.randomUUID(),
    expectedRevision: p.revision,
  });
  const save = async (
    cut: Cut,
    change: Extract<Command, { action: "edit" }>["change"],
  ) => {
    if (await submit({ ...base(), action: "edit", cutId: cut.cutId, change }))
      choose(undefined);
  };
  const reorder = (i: number, delta: number) => {
    const ordered = clean(p.edl!).flat();
    const [moved] = ordered.splice(i, 1);
    ordered.splice(i + delta, 0, moved);
    submit({
      ...base(),
      action: "save",
      draft: { acts: acts.map((a) => ordered.splice(0, a.length)) },
    });
  };
  return (
    <>
      <div className="row actions">
        <h2>Tres actos · {(p.edl!.durationFrames / 30).toFixed(1)} s</h2>
        <div
          className="actions"
          role="status"
          aria-label="Película exportada"
          aria-atomic="true"
        >
          {p.output && (
            <>
              <small>{exportStatus(p, drafting)}</small>
              <a className="btn primary" href={url(p, "preview")}>
                <Play aria-hidden="true" /> Ver versión {p.output.revision}
              </a>
            </>
          )}
        </div>
      </div>
      <Workbench
        p={p}
        disabled={busy || pending(p)}
        dirty={setDrafting}
        voiceOrigin={voiceOrigin}
        listening={listening}
        save={({ acts, finish, keptMoment, closingReview }) => {
          const key = recoveryKey(p);
          const unchanged = sameMoment(keptMoment, p.edl!.keptMoment);
          let checkpoint: string | null = null;
          try {
            checkpoint = sessionStorage.getItem(key);
          } catch {}
          submit(
            {
              ...base(),
              action: "save",
              ...(closingReview && { closingReview }),
              expectedCatalogHash: p.edl!.catalogHash,
              ...(unchanged
                ? {}
                : keptMoment?.answer
                  ? { keepAnswer: keptMoment }
                  : {
                      keepShot: keptMoment
                        ? momentAt(acts.flat(), keptMoment) + 1
                        : null,
                    }),
              draft: { acts },
              finish,
            },
            () => {
              // A later edit, even while saving, belongs to a new draft.
              try {
                if (checkpoint && sessionStorage.getItem(key) === checkpoint)
                  sessionStorage.removeItem(key);
              } catch {}
            },
          );
        }}
      />
      {p.qa?.checks.some((x) => x.status === "review") && (
        <small>
          Revisa los fotogramas con borde naranja. Pueden estar borrosos o tener
          pocos detalles.
        </small>
      )}
      {error && !chosen && <p role="alert">{error}</p>}
      {!drafting &&
        acts.map((a, i) => (
          <section key={i} className="act">
            <h3>
              0{i + 1} · {["Apertura", "Desarrollo", "Cierre"][i]}
            </h3>
            {a.map((x) => {
              const n = acts.flat().indexOf(x),
                clip = clips.find((c) => c.clipId === x.clipId)!;
              const warning = p.qa?.checks.find(
                (check) => check.cutId === x.cutId && check.status === "review",
              );
              const adjustment = p.changes?.find(
                (change) => change.cutId === x.cutId,
              );
              const stills =
                p.qa?.checks
                  .filter((y) => y.cutId === x.cutId)
                  .map((y) => y.stillId) ?? clip.keyframeIds;
              return (
                <div
                  className="cut"
                  data-format={p.format}
                  id={"cut-" + x.cutId}
                  key={x.cutId}
                >
                  <div className="frames">
                    {stills.map((id) => (
                      <button
                        key={id}
                        title={
                          p.qa?.checks.find((c) => c.stillId === id)?.reason
                        }
                        data-review={
                          p.qa?.checks.find((c) => c.stillId === id)?.status
                        }
                        aria-label="Ampliar fotograma"
                        onClick={() => show(media(p, id))}
                      >
                        <img src={media(p, id)} alt="" />
                      </button>
                    ))}
                  </div>
                  <div>
                    <strong>{clip.description}</strong>
                    {clip.photo && <small>Fotografía</small>}
                    {clip.moments
                      ?.filter(
                        (m) => m.inFrame >= x.inFrame && m.inFrame < x.outFrame,
                      )
                      .map((m, index) => (
                        <small key={index}>
                          {m.kind} · {(m.inFrame / 30).toFixed(2)} s
                        </small>
                      ))}
                    {p.qa?.adjustment?.cutId === x.cutId && (
                      <small>
                        Encuadre ajustado · {p.qa.adjustment.beforeIn} →{" "}
                        {p.qa.adjustment.afterIn} f
                      </small>
                    )}
                    {warning && <small>Revisar · {warning.reason}</small>}
                    {p.musicId !== archivalSilence && adjustment?.reason && (
                      <small>{adjustment.reason}</small>
                    )}
                    <small>
                      {(x.inFrame / 30).toFixed(2)} –{" "}
                      {(x.outFrame / 30).toFixed(2)} s
                    </small>
                  </div>
                  <div className="actions">
                    <button
                      disabled={busy || n === 0}
                      className="icon"
                      aria-label="Subir"
                      onClick={() => reorder(n, -1)}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      disabled={busy || n === acts.flat().length - 1}
                      className="icon"
                      aria-label="Bajar"
                      onClick={() => reorder(n, 1)}
                    >
                      <ArrowDown />
                    </button>
                    <button
                      disabled={!clip.hasAudio || busy}
                      onClick={() =>
                        save(x, { op: "audio", keep: !x.keepOriginalAudio })
                      }
                    >
                      {x.keepOriginalAudio || x.closingSound ? (
                        <Volume2 />
                      ) : (
                        <VolumeX />
                      )}
                      {x.closingSound
                        ? "Continúa la grabación"
                        : !clip.hasAudio
                          ? "Sin audio"
                          : x.keepOriginalAudio
                            ? "Quitar audio"
                            : "Mantener audio"}
                    </button>
                    <button onClick={() => choose(x)}>
                      <Scissors /> Editar corte
                    </button>
                  </div>
                </div>
              );
            })}
          </section>
        ))}
      {image && (
        <Modal label="Fotograma" close={() => show("")}>
          <img src={image} alt="Fotograma" />
        </Modal>
      )}
      {chosen && (
        <Modal label="Editar corte" close={() => choose(undefined)}>
          <h2>Editar corte</h2>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const instruction = String(
                new FormData(e.currentTarget).get("instruction") || "",
              ).trim();
              if (
                instruction &&
                (await submit({
                  ...base(),
                  action: "scene",
                  cutId: chosen.cutId,
                  instruction,
                }))
              )
                choose(undefined);
            }}
          >
            <label>
              Probar otra escena
              <input
                data-first-focus
                name="instruction"
                maxLength={240}
                required
                placeholder="Otra toma con más movimiento"
              />
            </label>
            <small>
              {p.musicId === archivalSilence
                ? "Local · Prueba «más calma», «otra toma» o «más movimiento»."
                : "Local · Prueba «más calma», «otra toma» o «sin audio». Si hay eventos analizados, prueba «busca una risa» o «un abrazo»."}
            </small>
            <button disabled={busy || pending(p)}>Proponer cambio</button>
          </form>
          <CutForm cut={chosen} clips={clips} save={save} busy={busy} />
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </>
  );
}
function CutForm({
  cut,
  clips,
  save,
  busy,
}: {
  cut: Cut;
  clips: Catalog["clips"];
  save: (x: Cut, c: Extract<Command, { action: "edit" }>["change"]) => void;
  busy: boolean;
}) {
  const f = useForm({
    defaultValues: { clip: cut.clipId, start: cut.inFrame, frames: 15 },
  });
  return (
    <>
      <f.Field name="frames">
        {(v) => (
          <label>
            Frames que quitar (30 por segundo)
            <input
              type="number"
              min="1"
              max={cut.outFrame - cut.inFrame - 15}
              value={v.state.value}
              onChange={(e) => v.handleChange(+e.target.value)}
            />
          </label>
        )}
      </f.Field>
      <button
        disabled={busy || cut.outFrame - cut.inFrame <= 15}
        onClick={() =>
          save(cut, { op: "shorten", frames: f.state.values.frames })
        }
      >
        Acortar
      </button>
      <f.Field name="clip">
        {(v) => (
          <label>
            Clip de reemplazo
            <select
              value={v.state.value}
              onChange={(e) => v.handleChange(e.target.value)}
            >
              {clips.map((c) => (
                <option value={c.clipId} key={c.clipId}>
                  {c.description} · {c.frames} frames
                </option>
              ))}
            </select>
          </label>
        )}
      </f.Field>
      <f.Field name="start">
        {(v) => (
          <label>
            Frame inicial
            <input
              type="number"
              min="0"
              value={v.state.value}
              onChange={(e) => v.handleChange(+e.target.value)}
            />
          </label>
        )}
      </f.Field>
      <button
        disabled={busy}
        className="primary"
        onClick={() =>
          save(cut, {
            op: "replace",
            clipId: f.state.values.clip,
            start: f.state.values.start,
          })
        }
      >
        Cambiar clip
      </button>
    </>
  );
}
