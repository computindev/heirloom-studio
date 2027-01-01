import { privateTags } from "../media/metadata";
import Busboy from "@fastify/busboy";
import { createWriteStream, createReadStream } from "node:fs";
import { link, mkdir, mkdtemp, rename, rm, stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Schema as S } from "effect";
import { familyCredit, familyFormat } from "../../family-contribution";
import {
  readDetail,
  detailTiming,
  detailView,
  type PhotoDetail,
  voiceAudio,
  voiceLimit,
  voicePhotos,
  voiceRanges,
  voiceSilence,
} from "../../voice-note";
import { reserveVoiceNote, imports, inside } from "../jobs/db";
import { hash } from "../editorial/bounds";
import { fingerprint } from "../media/ingest";
import { PhotoOrientationError, visiblePhoto } from "../media/visible-photo";
import { ff, probe } from "../media/process";
import { publishFamily } from "./publish";

class VoiceNoteInputError extends Error {}
class ChangedPhotoReview extends Error {
  constructor(readonly frames: number) {
    super();
  }
}

const memoFormat: Record<string, string> = {
  ".wav": "wav",
  ".mp3": "mp3",
  ".m4a": "mov",
};
const stillFormat: Record<string, string> = {
  ".jpg": "jpeg_pipe",
  ".jpeg": "jpeg_pipe",
  ".png": "png_pipe",
  ".webp": "webp_pipe",
};
const input = (format: string, path: string) => [
  "-protocol_whitelist",
  "file",
  "-f",
  format,
  "-threads",
  "1",
  "-i",
  path,
];

