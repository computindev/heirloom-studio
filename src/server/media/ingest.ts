import {
  createReadStream,
  existsSync,
  renameSync,
  readFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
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
import { representativeFrames } from "./visual";
import { ff, probe } from "./process";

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
  async function ingest(name: string, signal: AbortSignal) {
    const path = inside(dir, join(dir, name));
    const sourceHash = await fingerprint(path, signal);
    const clipId = hash([sourceHash, "norm-v1"]);
    // Invalidate older full-range proxies without changing IDs used by saved edits.
    const index = artifact(p, clipId + "-3.json");
    if (existsSync(index)) {
      const cached = S.decodeUnknownSync(Asset)(
        JSON.parse(readFileSync(index, "utf8")),
      );
      if (
        cached.sampleFrames &&
        [
          cached.proxyId,
          ...cached.keyframeIds,
          clipId + ".mov",
          ...(cached.wavId ? [cached.wavId] : []),
        ].every((id) => existsSync(artifact(p, id)))
      )
        return cached;
    }
    const { video, audio, seconds } = await probe(path, signal);
    if (!video || !Number.isFinite(seconds) || seconds < 1.5)
      throw Error("Corto o ilegible");
    if (["smpte2084", "arib-std-b67"].includes(video.color_transfer))
      throw Error("HDR sin conversión SDR");
    const videoId = clipId + ".mov",
      proxyId = clipId + "-2.mp4",
      wavId = audio ? clipId + ".wav" : null;
    const framePattern = clipId + "-2-%d.jpg";
    const temp = (id: string) => join(tmp, hash(name) + id);
    const input = ["-protocol_whitelist", "file,pipe", "-xerror", "-i", path];
    const encode = [
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-threads",
      "2",
      "-pix_fmt",
      "yuv420p",
    ];
    await ff(
      [
        ...input,
        "-map",
        "0:V:0",
        "-vf",
        "fps=30,scale=1920:1080:force_original_aspect_ratio=decrease:force_divisible_by=2:out_range=tv,format=yuv420p,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1",
        ...encode,
        "-crf",
        "16",
        temp(videoId),
      ],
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
          "0:a:0",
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
    const rgb = temp("samples.rgb");
    await ff(
      [
        "-i",
        temp(videoId),
        "-vf",
        "fps=4:start_time=0:round=near,scale=32:18:flags=area,format=rgb24",
        "-threads",
        "1",
        "-f",
        "rawvideo",
        rgb,
      ],
      signal,
    );
    const positions = representativeFrames(readFileSync(rgb), frames);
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
        ...encode,
        "-crf",
        "25",
        temp(proxyId),
        "-map",
        "0:v:0",
        "-vf",
        "select='" +
          positions.map((n) => "eq(n," + n + ")").join("+") +
          "',scale=960:540",
        "-fps_mode",
        "vfr",
        "-q:v",
        "3",
        temp(framePattern),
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
