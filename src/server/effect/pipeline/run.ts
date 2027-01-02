import {
  checkSpace,
  firstFilmMix,
  WorkspaceSpaceError,
} from "../../media/space";
import { carried, checkCarriedSound } from "../../../closing-sound";
import { checkWind } from "../../../wind";
import { checkStill, motionPhotoNotice } from "../../media/motion-photo";
import { archivalSilence } from "../../../archival-silence";
import { digitalSilence } from "../../media/silence";
import { mixIdentity } from "../../render/identity";
import { detailLabel, voiceSilence, voiceRanges } from "../../../voice-note";
import { familyLocalNotice } from "../../../family-contribution";
import { isFamilyDirectory, stageFamilyOriginals } from "../../family/source";
import { selectionFiles } from "../../jobs/selection";
import { nextLocalCut, rememberOtherCut } from "../../editorial/other-cut";
import { suggestedScore } from "../../../dialogue";
import { localOtherCut, readyForAssembly } from "../../../assembly";
import { transcribe } from "../../media/transcribe";
import { phrase } from "../../../phrasing";
import { localVoices, channelHasSpeech } from "../../media/speech";
import { scoreFor } from "../../../scores";
import { writeScore } from "../../media/score";
import { pictureCuts } from "../../../cutaway";
import { deliveryInputs } from "../../media/delivery-inputs";
import { preparePhoto, photoMovie } from "../../media/photo";
import { formats } from "../../../schemas/formats";
import { publishRender } from "../../render/cache";
import { renameSync, existsSync, mkdirSync } from "node:fs";
import { join, extname } from "node:path";
import { randomUUID } from "node:crypto";
import { Effect, Schema as S } from "effect";
import { Catalog, Edl, QaReport, RenderPlan } from "../../../schemas/contracts";
import type { Project } from "../../../schemas/commands";
import {
  artifact,
  jobScratch,
  fromGoogle,
  limitedUseNotice,
  sourceDirectory,
  startReimportedEdit,
  sourceTrack,
  update,
} from "../../jobs/db";
import {
  MediaProbeLive,
  fingerprint,
  snapshotOriginal,
  WorkspaceStorageLive,
} from "../../media/ingest";
import {
  MediaProbe,
  IngestError,
  RenderEngine,
  WorkspaceStorage,
} from "../services";
import { AiService } from "../services";
import { AiServiceLive } from "../services/ai";
import { fit, snapToBeat } from "../../editorial/direct";
import { analyze } from "../../media/rhythm";
import { limits } from "../services/config";
import { indexClips } from "./index-clips";
import { assess, visualMethod } from "../../media/visual";
import { ff, probe } from "../../media/process";
import { discoverStories } from "../../editorial/discovery";
import { storyDraft, protectSound } from "../../editorial/story";
import { compile, validate, hash, withMoment } from "../../editorial/bounds";
import { withEngine } from "../../render/bloodshot";
import { verify, canDeliverRecording } from "../../render/ffmpeg";

