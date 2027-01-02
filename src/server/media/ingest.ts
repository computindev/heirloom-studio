import { checkSpace } from "./space";
import { privateTags } from "./metadata";
import {
  auditionDigest,
  editingDigest,
  editingFiles,
  changedRecording,
} from "./editing-files";
import { unchangedFile } from "./verified";
import { archivalSilence } from "../../archival-silence";
import { checkStill } from "./motion-photo";
import { envelope } from "./envelope";
import { visiblePhoto } from "./visible-photo";
import { indexPhoto } from "./photo";
import { formats } from "../../schemas/formats";
import { colorFilter, cpu, normalize, framing } from "./normalize";
import {
  constants,
  createReadStream,
  createWriteStream,
  existsSync,
  renameSync,
  readFileSync,
} from "node:fs";
import { copyFile, rm, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, extname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { Effect, Layer, Schema as S } from "effect";
import { artifact, atomic, inside, root } from "../jobs/db";
import type { Project } from "../../schemas/commands";
import {
  Asset,
  MediaProbe,
  IngestError,
  WorkspaceStorage,
  StorageError,
} from "../effect/services";
import { hash } from "../editorial/bounds";
import { representativeFrames, shotFeatures } from "./visual";
import { chooseAudio, ff, isStorageFailure, opusStart, probe } from "./process";

export async function fingerprint(file: string, signal?: AbortSignal) {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(file, { signal })) h.update(chunk);
  return h.digest("hex");
}

class OriginalReadError extends Error {}

export async function snapshotOriginal(
  path: string,
  destination: string,
  sourceHash: string,
  signal: AbortSignal,
  purpose: "original" | "score" = "original",
) {
  try {
    let copiedHash: string | undefined;
    // Clone where supported. A private streamed copy works on other volumes
    // and filesystems, and can be interrupted during a large transfer.
    try {
      await copyFile(
        path,
        destination,
        constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE_FORCE,
      );
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      if (
        !code ||
        !["ENOTSUP", "EOPNOTSUPP", "EXDEV", "ENOSYS", "EINVAL"].includes(code)
      )
        throw error;
      await checkSpace(dirname(destination), (await stat(path)).size, purpose);
      const digest = createHash("sha256");
      await pipeline(
        createReadStream(path),
        async function* (chunks: AsyncIterable<Buffer>) {
          for await (const chunk of chunks) {
            digest.update(chunk);
            yield chunk;
          }
        },
        createWriteStream(destination, { flags: "wx", mode: 0o600 }),
        { signal },
      );
      copiedHash = digest.digest("hex");
    }
    if ((copiedHash ?? (await fingerprint(destination, signal))) !== sourceHash)
      throw new OriginalReadError("El original cambió durante la preparación.");
  } catch (error) {
    if (error instanceof OriginalReadError || isStorageFailure(error))
      throw error;
    throw new OriginalReadError("No se pudo preparar una copia del original.", {
      cause: error,
    });
  }
}
export function WorkspaceStorageLive(p: Project) {
  const attempt = <A>(op: () => A) =>
    Effect.try({
      try: op,
      catch: () =>
        new StorageError({ reason: "Artefacto local no disponible." }),
    });
  const path = (id: string) => inside(root, artifact(p, id));
  return Layer.succeed(WorkspaceStorage)({
    readJson: (id) =>
      attempt(() => JSON.parse(readFileSync(path(id), "utf8")) as unknown),
    putJson: (value) =>
      attempt(() => {
        const id = hash(value) + ".json";
        atomic(artifact(p, id), value);
        return id;
      }),
    localFile: (id) => attempt(() => path(id)),
  });
}

