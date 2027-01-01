import { envelope } from "./envelope";
import { indexPhoto } from "./photo";
import { formats } from "../../schemas/formats";
import { colorFilter, cpu, normalize, framing } from "./normalize";
import {
  createReadStream,
  existsSync,
  renameSync,
  readFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { extname, join } from "node:path";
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
import { chooseAudio, ff, probe } from "./process";

export async function fingerprint(file: string, signal?: AbortSignal) {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(file, { signal })) h.update(chunk);
  return h.digest("hex");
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
    const extension = extname(name).toLowerCase();
    const existing = copies.byExtension.get(extension);
    if (existing) return existing;
    // FFmpeg's image2 decoder can reject the same bytes under a different
    // suffix. Try each suffix at most once, serially, until one succeeds.
    const decode = () => {
      signal.throwIfAborted();
      return prepare(path, name, sourceHash, photo, signal);
    };
    const result = copies.latest ? copies.latest.catch(decode) : decode();
    copies.byExtension.set(extension, result);
    copies.latest = result;
    prepared.set(key, copies);
    return result;
  }
  async function prepare(
    path: string,
    name: string,
    sourceHash: string,
    photo: boolean,
    signal: AbortSignal,
  ) {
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
    const legacy = chooseAudio(streams, "legacy");
    const legacyId = hash(identity);
    const saved = p.catalog?.clips.find(
      (clip) => clip.sourceHash === sourceHash,
    );
    const savedStream = saved && p.evidence?.[saved.clipId]?.audioStream;
    // Reindex keeps the recording already used by the catalog. A reimport
    // builds a fresh catalog and gives newly selected audio its own artifacts.
    const audio =
      savedStream === undefined
        ? saved?.clipId === legacyId
          ? legacy
          : preferred
        : streams.find(
            (s) => s.codec_type === "audio" && s.index === savedStream,
          );
    const clipId =
      saved?.clipId ??
      (audio && audio.index !== legacy?.index
        ? hash([...identity, "audio-stream", audio.index])
        : legacyId);
    // Invalidate older full-range proxies without changing IDs used by saved edits.
    const index = artifact(p, clipId + "-5.json");
    if (existsSync(index)) {
      const text = readFileSync(index, "utf8");
      try {
        const cached = S.decodeUnknownSync(Asset)(JSON.parse(text));
        if (
          cached.clipId === clipId &&
          cached.sourceHash === sourceHash &&
          cached.frames >= 45 &&
          cached.keyframeIds.length >= 3 &&
          cached.keyframeIds.length <= 5 &&
          cached.sampleFrames?.length === cached.keyframeIds.length &&
          cached.sampleFrames.every((n) => n < cached.frames) &&
          [
            cached.proxyId,
            ...cached.keyframeIds,
            cached.photo && cached.proxyId.endsWith("-6.mp4")
              ? clipId + "-still.mkv"
              : clipId + ".mov",
            ...(cached.wavId ? [cached.wavId] : []),
          ].every((id) => existsSync(artifact(p, id)))
        )
          return cached;
      } catch (error) {
        // An unreadable index can be rebuilt from the original. Never hide
        // a disk error or exclude a valid source because of a bad JSON cache.
        if (!(error instanceof SyntaxError) && !S.isSchemaError(error))
          throw error;
      }
    }
    if (!video || (!photo && (!Number.isFinite(seconds) || seconds < 1.5)))
      throw Error("Corto o ilegible");
    const tone = colorFilter(video);
    const rotation =
      video.side_data_list?.find((x) => x.rotation != null)?.rotation ?? 0;
    const vertical =
      Math.abs(rotation) % 180 === 90
        ? video.width > video.height
        : video.height > video.width;
    if (hasAudioStream && !audio)
      throw Error("Audio incompatible. Importa una copia con AAC o sin audio.");
    const videoId = clipId + ".mov",
      proxyId = clipId + "-2.mp4",
      wavId = audio ? clipId + ".wav" : null;
    const framePattern = clipId + "-2-%d.jpg";
    const temp = (id: string) => join(tmp, hash(name) + id);
    const input = [
      "-protocol_whitelist",
      "file,pipe",
      "-xerror",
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
          p,
          input,
          filter,
          clipId,
          temp,
          height > width,
          signal,
        )),
        clipId,
        sourceHash,
        vertical,
        photo,
        transfer: tone ? video.color_transfer : undefined,
      };
      atomic(index, asset);
      return asset;
    }
    const rgb = temp("samples.rgb");
    const encoder = await normalize(
      [...input, "-map", "0:" + video.index, "-vf", filter],
      [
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
    if (wavId) {
      offset = Math.round(
        (Number(audio?.start_time || 0) - Number(video.start_time || 0)) *
          48000,
      );
      const adjust =
        offset >= 0
          ? "adelay=" + offset + "S:all=1"
          : "atrim=start_sample=" + -offset;
      await ff(
        [
          ...input,
          "-map",
          "0:" + audio!.index,
          "-af",
          "aresample=48000," +
            adjust +
            ",asetpts=PTS-STARTPTS,apad,atrim=end_sample=" +
            frames * 1600,
          "-ac",
          "2",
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
    for (const id of [
      videoId,
      proxyId,
      ...keyframeIds,
      ...(wavId ? [wavId] : []),
    ])
      renameSync(temp(id), artifact(p, id));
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
    atomic(index, asset);
    return asset;
  }
  return Layer.succeed(MediaProbe)({
    ingest: (name) =>
      Effect.tryPromise({
        try: (signal) => ingest(name, signal),
        catch: (e) =>
          new IngestError({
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