export async function processJob(p: Project, stop = new AbortController()) {
  const start = Date.now();
  p.run.started = start;
  let previous = start;
  p.timings = {};
  p.usage ??= [];
  function measure() {
    const t = Date.now();
    p.timings![p.run.stage] = (p.timings![p.run.stage] ?? 0) + t - previous;
    previous = t;
  }
  function checkDuration(
    clips: readonly { frames: number }[],
    targetFrames: number,
  ) {
    const available = clips.reduce((n, c) => n + c.frames, 0);
    if (available < targetFrames) {
      p.run.availableFrames = available;
      throw Error(
        "Solo hay " +
          (available / 30).toFixed(1) +
          " s de vídeo. Reduce la duración.",
      );
    }
  }
  const stage = (name: string, progress: number, checkpoint = false) => {
    measure();
    p.run.stage = name;
    p.run.progress = progress;
    p.run.frameProgress = undefined;
    if (!update(p, undefined, checkpoint)) stop.abort();
    stop.signal.throwIfAborted();
  };
  const timer = setInterval(() => {
    if (!update(p)) stop.abort();
  }, 800);
  const work = Effect.gen(function* () {
    const archival = p.musicId === archivalSilence;
    if (
      archival &&
      (!p.localOnly ||
        p.mode !== "manual" ||
        p.consent ||
        p.limitedUse ||
        p.protectVoices ||
        p.interpretDialogue ||
        p.voiceNote)
    )
      throw Error(
        "El silencio de archivo requiere un proyecto manual sin análisis de voz.",
      );
    const operation = p.run.operation;
    if (operation === "direct" && localOtherCut(p)) {
      if (!p.catalog) throw Error("Falta el catálogo del montaje.");
      if (Object.keys(p.indexErrors ?? {}).length)
        throw Error("Completa el análisis de los clips antes de dirigir.");
      validate(S.decodeUnknownSync(Edl)(p.edl), p.catalog);
      stage("Buscando otro montaje", 43);
      const candidate = nextLocalCut(p);
      if (candidate) {
        p.proposal = candidate;
        p.proposalId = randomUUID();
        p.proposalSource = "director";
        p.proposalChanges = undefined;
      }
      return;
    }
    const { path: tmp } = yield* Effect.acquireRelease(
      Effect.sync(() => jobScratch(p)),
      (scratch) => Effect.sync(() => scratch.release()),
    );
    mkdirSync(artifact(p, ""), { recursive: true });
    const minimumMix = firstFilmMix(p);
    if (!p.catalog && minimumMix) {
      stage("Comprobando espacio", 1);
      yield* Effect.promise(() => checkSpace(tmp, minimumMix, "mix"));
    }
    const mood = scoreFor(p.musicId);
    const length = p.edl?.durationFrames ?? p.targetFrames;
    const scratchScore = join(tmp, "score.wav");
    let music = scratchScore;
    let tempo = p.tempo;
    const saved = p.grid?.musicHash;
    const privateBed = archival || p.musicId === voiceSilence;
    const pinned =
      saved && /^[a-f0-9]{64}\.(mp3|wav)$/.test(saved)
        ? artifact(p, saved)
        : undefined;
    const extendSilence = archival && saved && length > (p.musicFrames ?? 0);
    if (privateBed && saved && (!pinned || !existsSync(pinned)))
      throw Error(
        "Falta la pista silenciosa de esta edición. Recupera una copia del proyecto.",
      );
    if (
      extendSilence &&
      ((yield* Effect.promise((s) => fingerprint(pinned!, s))) + ".wav" !==
        saved ||
        !digitalSilence(pinned!, p.musicFrames ?? 0))
    )
      throw Error(
        "La pista silenciosa guardada cambió. Recupera una copia del proyecto.",
      );
    if (privateBed && (!saved || extendSilence)) {
      // The render contract requires a bed. Real digital silence also keeps
      // music-pause envelopes and later mix edits free of unexpected sound.
      yield* Effect.promise((s) =>
        ff(
          [
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=48000:cl=stereo",
            "-t",
            String(((archival ? length : p.targetFrames) / 30).toFixed(8)),
            "-c:a",
            "pcm_s16le",
            music,
          ],
          s,
        ),
      );
    } else if (mood) {
      if (
        saved &&
        /^[a-f0-9]{64}\.wav$/.test(saved) &&
        p.musicFrames === length &&
        existsSync(artifact(p, saved)) &&
        (yield* Effect.promise((s) => fingerprint(artifact(p, saved), s))) +
          ".wav" ===
          saved
      ) {
        music = artifact(p, saved);
      } else {
        stage("Componiendo música", 3);
        const bpm = yield* Effect.promise((s) =>
          writeScore(mood, length, music, s),
        );
        tempo = { bpm, first: 0 };
      }
    } else {
      // Once indexed, the revision refers to a particular recording. Replacing
      // the import with a file of the same name must not change the mix.
      music = pinned && existsSync(pinned) ? pinned : sourceTrack(p.musicId)!;
    }
    const musicHash = yield* Effect.promise((s) => fingerprint(music, s));
    let musicId = musicHash + extname(music).toLowerCase();
    if (!mood && !extendSilence && saved && saved !== musicId)
      throw Error(
        archival
          ? "La pista silenciosa guardada cambió. Recupera una copia del proyecto."
          : "La pista guardada cambió. Restaura el original o elige otra pista para una versión nueva.",
      );
    if (music === scratchScore) {
      // Finished private scores are already on the project volume.
      renameSync(music, artifact(p, musicId));
    } else if (music !== artifact(p, musicId)) {
      const staged = join(tmp, musicId);
      yield* Effect.promise((s) =>
        snapshotOriginal(music, staged, musicHash, s, "score"),
      );
      renameSync(staged, artifact(p, musicId));
    }
    const track = yield* Effect.promise((s) => probe(artifact(p, musicId), s));
    if (!track.audio || !Number.isFinite(track.seconds))
      throw Error("Pista incompatible.");
    p.musicFrames = Math.round(track.seconds * 30);
    if (!p.edl && p.targetFrames > p.musicFrames)
      throw Error(
        "La pista solo tiene " +
          (p.musicFrames / 30).toFixed(1) +
          " s. Reduce la duración.",
      );
    const automatic =
      !p.localOnly && (p.mode === "fixture" || p.mode === "automatic");
    const localAssembly = operation === "localAssembly";
    if (localAssembly && (!p.catalog || (!p.edl && !readyForAssembly(p))))
      throw Error("El catálogo guardado no está listo para montar en local.");
    if (archival) {
      if (!digitalSilence(artifact(p, musicId), p.musicFrames))
        throw Error("No se pudo comprobar el silencio de la pista guardada.");
      p.grid = {
        musicHash: musicId,
        method: "none",
        confidence: null,
        beats: [],
        onsets: [],
      };
    } else if (!p.grid || p.grid.musicHash !== musicId) {
      p.grid = yield* Effect.promise((s) =>
        analyze(
          artifact(p, musicId),
          musicId,
          tmp,
          mood ? length : p.targetFrames,
          s,
          tempo,
        ),
      );
    }
    const retryIndex =
      !!p.catalog &&
      !!Object.keys(p.indexErrors ?? {}).length &&
      (operation === "retryClip" || operation === "retryIndex");
    const replacingIngest =
      (!!p.archive || archival) &&
      operation === "ingest" &&
      !!p.catalog &&
      p.edl?.revision === p.revision;
    // The owner already stripped provider fields in the transaction. Reuse
    // the same prepared media even after a cancellation or lost lease.
    const preparedLocal =
      p.localOnly && p.catalog && !p.edl && operation !== "index";
    const willIndex =
      replacingIngest ||
      !p.catalog ||
      operation === "index" ||
      retryIndex ||
      preparedLocal;
    if ((mood || archival) && p.edl && !willIndex)
      p.edl = { ...p.edl, beatsHash: hash(p.grid) };
    const dir =
      willIndex && !retryIndex && !preparedLocal
        ? sourceDirectory(p)
        : undefined;
    if (dir && isFamilyDirectory(dir) && !p.familyLocal)
      throw Error(familyLocalNotice);
    if (dir) p.fromGooglePhotos = !!p.fromGooglePhotos || fromGoogle(dir);
    if (
      automatic &&
      p.mode === "automatic" &&
      !localAssembly &&
      !p.limitedUse &&
      (willIndex || !p.edl || (operation === "direct" && !p.edl.keptMoment)) &&
      (p.fromGooglePhotos ?? fromGoogle(sourceDirectory(p)))
    )
      throw Error(limitedUseNotice);
    if (willIndex) {
      let audition: string | undefined;
      let clips: Catalog["clips"][number][] = [];
      let receipts = p.editingDigests;
      let evidence: Project["evidence"] = {};
      let selectionSummary: Project["selectionSummary"] = p.selectionSummary;
      let excludedFiles = p.excluded;
      const retained = new Set<string>();
      if (!dir) {
        clips = [...p.catalog!.clips];
        evidence = p.evidence ?? {};
      } else {
        selectionSummary = undefined;
        stage("Preparando clips", 5);
        let files = selectionFiles(dir, p.photos, p);
        // Family receipts pin their originals before the worker starts decoding.
        const mediaDir = p.familyLocal
          ? stageFamilyOriginals(dir, tmp, files, stop.signal)
          : dir;
        if (p.archive && p.catalog) {
          // Originals in a recovery are named by digest, not album order.
          // Preserve the verified catalog, speech windows and private captions
          // for unchanged sources. Only new material needs to be normalized.
          const names = new Map(
            files.map((name) => [name.split(".")[0], name]),
          );
          const originalHashes =
            p.archive.originalHashes && new Set(p.archive.originalHashes);
          // A copy may include sources that appeared only in past revisions.
          // Retain them for history without adding them to today's selection.
          const included = new Set(
            files.filter((name) => originalHashes?.has(name.split(".")[0])),
          );
          for (const c of p.catalog.clips) {
            if (originalHashes && !originalHashes.has(c.sourceHash)) continue;
            const name = names.get(c.sourceHash);
            if (
              !name ||
              (yield* Effect.promise((signal) =>
                fingerprint(join(mediaDir, name), signal),
              )) !== c.sourceHash
            )
              throw Error(
                "Cambió un archivo recuperado. El montaje anterior sigue disponible.",
              );
            if (
              archival &&
              (yield* Effect.promise((signal) =>
                probe(join(mediaDir, name), signal),
              )).hasAudioStream
            )
              throw Error(
                "El original recuperado contiene una pista de audio. Elige una copia con fotos y vídeos sin pista de audio.",
              );
            if (archival && c.photo)
              yield* Effect.promise((signal) =>
                checkStill(join(mediaDir, name), signal),
              );
            retained.add(c.clipId);
            included.add(name);
            clips.push(c);
            if (p.evidence?.[c.clipId])
              evidence[c.clipId] = p.evidence[c.clipId];
          }
          // A renamed second copy can have the same fingerprint. Skip it
          // before ingest can overwrite a verified editing master or its
          // speech evidence. Restores intentionally contain no ingest cache.
          const incoming: string[] = [];
          const known =
            originalHashes ?? new Set(clips.map((c) => c.sourceHash));
          for (const name of files) {
            if (included.has(name)) continue;
            const digest = yield* Effect.promise((signal) =>
              fingerprint(join(mediaDir, name), signal),
            );
            if (!known.has(digest)) incoming.push(name);
          }
          files = incoming;
        }
        excludedFiles = [];
        let done = 0;
        p.run.totalClips = files.length;
        p.run.completedClips = 0;
        const assets = yield* Effect.gen(function* () {
          const probeService = yield* MediaProbe;
          return yield* Effect.forEach(
            files,
            (name) =>
              probeService.ingest(name).pipe(
                Effect.catchTag("IngestError", (e) => {
                  if (archival) {
                    const label = name
                      .replace(/[\p{Cc}\p{Cf}\\/]/gu, " ")
                      .slice(0, 45);
                    if (e.reason === motionPhotoNotice)
                      return Effect.fail(
                        new IngestError({
                          reason: "«" + label + "» · " + motionPhotoNotice,
                        }),
                      );
                    const reason =
                      e.reason === "Contiene una pista de audio."
                        ? " tiene una pista de audio."
                        : " no se pudo comprobar.";
                    return Effect.fail(
                      new IngestError({
                        reason:
                          "«" +
                          label +
                          "»" +
                          reason +
                          " Elige solo fotos y vídeos sin pista de audio o crea un proyecto con música.",
                      }),
                    );
                  }
                  excludedFiles.push(name + " · " + e.reason);
                  return Effect.succeed(null);
                }),
                Effect.tap(() =>
                  Effect.sync(() => {
                    p.run.completedClips = ++done;
                    stage(
                      "Preparando clips",
                      5 + Math.round((30 * done) / files.length),
                    );
                  }),
                ),
              ),
            { concurrency: limits.media },
          );
        }).pipe(Effect.provide(MediaProbeLive(p, mediaDir, tmp)));
        for (const a of assets)
          if (a)
            evidence[a.clipId] = {
              sampling: visualMethod,
              encoder: a.encoder,
              transfer: a.transfer,
              vertical: a.vertical,
              audioStream: a.audioStream,
              levels: a.levels,
              sampleFrames: a.sampleFrames ?? [],
              audioOffsetSamples: a.audioOffsetSamples ?? 0,
              provider: "local",
            };
        audition = assets.find((a) => a?.auditionDigest)?.auditionDigest;
        receipts = { ...p.editingDigests };
        for (const a of assets)
          if (a?.editingDigest) receipts[a.clipId] = a.editingDigest;
        const knownClips = new Set(retained);
        const savedClips = p.localOnly
          ? new Map(p.catalog?.clips.map((clip) => [clip.clipId, clip]))
          : undefined;
        const added = assets.flatMap((a, i) => {
          if (!a || knownClips.has(a.clipId)) return [];
          knownClips.add(a.clipId);
          const saved = savedClips?.get(a.clipId);
          const pin = p.localOnly ? p.refreshAudio?.[a.sourceHash] : undefined;
          const reservedVoice =
            saved?.reservedVoice ??
            (pin?.clipId === a.clipId &&
            (pin.audioStream === undefined || pin.audioStream === a.audioStream)
              ? pin.reservedVoice
              : undefined);
          return [
            {
              motion: a.motion,
              focusFrame: a.focusFrame,
              signature: a.signature,
              ...(a.photoRgb ? { photoRgb: a.photoRgb } : {}),
              photo: a.photo,
              clipId: a.clipId,
              sourceHash: a.sourceHash,
              frames: a.frames,
              hasAudio: !!a.wavId,
              proxyId: a.proxyId,
              keyframeIds: a.keyframeIds,
              description: p.voiceNote
                ? a.photo
                  ? p.voiceNote.detail?.sourceHash === a.sourceHash
                    ? detailLabel(p.voiceNote.detail)
                    : "Fotografía " + i
                  : "Grabación con el álbum completo"
                : automatic || (p.localOnly && !archival)
                  ? (saved?.description ?? "Clip " + (i + 1))
                  : files[i],
              transcript: null,
              ...(reservedVoice?.length ? { reservedVoice } : {}),
              voice: null,
              laughter: null,
              emotionScore: null,
              visualQuality: null,
            },
          ];
        });
        clips.push(...added);
        // A recovered project can retain masters outside this batch. Its
        // directory, a narration and a credited contribution have other rules.
        if (!p.archive && !p.familyLocal && !p.voiceNote) {
          const excluded = assets.filter((a) => !a).length;
          selectionSummary = {
            files: files.length,
            distinct: added.length,
            duplicates: files.length - added.length - excluded,
            excluded,
          };
        }
        // Before the first edit the owner needs attempted counts even on
        // a short selection. Keep a published catalog and its counts together.
        if (!p.catalog) {
          p.selectionSummary = selectionSummary;
          p.excluded = excludedFiles;
        }
        p.run.completedClips = p.run.totalClips = undefined;
        if (!clips.length)
          throw Error("No hay clips utilizables de al menos 1,5 s.");
      }
      const candidateCatalog = () =>
        S.decodeUnknownSync(Catalog)({
          version: 1,
          projectId: p.id,
          fps: 30,
          targetFrames: p.targetFrames,
          clips,
        });
      // Reject a missing source, cutaway or protected passage before any
      // provider request. Revalidate the completed catalog before publication.
      // An ambient continuation needs the local scan below. A freshly
      // indexed recording has no speech evidence until Silero finishes.
      if (
        dir &&
        p.edl &&
        !replacingIngest &&
        (automatic || !carried(p.edl.acts.flat()))
      ) {
        const candidate = candidateCatalog();
        validate({ ...p.edl, catalogHash: hash(candidate) }, candidate);
      }
      if (p.protectVoices && !automatic) {
        p.transcriptionWarnings = 0;
        const recorded = clips.filter(
          (c) => c.hasAudio && !retained.has(c.clipId),
        );
        for (const [i, clip] of recorded.entries()) {
          stage(
            "Escuchando las voces · " + (i + 1) + "/" + recorded.length,
            36 + Math.round((6 * i) / recorded.length),
          );
          const voice = yield* Effect.promise((s) =>
            localVoices(p, clip, tmp, s),
          );
          const scanned = { ...clip, voice };
          if (evidence[clip.clipId])
            evidence[clip.clipId].audioModel = "Silero VAD v6 · local";
          if (p.interpretDialogue && voice?.length) {
            stage(
              (p.speechLanguage === "en"
                ? "Transcribiendo en inglés · "
                : "Transcribiendo en español · ") +
                (i + 1) +
                "/" +
                recorded.length,
              p.run.progress,
            );
            const result = yield* Effect.promise((s) =>
              transcribe(
                artifact(p, clip.clipId + ".wav"),
                scanned,
                tmp,
                s,
                p.speechLanguage,
              ),
            );
            if ("lines" in result) {
              scanned.transcript = result.lines;
              if (result.reservedVoice)
                scanned.reservedVoice = [
                  ...(scanned.reservedVoice ?? []),
                  ...result.reservedVoice,
                ];
              evidence[clip.clipId].audioModel =
                "Silero VAD v6 + Whisper · local";
            } else {
              evidence[clip.clipId].localTranscriptionIssue = result.issue;
              p.transcriptionWarnings++;
            }
          }
          clips[clips.indexOf(clip)] = scanned;
        }
      }
      let errors: Record<string, string> = {};
      if (automatic) {
        // Byte-identical selections contribute just one clip to the edit.
        // Check new selections before paid analysis. A retry of a saved
        // partial index must be able to clear its errors before shortening.
        if (dir && !p.edl) checkDuration(clips, p.targetFrames);
        const result = yield* indexClips(
          { ...p, evidence },
          clips,
          retryIndex,
          (done, total) => {
            p.run.completedClips = done;
            p.run.totalClips = total;
            stage(
              "Indexando clips",
              36 + Math.round((6 * done) / Math.max(1, total)),
            );
          },
        );
        clips = result.clips;
        errors = result.errors;
        evidence = result.evidence;
      }
      if (archival && clips.some((c) => c.hasAudio))
        throw Error(
          "El catálogo contiene una grabación con audio. Revisa la selección de originales.",
        );
      if (archival && replacingIngest) checkDuration(clips, p.targetFrames);
      const next = candidateCatalog();
      // The first catalog can outlive the worker, even when its footage is
      // shorter than requested. Persist the receipt with that exact catalog.
      // An existing edit may keep its binding but must never acquire another.
      const only = next.clips.length === 1 ? next.clips[0] : undefined;
      let fieldRecording: string | undefined;
      if (only?.hasAudio && !only.photo && p.protectVoices && !automatic) {
        if (!p.edl && p.discover)
          fieldRecording = dir ? audition : p.fieldRecording;
        else if (
          p.chosenStory === "ambience" &&
          only.sourceHash === p.catalog?.clips[0]?.sourceHash &&
          only.clipId === p.catalog?.clips[0]?.clipId
        )
          fieldRecording = p.fieldRecording;
      }
      if (p.edl && !replacingIngest) {
        const edl = { ...p.edl, catalogHash: hash(next) };
        checkWind({ ...p, catalog: next, evidence, fieldRecording }, edl);
        validate(edl, next);
        checkCarriedSound(
          {
            ...p,
            catalog: next,
            evidence,
            editingDigests: receipts,
            indexErrors: errors,
          },
          edl,
        );
        p.edl = edl;
        p.proposal = undefined;
      }
      if ((mood || archival) && p.edl)
        p.edl = { ...p.edl, beatsHash: hash(p.grid) };
      p.catalog = next;
      p.fieldRecording = fieldRecording;
      p.editingDigests = receipts;
      if (!p.localOnly) p.refreshAudio = undefined;
      p.excluded = excludedFiles;
      p.selectionSummary = selectionSummary;
      p.evidence = evidence;
      p.indexErrors = errors;
      if (replacingIngest) {
        if (!startReimportedEdit(p)) {
          stop.abort();
          return;
        }
        stage("Fuentes comprobadas", 42);
      }
      p.run.completedClips = p.run.totalClips = undefined;
      const failed = Object.keys(errors).length;
      if (failed)
        throw Error(
          "Análisis pendiente en " +
            failed +
            " de " +
            clips.length +
            (p.edl ? " clips. Reintenta desde Clips." : " clips."),
        );
      if (p.edl && (operation === "index" || retryIndex)) return;
    }
    const cat = S.decodeUnknownSync(Catalog)(p.catalog);
    if (archival && cat.clips.some((c) => c.hasAudio))
      throw Error(
        "El catálogo contiene una grabación con audio. Revisa la selección de originales.",
      );
    if (!p.edl && p.voiceNote) {
      const clip = cat.clips.find((c) => !c.photo && c.hasAudio);
      const detail = p.voiceNote.detail;
      const insert =
        detail &&
        cat.clips.find(
          (c) => c.photo && !c.hasAudio && c.sourceHash === detail.sourceHash,
        );
      if (
        !clip ||
        clip.frames !== p.targetFrames ||
        (detail && !insert) ||
        cat.clips.length !== p.voiceNote.photos + (detail ? 2 : 1)
      )
        throw Error(
          "No se pudo preparar la grabación completa con todas sus fotos.",
        );
      const cuts = voiceRanges(
        clip.frames,
        p.voiceNote.photos,
        p.voiceNote.cuts,
      ).map((range, i) => ({
        ...range,
        ...(insert &&
          i + 1 === detail?.photo && { cutawayPhotoId: insert.clipId }),
        clipId: clip.clipId,
        muteMusic: true,
        keepOriginalAudio: true,
      }));
      p.edl = {
        ...compile(
          { acts: [[cuts[0]], cuts.slice(1, -1), [cuts.at(-1)!]] },
          cat,
          p.revision,
        ),
        beatsHash: hash(p.grid),
      };
    }
    if (!p.edl || operation === "direct") {
      if (Object.keys(p.indexErrors ?? {}).length)
        throw Error("Completa el análisis de los clips antes de dirigir.");
      checkDuration(cat.clips, cat.targetFrames);
      if (p.discover && !p.edl && !automatic) {
        stage("Buscando historias", 43, true);
        const stories = discoverStories(
          cat,
          p.grid,
          p.revision,
          !!p.protectVoices,
          p.mode === "manual" && !p.voiceNote && !archival
            ? p.evidence
            : undefined,
        );
        const recording = stories.find((s) => s.kind === "ambience");
        const excerpt = recording?.soundExcerpt;
        let ready = true;
        if (recording && excerpt) {
          stage("Comprobando el sonido original", 43);
          const wav = artifact(p, excerpt.clipId + ".wav");
          ready = yield* Effect.promise(
            async (s) =>
              !(await channelHasSpeech(wav, excerpt, tmp, s)) &&
              (await canDeliverRecording(p, tmp, recording.edl, musicId, s)),
          );
        }
        // Keep an option only for the exact microphone and picture
        // checked together above. A new import must earn its own receipt.
        if (!ready || !recording) p.fieldRecording = undefined;
        p.stories = ready
          ? stories
          : discoverStories(cat, p.grid, p.revision, false);
        return;
      }
      const proposal = operation === "direct" && !!p.edl;
      stage(
        localAssembly ? "Montando en local" : "Planificando tres actos",
        43,
        true,
      );
      let grid = p.grid;
      const draft =
        automatic && !localAssembly
          ? yield* Effect.gen(function* () {
              return yield* (yield* AiService).direct(cat, grid);
            }).pipe(Effect.provide(AiServiceLive(p)))
          : storyDraft(cat, p.style, p.protectVoices);
      const raw = fit(draft, cat, proposal ? p.revision + 1 : p.revision);
      const assembly = automatic ? protectSound(raw, cat) : raw;
      const framed = p.protectVoices
        ? validate(
            S.decodeUnknownSync(Edl)({
              ...assembly,
              acts: phrase(
                assembly.acts.map((a) => [...a]),
                cat,
              ),
            }),
            cat,
          )
        : assembly;
      // Adapt only a new assembly, after the audible exchanges are known.
      // A later edit or an explicit music choice is never overwritten.
      const choice =
        !p.edl && mood && p.adaptScore
          ? suggestedScore(
              framed.acts.map((a) => [...a]),
              cat,
            )
          : undefined;
      if (choice && choice !== p.musicId) {
        stage("Acompañando la conversación", 43);
        const dest = join(tmp, "dialogue.wav");
        const bpm = yield* Effect.promise((s) =>
          writeScore(scoreFor(choice)!, length, dest, s),
        );
        musicId = (yield* Effect.promise((s) => fingerprint(dest, s))) + ".wav";
        renameSync(dest, artifact(p, musicId));
        grid = yield* Effect.promise((s) =>
          analyze(artifact(p, musicId), musicId, tmp, length, s, {
            bpm,
            first: 0,
          }),
        );
        p.grid = grid;
        p.musicId = choice;
      }
      const adjusted = snapToBeat(
        withMoment(framed, cat, p.edl?.keptMoment),
        grid,
        cat,
      );
      if (proposal) {
        if (!rememberOtherCut(p, adjusted.edl)) {
          p.run.otherCutNotice = "repeated";
          return;
        }
        p.proposal = adjusted.edl;
        p.proposalId = randomUUID();
        p.proposalSource = "director";
        p.proposalChanges = adjusted.changes;
        return;
      }
      p.edl = adjusted.edl;
      p.localAssembly = localAssembly || undefined;
      p.changes = adjusted.changes;
    }
    if (operation === "music" && !p.finish?.reduceWind) {
      const changed = snapToBeat(p.edl, p.grid, cat);
      p.edl = changed.edl;
      p.changes = changed.changes;
    }
    const edl = validate(S.decodeUnknownSync(Edl)(p.edl), cat);
    if (edl.durationFrames > p.musicFrames)
      throw Error(
        "La música dura " +
          (p.musicFrames / 30).toFixed(1) +
          " s. Elige una duración menor.",
      );
    const used = new Set<string>();
    const inserts = new Set<string>();
    for (const cut of edl.acts.flat()) {
      used.add(cut.clipId);
      if (cut.cutawayPhotoId) inserts.add(cut.cutawayPhotoId);
    }
    const selected = cat.clips.filter(
      (c) => used.has(c.clipId) || inserts.has(c.clipId),
    );
    stage("Comprobando las tomas del montaje", 44);
    const media = yield* Effect.promise((signal) =>
      deliveryInputs(p, selected, musicId, signal),
    );
    const photos = selected.filter((c) => c.photo);
    const extended = new Set(
      photos
        .filter((c) =>
          edl.acts.some((a) =>
            a.some((cut) => cut.clipId === c.clipId && cut.outFrame > c.frames),
          ),
        )
        .map((c) => c.clipId),
    );
    const confirmPhotos: Array<() => unknown> = [];
    if (photos.length) {
      stage("Preparando fotos", 44);
      const prepared = yield* Effect.forEach(
        photos,
        (c) =>
          Effect.promise((s) =>
            preparePhoto(
              p,
              tmp,
              c.clipId,
              s,
              media.original(c),
              extended.has(c.clipId),
            ),
          ),
        { concurrency: limits.media },
      );
      for (const check of prepared) if (check) confirmPhotos.push(check);
    }
    function confirmInputs() {
      media.confirm();
      for (const check of confirmPhotos) check();
    }
    confirmInputs();
    stage("Revisando encuadres", 45, true);
    let plan = S.decodeUnknownSync(RenderPlan)({
      edl,
      musicId,
      ...(archival ? { archivalSilence: true } : {}),
      mixId: mixIdentity(p.musicId, musicId, edl.acts),
      width: formats[p.format ?? "wide"].width,
      height: formats[p.format ?? "wide"].height,
      sources: selected.map((x) => ({
        clipId: x.clipId,
        sourceId: photoMovie(x.clipId, extended.has(x.clipId)),
        ...(inserts.has(x.clipId) ? { photoFrames: x.frames } : {}),
      })),
    });
    let adjustment: QaReport["adjustment"];
    let attempted = false;
    const id = yield* withEngine(p, tmp, (engineName) =>
      Effect.gen(function* () {
        const engine = yield* RenderEngine;
        for (let pass = 0; pass <= 1; pass++) {
          let t = 0;
          const pictures = pictureCuts(plan.edl.acts.flat(), plan.sources);
          const samples = pictures.flatMap((cut) => {
            const n = cut.outFrame - cut.inFrame,
              start = t;
            t += n;
            return [start, start + Math.floor(n / 2), start + n - 1].map(
              (frame) => ({ cutId: cut.cutId, frame }),
            );
          });
          let checked = 0;
          const sample = ({ cutId, frame }: (typeof samples)[number]) =>
            Effect.gen(function* () {
              const stillId = yield* engine.still(plan, frame);
              const assessment = yield* Effect.promise((s) =>
                assess(p, stillId, s),
              );
              p.run.frameProgress = { done: ++checked, total: samples.length };
              p.run.progress = 45 + Math.floor((24 * checked) / samples.length);
              return {
                cutId,
                frame,
                stillId,
                ...assessment,
              };
            });
          // Validate each new Bloodshot document once before concurrent reads.
          const first = yield* sample(samples[0]);
          const checks = [
            first,
            ...(yield* Effect.forEach(samples.slice(1), sample, {
              concurrency: limits.media,
            })),
          ];
          p.qa = S.decodeUnknownSync(QaReport)({
            version: 1,
            revision: p.revision,
            engine: engineName,
            adjusted: !!adjustment,
            adjustment,
            checks,
            final: null,
          });
          // A manual change must never silently move a different cut.
          if (
            pass ||
            attempted ||
            !automatic ||
            ![
              "create",
              "firstDirection",
              "ingest",
              "retryClip",
              "retryIndex",
              "localAssembly",
              "accept",
              "shorterTarget",
            ].includes(operation ?? "create")
          )
            break;
          const issue = checks.find((x) => {
            if (x.status !== "review" || !x.reason.startsWith("Desenfoque"))
              return false;
            const cut = plan.edl.acts.flat().find((c) => c.cutId === x.cutId);
            const clip = cat.clips.find((c) => c.clipId === cut?.clipId);
            return (
              cut &&
              clip &&
              !cut.locked &&
              !cut.keepOriginalAudio &&
              !clip.moments?.length &&
              !clip.laughter?.length &&
              !clip.voice?.length &&
              !clip.transcript?.length &&
              (cut.inFrame >= 6 || cut.outFrame + 6 <= clip.frames)
            );
          });
          if (!issue) break;
          const candidate = structuredClone(plan.edl);
          const cut = candidate.acts
            .flat()
            .find((x) => x.cutId === issue.cutId);
          const clip = cat.clips.find((c) => c.clipId === cut?.clipId);
          if (!cut || !clip) break;
          attempted = true;
          const delta =
            cut.outFrame + 6 <= clip.frames ? 6 : cut.inFrame >= 6 ? -6 : 0;
          if (!delta) break;
          Object.assign(cut, {
            inFrame: cut.inFrame + delta,
            outFrame: cut.outFrame + delta,
          });
          try {
            validate(candidate, cat);
          } catch {
            break;
          }
          const pos = checks.findIndex((c) => c.cutId === issue.cutId);
          const shifted: typeof checks = [];
          for (const check of checks.slice(pos, pos + 3)) {
            const stillId = yield* engine.still(
              { ...plan, edl: candidate },
              check.frame,
            );
            shifted.push({
              ...check,
              stillId,
              ...(yield* Effect.promise((s) => assess(p, stillId, s))),
            });
          }
          if (
            shifted.filter((c) => c.status === "review").length >=
            checks.slice(pos, pos + 3).filter((c) => c.status === "review")
              .length
          )
            break;
          adjustment = {
            cutId: cut.cutId,
            beforeIn: cut.inFrame - delta,
            afterIn: cut.inFrame,
            warningsBefore: checks
              .slice(pos, pos + 3)
              .filter((x) => x.status === "review").length,
            warningsAfter: shifted.filter((x) => x.status === "review").length,
          };
          p.edl = candidate;
          plan = {
            ...plan,
            edl: candidate,
            mixId: mixIdentity(p.musicId, musicId, candidate.acts),
          };
        }

        if (operation === "qa") return null;
        stage("Exportando MP4", 70, true);
        return yield* engine.render(plan);
      }),
    );
    confirmInputs();
    if (!id) return;
    stage("Verificando salida", 92);
    const path = yield* Effect.gen(function* () {
      return yield* (yield* WorkspaceStorage).localFile(id);
    }).pipe(Effect.provide(WorkspaceStorageLive(p)));
    const final = yield* Effect.promise((s) =>
      verify(
        path,
        edl.durationFrames,
        s,
        { ...plan, checkMetadata: true },
        (done) => {
          p.run.frameProgress = { done, total: edl.durationFrames };
          p.run.progress = 92 + Math.floor((7 * done) / edl.durationFrames);
        },
      ),
    );
    p.qa = S.decodeUnknownSync(QaReport)({ ...p.qa, final });
    if (!final.passed)
      throw Error("La exportación no supera el control técnico.");
    if (!p.run.effective || !p.run.engineVersion)
      throw Error("Falta identificar el motor de exportación.");
    confirmInputs();
    publishRender(p, id, final.sha256);
    if (p.output && p.output.id !== id) {
      const old = p.output;
      p.history = [
        old,
        ...(p.history ?? []).filter((x) => x.id !== id && x.id !== old.id),
      ].slice(0, 5);
    }
    p.output = {
      id,
      frames: final.frames,
      revision: p.revision,
      receipt: {
        requested: p.engine ?? "ffmpeg",
        effective: p.run.effective,
        version: p.run.engineVersion,
        backend: p.run.backend,
        fallback: p.run.fallback,
        renderKey: p.run.renderKey,
        reuse: p.run.reuse,
        pictureReuse: p.run.pictureReuse,
        stillHits: p.run.stillHits,
        stillCount: p.run.stillCount,
        mixId: plan.mixId,
        elapsed: Date.now() - start,
        final,
      },
    };
  });
  try {
    await Effect.runPromise(Effect.scoped(work), { signal: stop.signal });
    measure();
    p.run.elapsed = Date.now() - start;
    p.run.stage = p.stories?.length ? "Elige una historia" : "Listo";
    p.run.progress = 100;
    p.run.frameProgress = undefined;
    update(p, "succeeded");
  } catch (e) {
    if (process.env.DEBUG_MEDIA) console.error(e);
    if (stop.signal.aborted) return;
    const reason =
      e instanceof Error && "reason" in e
        ? String(e.reason)
        : e instanceof Error
          ? e.message
          : "";
    if (e instanceof WorkspaceSpaceError) p.run.space = e.shortfall;
    p.run.error =
      reason.length < 180 && !reason.includes("/")
        ? reason
        : "No se pudo completar la etapa.";
    update(p, "failed");
  } finally {
    clearInterval(timer);
  }
}
