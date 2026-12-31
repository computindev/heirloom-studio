import { finishFilters } from "./finish";
import { findRender, sampleHit } from "./cache";
import { Layer, Effect } from "effect";
import { renameSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../../schemas/commands";
import type { RenderPlan, Edl } from "../../schemas/contracts";
import {
  RenderEngine,
  FfmpegRenderError,
  StorageError,
} from "../effect/services";
import { artifact } from "../jobs/db";
import { ff, probe, isStorageFailure } from "../media/process";
import { fingerprint } from "../media/ingest";
import { hash } from "../editorial/bounds";

export const gain = 10 ** (-14 / 20);
export function ducking(e: Edl, audible: boolean[]) {
  let t = 0;
  const windows: { start: number; end: number }[] = [];
  e.acts.flat().forEach((x, i) => {
    const end = t + x.outFrame - x.inFrame;
    if (x.keepOriginalAudio && audible[i]) {
      const last = windows.at(-1);
      if (last?.end === t) last.end = end;
      else windows.push({ start: t, end });
    }
    t = end;
  });
  return windows;
}
function metrics(log: string) {
  const match = log.match(/\{\s*"input_i"[^}]*\}/);
  if (!match) throw Error("No hay medición de audio.");
  return JSON.parse(match[0]) as Record<string, string>;
}
const loud = "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json";
export function FfmpegEngineLive(p: Project, tmp: string, picture?: string) {
  const file = (id: string) => artifact(p, id);
  async function still(plan: RenderPlan, frame: number, signal: AbortSignal) {
    for (const c of plan.edl.acts.flat()) {
      const length = c.outFrame - c.inFrame;
      if (frame < length) {
        const id =
          hash([
            c.clipId,
            frame + c.inFrame,
            "still4",
            p.evidence?.[c.clipId]?.encoder,
          ]) + ".jpg";
        if (!sampleHit(p, existsSync(file(id)))) {
          await ff(
            [
              "-ss",
              String((c.inFrame + frame) / 30),
              "-i",
              file(c.clipId + ".mov"),
              "-frames:v",
              "1",
              "-q:v",
              "3",
              join(tmp, id),
            ],
            signal,
          );
          renameSync(join(tmp, id), file(id));
        }
        return id;
      }
      frame -= length;
    }
    throw Error("Frame fuera de rango");
  }
  async function render(plan: RenderPlan, signal: AbortSignal) {
    const cuts = plan.edl.acts.flat(),
      total = plan.edl.durationFrames;
    if (!picture) {
      const cached = await findRender(p, plan, signal);
      if (cached) return cached;
    }
    const id = hash([p.run.renderKey, p.run.backend]) + ".mp4";
    const video: string[] = [],
      audio: string[] = [],
      vg: string[] = [],
      ag: string[] = [],
      audible: boolean[] = [];
    for (const [i, c] of cuts.entries()) {
      const length = c.outFrame - c.inFrame;
      video.push(
        "-ss",
        String(c.inFrame / 30),
        "-threads",
        "1",
        "-i",
        file(c.clipId + ".mov"),
      );
      vg.push(
        "[" +
          i +
          ":v]trim=end_frame=" +
          length +
          ",setpts=PTS-STARTPTS[v" +
          i +
          "]",
      );
      if (c.keepOriginalAudio) {
        const wav = file(c.clipId + ".wav");
        const args = [
          "-ss",
          String(c.inFrame / 30),
          "-t",
          String(length / 30),
          "-i",
          wav,
        ];
        const { err } = await ff(
          [...args, "-af", "volumedetect", "-f", "null", "-"],
          signal,
        );
        audible[i] = Number(err.match(/max_volume: ([-.\d]+)/)?.[1]) > -50;
        audio.push(...args);
      } else
        audio.push(
          "-f",
          "lavfi",
          "-t",
          String(length / 30),
          "-i",
          "anullsrc=r=48000:cl=stereo",
        );
      ag.push(
        "[" +
          i +
          ":a]apad,atrim=end_sample=" +
          length * 1600 +
          ",asetpts=PTS-STARTPTS[a" +
          i +
          "]",
      );
    }
    const windows = ducking(plan.edl, audible);
    const ramps = windows.map(
      ({ start, end }) =>
        "max(0,min(1,min((t-" +
        start / 30 +
        "+0.05)/0.05,(" +
        end / 30 +
        "+0.15-t)/0.15)))",
    );
    const alpha = ramps.reduce((a, b) => "max(" + a + "," + b + ")", "0");
    const concat = (k: string) =>
      cuts.map((_, i) => "[" + k + i + "]").join("") +
      "concat=n=" +
      cuts.length;
    ag.push(concat("a") + ":v=0:a=1[orig]");
    audio.push("-i", file(plan.musicId));
    ag.push(
      "[" +
        cuts.length +
        ":a]aresample=48000,apad,atrim=end_sample=" +
        total * 1600 +
        ",asetpts=PTS-STARTPTS,asetnsamples=n=240:p=0,volume='1-" +
        (1 - gain) +
        "*(" +
        alpha +
        ")':eval=frame[music]",
    );
    const tail =
      p.finish?.dissolve || p.finish?.crossfade
        ? ",afade=t=out:st=" + (total / 30 - 0.45) + ":d=0.45"
        : "";
    ag.push(
      "[music][orig]amix=inputs=2:normalize=0:duration=first" + tail + "[mix]",
    );
    const mix = join(tmp, "mix.wav");
    await ff(
      [
        ...audio,
        "-filter_complex",
        ag.join(";"),
        "-map",
        "[mix]",
        "-c:a",
        "pcm_f32le",
        "-ac",
        "2",
        mix,
      ],
      signal,
    );
    const m = metrics(
      (await ff(["-i", mix, "-af", loud, "-f", "null", "-"], signal)).err,
    );
    if (!Number.isFinite(Number(m.input_i)))
      throw Error("La mezcla está en silencio.");
    const filter =
      loud +
      ":linear=true:measured_I=" +
      m.input_i +
      ":measured_TP=" +
      m.input_tp +
      ":measured_LRA=" +
      m.input_lra +
      ":measured_thresh=" +
      m.input_thresh +
      ":offset=" +
      m.target_offset;
    const look = finishFilters(p.finish, plan, tmp);
    vg.push(concat("v") + ":v=1:a=0" + (look ? "," + look : "") + "[out]");
    if (picture)
      await ff(
        [
          "-i",
          picture,
          "-i",
          mix,
          "-map",
          "0:v",
          "-map",
          "1:a",
          ...(look
            ? [
                "-vf",
                look,
                "-r",
                "30",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-threads",
                "3",
                "-crf",
                "19",
                "-pix_fmt",
                "yuv420p",
              ]
            : ["-c:v", "copy"]),
          "-af",
          filter,
          "-ar",
          "48000",
          "-ac",
          "2",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-movflags",
          "+faststart",
          join(tmp, id),
        ],
        signal,
      );
    else
      await ff(
        [
          ...video,
          "-i",
          mix,
          "-filter_complex",
          vg.join(";"),
          "-map",
          "[out]",
          "-map",
          cuts.length + ":a",
          "-af",
          filter,
          "-ar",
          "48000",
          "-ac",
          "2",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-threads",
          "3",
          "-crf",
          "19",
          "-pix_fmt",
          "yuv420p",
          "-r",
          "30",
          "-movflags",
          "+faststart",
          join(tmp, id),
        ],
        signal,
      );
    renameSync(join(tmp, id), file(id));
    return id;
  }
  const wrap = (task: (signal: AbortSignal) => Promise<string>) =>
    Effect.tryPromise({
      try: task,
      catch: (e) =>
        isStorageFailure(e)
          ? new StorageError({ reason: "Error de almacenamiento." })
          : new FfmpegRenderError({
              reason: e instanceof Error ? e.message : "Error al exportar.",
            }),
    });
  return Layer.succeed(RenderEngine)({
    render: (plan) => wrap((s) => render(plan, s)),
    still: (plan, f) => wrap((s) => still(plan, f, s)),
  });
}
export async function verify(
  path: string,
  expected: number,
  signal?: AbortSignal,
  target: { width: number; height: number } = { width: 1920, height: 1080 },
) {
  const { video, audio, fps } = await probe(path, signal);
  if (!video) throw Error("No se encontró imagen.");
  const m = metrics(
    (await ff(["-xerror", "-i", path, "-af", loud, "-f", "null", "-"], signal))
      .err,
  );
  const lufs = Number(m.input_i),
    peakDbtp = Number(m.input_tp),
    frames = Number(video.nb_frames);
  const { width, height, codec_name: codec } = video;
  const passed =
    codec === "h264" &&
    audio?.codec_name === "aac" &&
    audio.channels === 2 &&
    audio.sample_rate === "48000" &&
    video.pix_fmt === "yuv420p" &&
    Math.abs(Number(video.start_time) - Number(audio.start_time)) <= 1 / 30 &&
    Math.abs(Number(video.duration) - Number(audio.duration)) <= 1 / 30 &&
    Number.isFinite(peakDbtp) &&
    fps === 30 &&
    width === target.width &&
    height === target.height &&
    Math.abs(frames - expected) <= 1 &&
    Math.abs(Number(audio.duration) - expected / 30) < 0.034 &&
    Math.abs(lufs + 14) <= 1 &&
    peakDbtp <= -1;
  return {
    sha256: await fingerprint(path, signal),
    frames,
    width,
    height,
    fps,
    codec,
    hasAudio: !!audio,
    decoded: true,
    lufs,
    peakDbtp,
    passed,
  };
}