export function MediaProbeLive(p: Project, dir: string, tmp: string) {
  // Within one run, identical originals share their decoder and artifacts.
  // Validate the path and fingerprint each copy before sharing a result.
  type Attempt = Promise<typeof Asset.Type>;
  const prepared = new Map<
    string,
    { latest?: Attempt; byExtension: Map<string, Attempt> }
  >();
  async function ingest(name: string, signal: AbortSignal) {
    const path = inside(dir, join(dir, name));
    const sourceHash = await fingerprint(path, signal);
    const photo = /\.(jpe?g|png|webp)$/i.test(name);
    const key = (photo ? "photo:" : "video:") + sourceHash;
    const copies = prepared.get(key) ?? {
      byExtension: new Map<string, Attempt>(),
      latest: undefined,
    };
    prepared.set(key, copies);
    const extension = extname(name).toLowerCase();
    let existing = copies.byExtension.get(extension);
    while (existing) {
      try {
        return await existing;
      } catch (error) {
        if (!(error instanceof OriginalReadError)) throw error;
        // A mutable path failed before decoding. A verified copy with the same
        // extension can still succeed. Keep actual decoder outcomes shared.
        if (copies.byExtension.get(extension) === existing)
          copies.byExtension.delete(extension);
        existing = copies.byExtension.get(extension);
      }
    }
    // FFmpeg's image2 decoder can reject the same bytes under a different
    // suffix. Serialize decoding and reuse the first successful asset.
    const decode = async () => {
      signal.throwIfAborted();
      const staged = join(tmp, hash(name) + "-source" + extension);
      try {
        await snapshotOriginal(path, staged, sourceHash, signal);
        return await prepare(staged, name, sourceHash, photo, signal);
      } finally {
        await rm(staged, { force: true });
      }
    };
    const result = copies.latest
      ? copies.latest.catch((error) => {
          if (isStorageFailure(error)) throw error;
          return decode();
        })
      : decode();
    copies.byExtension.set(extension, result);
    copies.latest = result;
    return result;
  }
  async function prepare(
    path: string,
    name: string,
    sourceHash: string,
    photo: boolean,
    signal: AbortSignal,
    legacyRepair = false,
  ): Promise<typeof Asset.Type> {
    const tags = legacyRepair ? [] : privateTags;
    const { width, height } = formats[p.format ?? "wide"];
    const identity = [
      sourceHash,
      p.format && p.format !== "wide" ? p.format + "-v1" : "norm-v1",
    ];
    const {
      video,
      audio: preferred,
      seconds,
      hasAudioStream,
      streams,
    } = await probe(path, signal, photo);
    // Check the pinned original before reading any cached proxy. Unsupported
    // and all-zero audio tracks are still recordings the owner selected.
    if (p.musicId === archivalSilence && hasAudioStream)
      throw Error("Contiene una pista de audio.");
    if (p.musicId === archivalSilence && photo) await checkStill(path, signal);
    const picture =
      photo && video ? await visiblePhoto(path, video, signal) : undefined;
    // Fresh imports must not revive an unfinished job's older, incorrectly
    // framed master. Existing catalogs retain their last approved identity.
    if (picture?.prefix) identity.push("visible-v1");
    const legacy = chooseAudio(streams, "legacy");
    const legacyId = hash(identity);
    const pin = p.refreshAudio?.[sourceHash];
    const saved =
      p.catalog?.clips.find((clip) => clip.sourceHash === sourceHash) ?? pin;
    const savedStream =
      (saved && p.evidence?.[saved.clipId]?.audioStream) ?? pin?.audioStream;
    // Existing catalog choices and explicit pins keep the same recording.
    // Newly selected audio gets its own artifacts when there is no prior choice.
    const audio =
      savedStream === undefined
        ? saved?.clipId === legacyId
          ? legacy
          : preferred
        : streams.find(
            (s) => s.codec_type === "audio" && s.index === savedStream,
          );
    // A corrected start must never replace an approved WAV or reuse an
    // abandoned job’s packet-aligned cache. Keep the old timing for old IDs.
    const opusId =
      audio?.codec_name === "opus"
        ? hash([...identity, "opus-presentation-v1", audio.index])
        : undefined;
    const clipId =
      saved?.clipId ??
      opusId ??
      (audio && audio.index !== legacy?.index
        ? hash([...identity, "audio-stream", audio.index])
        : legacyId);
    // Invalidate older full-range proxies without changing IDs used by saved edits.
    const index = artifact(p, clipId + "-5.json");
    const temp = (id: string) => join(tmp, hash(name) + id);
    // Fresh bytes are checked before publishing anything under an existing
    // edit's file names. A cached index cannot replace an approved receipt.
    const receipt = p.editingDigests?.[clipId];
    async function checked(asset: typeof Asset.Type, fresh: boolean) {
      if (!fresh && receipt === undefined && asset.editingDigest === undefined)
        // A pre-receipt cache only establishes availability. Never grant a
        // new receipt to unknown bytes on a later catalog refresh.
        return asset;
      const recording = { ...asset, hasAudio: !!asset.wavId };
      const sums = new Map<string, string>();
      const checks: (() => string)[] = [];
      const generated: string[] = [];
      try {
        for (const id of editingFiles(recording)) {
          // A missing index or poster should not replace a healthy master
          // merely because a newer encoder writes a different container.
          const useNew =
            fresh && (receipt === undefined || !existsSync(artifact(p, id)));
          const path = useNew
            ? temp(id)
            : inside(artifact(p, ""), artifact(p, id));
          if (useNew) generated.push(id);
          checks.push(unchangedFile(path));
          sums.set(id, await fingerprint(path, signal));
        }
        const digest = editingDigest(recording, (id) => sums.get(id)!);
        // An older private master can only be reconstructed byte for byte
        // with its original metadata. Retry once, only for a missing pinned
        // artifact. Nothing moves unless the full original receipt matches.
        if (receipt && receipt !== digest && generated.length && !legacyRepair)
          return prepare(path, name, sourceHash, photo, signal, true);
        if (
          (receipt !== undefined && receipt !== digest) ||
          (asset.editingDigest !== undefined && asset.editingDigest !== digest)
        )
          throw new Error(changedRecording);
        for (const check of checks) check();
        for (const id of generated) renameSync(temp(id), artifact(p, id));
        const result = { ...asset, editingDigest: digest };
        if (fresh)
          atomic(index, { ...result, ...(!receipt && { strippedTags: 1 }) });
        return result.wavId && !result.photo && result.frames <= 900
          ? {
              ...result,
              auditionDigest: auditionDigest(recording, (id) => sums.get(id)!),
            }
          : result;
      } catch (error) {
        signal.throwIfAborted();
        if (isStorageFailure(error)) throw error;
        throw new StorageError({ reason: changedRecording });
      }
    }
    if (existsSync(index)) {
      const text = readFileSync(index, "utf8");
      try {
        const raw = JSON.parse(text);
        const cached = S.decodeUnknownSync(Asset)(raw);
        // Rebuild an interrupted import's old unpinned derivatives. Never
        // rewrite a saved edition just to remove its original camera tags.
        if (
          (saved || receipt || raw.strippedTags === 1) &&
          cached.clipId === clipId &&
          cached.sourceHash === sourceHash &&
          (cached.audioStream === undefined
            ? savedStream === undefined
            : cached.audioStream === audio?.index) &&
          (cached.wavId === null || cached.wavId === clipId + ".wav") &&
          cached.frames >= 45 &&
          cached.keyframeIds.length >= 3 &&
          cached.keyframeIds.length <= 5 &&
          cached.sampleFrames?.length === cached.keyframeIds.length &&
          cached.sampleFrames.every((n) => n < cached.frames) &&
          editingFiles({ ...cached, hasAudio: !!cached.wavId }).every((id) =>
            existsSync(artifact(p, id)),
          )
        )
          return checked(cached, false);
      } catch (error) {
        // An unreadable index can be rebuilt from the original. Never hide
        // a disk error or exclude a valid source because of a bad JSON cache.
        if (!(error instanceof SyntaxError) && !S.isSchemaError(error))
          throw error;
      }
    }
    // A saved edit can pin a pre-visibility clip ID during an explicit
    // catalog refresh. An in-place repair would silently mix new previews
    // with existing movies, segments and render keys. Keep the edition
    // intact and require a fresh import before changing those pixels.
    if (picture?.prefix && clipId !== legacyId)
      throw new StorageError({
        reason:
          "Esta foto necesita una orientación o transparencia distinta. Crea un nuevo proyecto con los originales y revisa las fotos antes de compartir.",
      });
    if (!video || (!photo && (!Number.isFinite(seconds) || seconds < 1.5)))
      throw Error("Corto o ilegible");
    const tone = colorFilter(video);
    const rotation =
      video.side_data_list?.find((x) => x.rotation != null)?.rotation ?? 0;
    const vertical =
      (picture?.turned ?? Math.abs(rotation) % 180 === 90)
        ? video.width > video.height
        : video.height > video.width;
    if (hasAudioStream && !audio)
      throw Error("Audio incompatible. Importa una copia con AAC o sin audio.");
    const videoId = clipId + ".mov",
      proxyId = clipId + "-2.mp4",
      wavId = audio ? clipId + ".wav" : null;
    const framePattern = clipId + "-2-%d.jpg";
    const input = [
      "-protocol_whitelist",
      "file,pipe",
      "-xerror",
      ...(picture?.input ?? []),
      ...(photo
        ? ["-f", "image2", "-pattern_type", "none", "-framerate", "30"]
        : []),
      "-i",
      path,
    ];
    const filter = framing(
      width,
      height,
      tone,
      vertical !== height > width &&
        (photo || height > width || (!!p.style && p.style !== "classic")),
    );
    if (photo) {
      const asset = {
        ...(await indexPhoto(
          input,
          filter,
          clipId,
          temp,
          height > width,
          signal,
          picture?.prefix,
          tags,
        )),
        clipId,
        sourceHash,
        vertical,
        photo,
        transfer: tone ? video.color_transfer : undefined,
      };
      return checked(asset, true);
    }
    const rgb = temp("samples.rgb");
    const encoder = await normalize(
      [...input, "-map", "0:" + video.index, "-vf", filter],
      [
        ...tags,
        temp(videoId),
        "-map",
        "0:" + video.index,
        "-vf",
        "fps=4:start_time=0:round=near,scale=32:18:flags=area,format=rgb24",
        "-threads",
        "1",
        "-f",
        "rawvideo",
        rgb,
      ],
      !!tone,
      signal,
    );
    const frames = Number(
      (await probe(temp(videoId), signal)).video?.nb_frames,
    );
    if (!Number.isInteger(frames) || frames < 45)
      throw Error("Vídeo incompleto");
    let offset = 0;
    if (wavId && audio) {
      const start =
        clipId === opusId
          ? await opusStart(path, audio.index, signal)
          : Number(audio.start_time || 0);
      offset = Math.round((start - Number(video.start_time || 0)) * 48000);
      const adjust =
        offset >= 0
          ? "adelay=" + offset + "S:all=1"
          : "atrim=start_sample=" + -offset;
      await ff(
        [
          ...input,
          "-map",
          "0:" + audio.index,
          "-af",
          "aresample=48000," +
            adjust +
            ",asetpts=PTS-STARTPTS,apad,atrim=end_sample=" +
            frames * 1600,
          "-ac",
          "2",
          ...tags,
          temp(wavId),
        ],
        signal,
      );
    }
    const pixels = readFileSync(rgb);
    const positions = representativeFrames(pixels, frames);
    const keyframeIds = positions.map(
      (_, i) => clipId + "-2-" + (i + 1) + ".jpg",
    );
    await ff(
      [
        "-i",
        temp(videoId),
        ...(wavId ? ["-i", temp(wavId)] : []),
        "-map",
        "0:v:0",
        ...(wavId ? ["-map", "1:a:0", "-c:a", "aac", "-b:a", "96k"] : []),
        "-vf",
        "scale=-2:480",
        ...cpu,
        "-crf",
        "25",
        ...tags,
        temp(proxyId),
        "-map",
        "0:v:0",
        "-vf",
        "select='" +
          positions.map((n) => "eq(n," + n + ")").join("+") +
          (height > width ? "',scale=540:960" : "',scale=960:540"),
        "-fps_mode",
        "vfr",
        "-q:v",
        "3",
        ...tags,
        temp(framePattern),
        ...(wavId
          ? [
              "-map",
              "1:a:0",
              "-ac",
              "1",
              "-ar",
              "6000",
              "-f",
              "s16le",
              temp("levels.pcm"),
            ]
          : []),
      ],
      signal,
    );
    const asset = {
      ...shotFeatures(pixels, frames),
      photo,
      vertical,
      encoder,
      transfer: tone ? video.color_transfer : undefined,
      audioStream: audio?.index,
      levels: wavId ? envelope(readFileSync(temp("levels.pcm"))) : undefined,
      sampleFrames: positions,
      audioOffsetSamples: offset,
      clipId,
      sourceHash,
      frames,
      proxyId,
      wavId,
      keyframeIds,
    };
    return checked(asset, true);
  }
  return Layer.succeed(MediaProbe)({
    ingest: (name) =>
      Effect.tryPromise({
        try: (signal) => ingest(name, signal),
        catch: (e) =>
          e instanceof StorageError
            ? e
            : isStorageFailure(e)
              ? new StorageError({
                  reason:
                    "No se pudo guardar el álbum. Revisa el espacio y los permisos de almacenamiento y vuelve a intentarlo.",
                })
              : new IngestError({
                  reason: e instanceof Error ? e.message : "Error de lectura",
                }),
      }),
    analyzeMusic: (musicId) =>
      Effect.succeed({
        musicHash: musicId,
        method: "none" as const,
        confidence: null,
        beats: [],
        onsets: [],
      }),
  });
}