async function prepare(
  tmp: string,
  memo: string,
  photos: string[],
  cuts: number[] | undefined,
  reviewFrames: number | undefined,
  detail: PhotoDetail | undefined,
  signal: AbortSignal,
) {
  const memoPath = join(tmp, memo);
  const demux = memoFormat[extname(memo)];
  const info = await probe(memoPath, signal, false, demux);
  if (
    info.streams.filter((stream) => stream.codec_type === "audio").length !== 1
  )
    throw new VoiceNoteInputError(
      "Elige un archivo con una sola pista de voz para que coincida con la grabación revisada.",
    );
  if (
    !info.audio ||
    info.video ||
    !Number.isFinite(info.seconds) ||
    info.seconds > 61
  )
    throw Error();
  // Bound the decode and measure samples, including codec delay handling.
  // Container duration alone can omit the last partial video frame.
  const pcm = join(tmp, "voice.pcm");
  // AAC packets can decode past the MP4 edit-list endpoint. Follow the
  // declared presentation duration, as normal M4A playback does.
  const presentation = Number(info.audio.duration);
  const limit =
    demux === "mov" && Number.isFinite(presentation) && presentation > 0
      ? Math.min(61, presentation)
      : 61;
  await ff(
    [
      "-xerror",
      "-err_detect",
      "explode",
      ...input(demux, memoPath),
      "-map",
      "0:" + info.audio.index,
      "-t",
      String(limit),
      "-ar",
      "48000",
      "-ac",
      "2",
      "-f",
      "s16le",
      pcm,
    ],
    signal,
  );
  let audible = false;
  for await (const chunk of createReadStream(pcm, { signal })) {
    if ((chunk as Buffer).some((byte) => byte !== 0)) {
      audible = true;
      break;
    }
  }
  if (!audible)
    throw new VoiceNoteInputError(
      "La grabación está en silencio. Elige el archivo donde se oye el relato.",
    );
  const samples = (await stat(pcm)).size / 4;
  // M4A timestamps can span gaps even when every surviving packet decodes.
  // Reject these timelines instead of silently closing pauses in the story.
  // MP3 duration estimates include codec priming and trailing packet padding.
  const tolerance =
    demux === "mp3"
      ? 0.002 + (2 * 1152) / Number(info.audio.sample_rate)
      : 0.002;
  if (
    samples < photos.length * 2 * 48000 ||
    !Number.isFinite(presentation) ||
    presentation <= 0 ||
    Math.abs(samples / 48000 - presentation) > tolerance ||
    (demux === "mov" &&
      Math.abs(samples / 48000 - info.containerSeconds) > tolerance)
  )
    throw new VoiceNoteInputError(
      "No se pudo comprobar la duración completa de la voz. Revisa el audio y su duración por foto.",
    );
  const frames = Math.ceil(samples / 1600);
  // Browser duration can include codec padding. Distinguish an invalid
  // request from valid reviewed cues that no longer fit the recording.
  let ranges: ReturnType<typeof voiceRanges>;
  try {
    const reviewed =
      reviewFrames !== undefined && reviewFrames !== frames
        ? voiceRanges(reviewFrames, photos.length, cuts)
        : undefined;
    if (reviewed && frames <= 1800 && reviewed.at(-1)!.inFrame > frames - 60)
      throw new ChangedPhotoReview(frames);
    ranges = voiceRanges(frames, photos.length, cuts);
    if (reviewed && detail && reviewFrames !== undefined) {
      const before = detailTiming(detail, reviewFrames, photos.length, cuts);
      const after = detailTiming(detail, frames, photos.length, cuts);
      if (before.start !== after.start || before.end !== after.end)
        throw new ChangedPhotoReview(frames);
    }
    if (reviewed?.some((range, i) => range.inFrame !== ranges[i].inFrame))
      throw new ChangedPhotoReview(frames);
  } catch (error) {
    if (error instanceof ChangedPhotoReview) throw error;
    throw new VoiceNoteInputError((error as Error).message);
  }
  const detailName = "detail.png";
  const fullFrame =
    "scale=1920:1080:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1";
  const args: string[] = [],
    filters: string[] = [];
  for (const [i, name] of photos.entries()) {
    const format = stillFormat[extname(name)],
      path = join(tmp, name);
    // FFprobe can identify a single photo as image2 when EXIF, profile
    // or comment data precedes the first scan. Probe only our staged name.
    const still = await probe(path, signal, true, "image2," + format);
    const codec =
      format === "jpeg_pipe" ? "mjpeg" : format.replace("_pipe", "");
    if (
      !still.video ||
      still.video.codec_name !== codec ||
      !still.video.width ||
      !still.video.height ||
      still.video.width * still.video.height > 50_000_000
    )
      throw new VoiceNoteInputError(
        "No se pudo leer la foto " +
          (i + 1) +
          ". Prueba otra copia en JPG, PNG o WebP.",
      );
    const picture = await visiblePhoto(path, still.video, signal);
    if (detail?.photo === i + 1) {
      // Use the same upright rectangle as in the browser. Pad like the photo
      // so the player never invents a background at the cut.
      if (Math.min(still.video.width, still.video.height) < 6)
        throw new VoiceNoteInputError(
          "La foto es demasiado pequeña para ver ese detalle.",
        );
      const { x, y, size } = detailView(detail.cell);
      await ff(
        [
          "-xerror",
          ...picture.input,
          ...input(format, path),
          "-vf",
          `${picture.prefix}format=rgb24,crop=round(iw*${size}):round(ih*${size}):round((iw-ow)*${x}):round((ih-oh)*${y}):exact=1,${fullFrame}`,
          "-frames:v",
          "1",
          ...privateTags,
          "-threads",
          "1",
          join(tmp, detailName),
        ],
        signal,
      );
    }
    const count = ranges[i].outFrame - ranges[i].inFrame;
    args.push(...picture.input, ...input(format, path));
    filters.push(
      `[${i}:v]trim=end_frame=1,${picture.prefix}${fullFrame},format=yuv420p,settb=1/30,setpts=0,tpad=stop_mode=clone:stop=${count - 1},settb=1/30,setpts=N[v${i}]`,
    );
  }
  const digest = await fingerprint(memoPath, signal);
  const movie = "prepared.mov";
  // Concatenate by frame number. Image demuxers may report 25 fps.
  filters.push(
    photos.map((_, i) => `[v${i}]`).join("") +
      `concat=n=${photos.length}:v=1:a=0,settb=1/30,setpts=N[v]`,
  );
  await ff(
    [
      ...args,
      "-f",
      "s16le",
      "-ar",
      "48000",
      "-ac",
      "2",
      "-i",
      pcm,
      "-filter_complex_threads",
      "1",
      "-filter_complex",
      filters.join(";"),
      "-map",
      "[v]",
      "-map",
      String(photos.length) + ":a",
      "-r",
      "30",
      "-c:v",
      "libx264",
      "-threads",
      "1",
      "-preset",
      "veryfast",
      "-tune",
      "stillimage",
      "-crf",
      "18",
      "-c:a",
      "pcm_s16le",
      ...privateTags,
      join(tmp, movie),
    ],
    signal,
  );
  const prepared = await probe(join(tmp, movie), signal);
  if (
    Number(prepared.video?.nb_frames) !== frames ||
    prepared.audio?.codec_name !== "pcm_s16le"
  )
    throw Error();
  return { frames, movie, digest, detailName };
}

export async function receiveVoiceNote(request: Request) {
  const tmp = await mkdtemp(join(imports, ".voice-"));
  const stage = await mkdtemp(join(imports, ".ingest-"));
  const controller = new AbortController();
  const signal = AbortSignal.any([
    controller.signal,
    request.signal,
    AbortSignal.timeout(180_000),
  ]);
  const writes: Promise<void>[] = [];
  const fields = new Map<string, string>(),
    photos: string[] = [];
  let memo = "",
    invalid = false;
  const reject = () => {
    invalid = true;
  };
  try {
    const bus = new Busboy({
      headers: { "content-type": request.headers.get("content-type")! },
      limits: { files: 6, fields: 7, fieldSize: 512, fileSize: voiceLimit + 1 },
    });
    bus.on("filesLimit", reject).on("fieldsLimit", reject);
    bus.on("field", (key, value, keyCut, valueCut) => {
      if (
        ![
          "name",
          "credit",
          "permission",
          "commandId",
          "cuts",
          "reviewFrames",
          "detail",
        ].includes(key) ||
        fields.has(key) ||
        keyCut ||
        valueCut
      )
        reject();
      fields.set(key, value);
    });
    bus.on("file", (key, stream, filename) => {
      const ext = extname(filename || "").toLowerCase();
      let name: string;
      if (key === "memo" && !memo && voiceAudio.test(ext))
        name = memo = "memo" + ext;
      else if (key === "photo" && photos.length < 5 && voicePhotos.test(ext)) {
        name = "photo-" + photos.length + ext;
        photos.push(name);
      } else {
        reject();
        stream.resume();
        return;
      }
      stream.on("limit", reject);
      writes.push(
        pipeline(
          stream,
          createWriteStream(join(tmp, name), { flags: "wx", mode: 0o600 }),
          { signal },
        ).catch(() => {
          reject();
          controller.abort();
        }),
      );
    });
    await pipeline(
      Readable.fromWeb(
        request.body as import("node:stream/web").ReadableStream,
      ),
      bus,
      { signal },
    );
    await Promise.all(writes);
    const credit = S.decodeUnknownSync(familyCredit)(
      fields.get("credit")?.trim(),
    );
    const title = S.decodeUnknownSync(familyCredit)(fields.get("name")?.trim());
    const commandId = fields.get("commandId") ?? "";
    if (
      invalid ||
      !memo ||
      photos.length < 3 ||
      fields.get("permission") !== "local-voice-v1" ||
      !/^[a-f\d-]{36}$/.test(commandId)
    )
      throw Error();
    for (const name of [memo, ...photos])
      if ((await stat(join(tmp, name))).size > voiceLimit) throw Error();
    let cuts: number[] | undefined;
    if (fields.has("cuts")) {
      try {
        const value: unknown = JSON.parse(fields.get("cuts")!);
        if (
          !Array.isArray(value) ||
          value.length !== photos.length - 1 ||
          !value.every(Number.isInteger)
        )
          throw Error();
        cuts = value;
      } catch {
        throw new VoiceNoteInputError(
          "Revisa los cambios de foto antes de crear la película.",
        );
      }
    }
    let reviewFrames: number | undefined;
    if (fields.has("reviewFrames")) {
      const value = fields.get("reviewFrames")!;
      if (
        !/^\d{1,4}$/.test(value) ||
        Number(value) < photos.length * 60 ||
        Number(value) > 1800
      )
        throw new VoiceNoteInputError(
          "Revisa el reparto de las fotos antes de crear la película.",
        );
      reviewFrames = Number(value);
    }
    let detail: PhotoDetail | undefined;
    if (fields.has("detail")) {
      try {
        if (!reviewFrames) throw Error();
        detail = readDetail(JSON.parse(fields.get("detail")!), photos.length);
      } catch {
        throw new VoiceNoteInputError(
          "Elige un detalle de la foto y vuelve a escuchar la historia.",
        );
      }
    }
    const { frames, movie, digest, detailName } = await prepare(
      tmp,
      memo,
      photos,
      cuts,
      reviewFrames,
      detail,
      signal,
    );
    const originalName = digest + extname(memo);
    const files = [movie, ...photos, ...(detail ? [detailName] : [])];
    const entries = [];
    for (const [i, name] of files.entries()) {
      // The staged batch must own these files before it becomes visible.
      // Unlinking a second name in tmp would change ctime under a concurrent
      // reader verifying the very same family selection.
      const path = join(stage, name);
      await rename(join(tmp, name), path);
      entries.push({
        sourceHash: await fingerprint(path, signal),
        size: (await stat(path)).size,
        name,
        credit: i === 0 ? credit : "Álbum familiar",
        context:
          i === 0
            ? "Grabación familiar autorizada para uso local. Película preparada con la voz completa y las fotos elegidas."
            : name === detailName && detail
              ? "Ampliación local de la foto " + detail.photo + " del relato."
              : "Foto " + i + " del relato.",
      });
    }
    let save: ReturnType<typeof reserveVoiceNote> | undefined;
    const insert = detail && {
      ...detail,
      sourceHash: entries.at(-1)!.sourceHash,
    };
    await publishFamily(
      stage,
      imports,
      files,
      JSON.stringify({ ...familyFormat, entries }),
      signal,
      (folder) => {
        save = reserveVoiceNote(
          {
            action: "create",
            commandId,
            name: title,
            folderId: hash(folder),
            musicId: voiceSilence,
            mode: "manual",
            targetFrames: frames,
          },
          {
            photos: photos.length,
            original: originalName,
            ...(insert && { detail: insert }),
            ...(cuts && { cuts }),
          },
        );
      },
    );
    // Retain the exact recording privately, outside the soundtrack library.
    const originals = join(imports, ".voice-originals");
    await mkdir(originals, { recursive: true, mode: 0o700 });
    inside(imports, originals);
    const original = join(originals, originalName);
    try {
      await link(join(tmp, memo), original);
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code !== "EEXIST" ||
        (await fingerprint(inside(originals, original), signal)) !== digest
      )
        throw error;
    }
    if (!save) throw Error();
    return Response.json(save());
  } catch (error) {
    if (error instanceof ChangedPhotoReview)
      return Response.json({ reviewFrames: error.frames }, { status: 409 });
    return new Response(
      error instanceof VoiceNoteInputError ||
        error instanceof PhotoOrientationError
        ? error.message
        : "No se pudo preparar la historia. Comprueba la duración, los formatos y que las fotos sean distintas.",
      { status: 400 },
    );
  } finally {
    controller.abort();
    await Promise.allSettled(writes);
    await Promise.all(
      [tmp, stage].map((path) => rm(path, { recursive: true, force: true })),
    );
  }
}
