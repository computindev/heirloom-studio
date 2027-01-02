import { recordingCuts } from "../../closing-sound";
import { mixBytes } from "../../workspace-space";
import { checkSpace } from "../media/space";
import { privateTags, viewingTags } from "../media/metadata";
import { completeSilentSamples } from "../../archival-silence";
import {
  closingMix,
  ambientEdge,
  connectedRecording,
  photoRuns,
  bridgeCurves,
  type BridgeCurve,
} from "../../music-bridge";
import {
  attenuation,
  answerAudioCuts,
  overlapsAnswer,
  endingRamp,
  quietReturn,
  musicPauses,
  downFrames,
  upFrames,
} from "../../mix";
import { pictureCuts } from "../../cutaway";
import { finishFilters } from "./finish";
import { validateAudioPlan } from "./identity";
import {
  findRender,
  sampleHit,
  sampleInput,
  keepMovie,
  previousPicture,
} from "./cache";
import { Layer, Effect } from "effect";
import { renameSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../../schemas/commands";
import type { RenderPlan, Edl, KeptMoment } from "../../schemas/contracts";
import {
  RenderEngine,
  FfmpegRenderError,
  StorageError,
} from "../effect/services";
import { artifact } from "../jobs/db";
import { ff, probe, isStorageFailure, frameProgress } from "../media/process";
import { fingerprint } from "../media/ingest";
import { hash } from "../editorial/bounds";

type Cut = Edl["acts"][number][number];

export const gain = attenuation();

export { ambientEdge } from "../../music-bridge";
function cutInput(path: string, from: number, to: number) {
  return ["-ss", String(from / 30), "-t", String((to - from) / 30), "-i", path];
}

function audiblePeak(log: string) {
  return Number(log.match(/max_volume: ([-.\d]+)/)?.[1]) > -50;
}

export async function measureAudibleCut(
  path: string,
  from: number,
  to: number,
  signal: AbortSignal,
  excludeSoftened = false,
) {
  const meter = excludeSoftened ? ambienceMeter : "volumedetect";
  const { err } = await ff(
    [...cutInput(path, from, to), "-af", meter, "-f", "null", "-"],
    signal,
  );
  if (!err.includes("max_volume:")) throw Error("Medición incompleta.");
  return (
    audiblePeak(err) &&
    !(excludeSoftened && ambienceFilter(err, (to - from) * 1600, false))
  );
}

// Measure the exact cut in the existing audibility pass. Suppress the EBU
// frame log so long recordings don't crowd out the summary.
export const ambienceMeter =
  "volumedetect,silencedetect=noise=-70dB:d=0.01,ebur128=framelog=verbose";

export function ambienceReduction(meanDb: number, lufs = NaN) {
  if (!Number.isFinite(meanDb)) return 0;
  // Broadband water can sound prominent below the RMS threshold. Bound
  // gated loudness by whole-cut energy so a lone bird in quiet air stays put.
  const trim = Number.isFinite(lufs) ? Math.min(lufs + 32, meanDb + 36) : 0;
  return Math.min(10, Math.max(0, meanDb + 30, trim));
}

// Only for isolated, scanned ambience. Keep a fixed gain through the body
// of the cut so a swell doesn't pump the surrounding sound.
export function ambienceFilter(log: string, samples: number, last: boolean) {
  const reduction = ambienceReduction(
    Number(log.match(/mean_volume: ([-.\d]+)/)?.[1]),
    Number([...log.matchAll(/I:\s*([-.\d]+) LUFS/g)].at(-1)?.[1]),
  );
  if (!reduction) return "";
  // Some cameras write silence before the first burst. Start the ramp on
  // the sound itself, without shifting or removing any samples.
  // FFmpeg can print the output stream metadata between these events.
  const silence = log.match(
    /silence_start: 0\s+.*?silence_end: (\d+(?:\.\d+)?)/s,
  );
  const start = Math.min(
    Math.round(Number(silence?.[1] ?? 0) * 48000),
    Math.floor(samples / 2),
  );
  const attack = Math.min(21600, Math.floor((samples - start) / 4));
  const release = Math.min(
    last ? 28800 : 19200,
    Math.floor((samples - start) / 3),
  );
  return (
    `,volume=${attenuation(reduction)}` +
    `,afade=t=in:ss=${start}:ns=${attack}:curve=hsin` +
    `,afade=t=out:ss=${samples - release}:ns=${release}:curve=hsin`
  );
}

// Ramps are sample-based so a half-second cut still keeps its full duration.
// Preserve a continuous recording across two adjacent editorial regions.
export function edgeFades(
  cuts: readonly Cut[],
  i: number,
  ambient = false,
  mark?: KeptMoment,
) {
  const c = cuts[i],
    before = cuts[i - 1],
    after = cuts[i + 1];
  if (!c.keepOriginalAudio) return "";
  const open =
    before?.keepOriginalAudio &&
    before.clipId === c.clipId &&
    before.outFrame === c.inFrame;
  const close =
    after?.keepOriginalAudio &&
    after.clipId === c.clipId &&
    after.inFrame === c.outFrame;
  const samples = (c.outFrame - c.inFrame) * 1600;
  let attack = ambient ? Math.min(9600, Math.floor(samples / 4)) : 576;
  let release = ambient
    ? Math.min(i === cuts.length - 1 ? 28800 : 14400, Math.floor(samples / 3))
    : 1200;
  if (mark && overlapsAnswer(c, mark)) {
    attack = Math.min(attack, Math.max(0, mark.inFrame - c.inFrame) * 1600);
    release = Math.min(release, Math.max(0, c.outFrame - mark.outFrame) * 1600);
  }
  return (
    (open || !attack ? "" : ",afade=t=in:ss=0:ns=" + attack + ":curve=qsin") +
    (close || !release
      ? ""
      : ",afade=t=out:ss=" +
        (samples - release) +
        ":ns=" +
        release +
        ":curve=qsin")
  );
}
// Contiguous pieces of the same recording have no silence at their seam.
// Bridge a gain step over 5 ms on the quieter side. At either boundary
// of the protected answer, put the transition in the exterior handle.
export function recordingLevel(
  cuts: readonly Cut[],
  i: number,
  mark?: KeptMoment,
) {
  const cut = cuts[i];
  if (!cut.keepOriginalAudio) return "";
  const gain = attenuation(cut.originalReduction ?? 0);
  const adjacent = (n: number) => {
    const other = cuts[n];
    if (
      !other?.keepOriginalAudio ||
      other.clipId !== cut.clipId ||
      (n < i ? other.outFrame !== cut.inFrame : other.inFrame !== cut.outFrame)
    )
      return 0;
    const delta = attenuation(other.originalReduction ?? 0) - gain;
    if (mark?.answer && mark.clipId === cut.clipId) {
      const boundary = n < i ? cut.inFrame : cut.outFrame;
      if (boundary === mark.inFrame) return n < i ? 0 : delta;
      if (boundary === mark.outFrame) return n < i ? delta : 0;
    }
    return Math.max(0, delta);
  };
  const left = adjacent(i - 1),
    right = adjacent(i + 1);
  if (!left && !right) return cut.originalReduction ? ",volume=" + gain : "";
  const last = (cut.outFrame - cut.inFrame) * 1600 - 1;
  return (
    ",aeval=exprs='val(ch)*(" +
    gain +
    "+" +
    left +
    "*max(0,1-n/240)+" +
    right +
    "*max(0,1-(" +
    last +
    "-n)/240))':c=same"
  );
}
export function ducking(
  timeline: Edl | readonly Cut[],
  audible: boolean[],
  softened: boolean[] = [],
) {
  let t = 0;
  const windows: { start: number; end: number; down?: number; up?: number }[] =
    [];
  const cuts = "acts" in timeline ? timeline.acts.flat() : timeline;
  cuts.forEach((x, i) => {
    const end = t + x.outFrame - x.inFrame;
    if (x.keepOriginalAudio && audible[i]) {
      const last = windows.at(-1);
      // Let the score carry the start and end of a loud field recording.
      // Only the outside edges of a continuous ducking window may change.
      const quarter = (end - t) / 30 / 4;
      const current = last?.end === t ? last : { start: t, end };
      if (current !== last) {
        if (softened[i]) current.down = 0.05 + Math.min(0.4, quarter);
        windows.push(current);
      }
      current.end = end;
      if (softened[i]) current.up = 0.15 + Math.min(0.25, quarter);
      else delete current.up;
    }
    t = end;
  });
  return windows;
}
// Keep the parser depth logarithmic even for a 200-shot album.
function maximum(values: string[]): string {
  if (values.length === 0) return "0";
  if (values.length === 1) return values[0];
  const mid = Math.floor(values.length / 2);
  return (
    "max(" +
    maximum(values.slice(0, mid)) +
    "," +
    maximum(values.slice(mid)) +
    ")"
  );
}
function bridgeCeiling(curves: BridgeCurve[], depth: number) {
  const reductions = curves.map(
    ({ start, end, weight, lift, rise, symmetric }) => {
      const remaining = `(${end}-30*t)`;
      const dist = symmetric ? `min(30*t-${start},${remaining})` : remaining;
      const phase = `clip(${dist}/${rise},0,1)`;
      return `if(gte(30*t,${start})*lt(30*t,${end}),${weight}*(1-${lift / 2}*(1-cos(PI*${phase}))),0)`;
    },
  );
  return `pow(10,-${depth}*(${maximum(reductions)})/20)`;
}
export function bedFilter(e: Edl, pauses = musicPauses(e.acts.flat())) {
  const ramps = pauses.map(
    ({ start, end }) =>
      // One 240-sample block of extra lead guarantees zero music at a
      // cut that falls between two blocks. Only the bed is affected.
      "clip(min((t-" +
      (start / 30 - 0.005 - downFrames / 30) +
      ")/" +
      downFrames / 30 +
      ",(" +
      (end / 30 + upFrames / 30) +
      "-t)/" +
      upFrames / 30 +
      "),0,1)",
  );
  return ramps.length ? "*(0.5+0.5*cos(PI*(" + maximum(ramps) + ")))" : "";
}
function metrics(log: string) {
  const match = log.match(/\{\s*"input_i"[^}]*\}/);
  if (!match) throw Error("No hay medición de audio.");
  return JSON.parse(match[0]) as Record<string, string>;
}
const loud = "loudnorm=I=-14:TP=-2.1:LRA=11:print_format=json";

// AAC reconstruction can exceed the peak measured on the PCM master. Check
// the actual encoded audio before muxing, retry from PCM only, never transcode
// an existing AAC or reduce the acceptance threshold for the final MP4.
export function mixPasses(integrated: number, peak: number) {
  return (
    Number.isFinite(integrated) &&
    Number.isFinite(peak) &&
    Math.abs(integrated + 14) <= 1 &&
    peak <= -1
  );
}
// A different loudnorm target can change the whole dynamic gain envelope.
// When the decoded AAC has headroom, correct the level on the same PCM
// envelope instead. Leave room for reconstruction and always remeasure.
export function mixTrim(integrated: number, peak: number) {
  if (!Number.isFinite(integrated) || !Number.isFinite(peak)) return;
  const gain = Math.min(-14 - integrated, -1.65 - peak);
  if (Math.abs(gain) > 3 || Math.abs(integrated + gain + 14) > 0.8) return;
  return Number(gain.toFixed(2));
}
async function meter(file: string, filter: string, signal: AbortSignal) {
  return metrics(
    (await ff(["-i", file, "-af", filter, "-f", "null", "-"], signal)).err,
  );
}

const aac = ["-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "192k"];

class MixLevelError extends Error {}

type Reading = { level: number; peak: number };

// A small gain increase can change which transients AAC reconstructs.
// If the two measurements miss opposite limits, try one interior value.
// All trims are absolute changes from the same PCM master.
export function nextRecordingTrim(
  first: Reading,
  second?: Reading & { trim: number },
) {
  const { level, peak } = first;
  if (
    !Number.isFinite(level) ||
    !Number.isFinite(peak) ||
    mixPasses(level, peak)
  )
    return;
  const min = Math.max(-0.5, -15 - level);
  const max = Math.min(0.5, -13 - level, -1 - peak);
  if (min > max) return;
  if (second) {
    if (
      !Number.isFinite(second.level) ||
      !Number.isFinite(second.peak) ||
      mixPasses(second.level, second.peak)
    )
      return;
    if (!(
      (second.trim > 0 && level < -15 && second.peak > -1) ||
      (second.trim < 0 && peak > -1 && second.level < -15)
    ))
      return;
    const edge = second.trim > 0 ? min : max;
    const attempt = Number(((edge + second.trim) / 2).toFixed(2));
    if (
      attempt <= min ||
      attempt >= max ||
      attempt === second.trim ||
      attempt === 0
    )
      return;
    return attempt;
  }
  // Gating can raise the integrated loudness when a quiet interval
  // disappears below the relative threshold.
  const correction =
    level < -15 ? -14.8 - level : level > -13 ? -13.2 - level : 0;
  const trim = Number(
    Math.max(-0.5, Math.min(0.5, correction, -1.25 - peak)).toFixed(2),
  );
  if (trim && Math.abs(level + trim + 14) <= 1 && peak + trim <= -1)
    return trim;
  // A headroom preference can fall outside a narrow but valid interval.
  // Only the remeasured AAC can establish whether this attempt passes.
  const midpoint = Number(((min + max) / 2).toFixed(2));
  if (midpoint && Math.abs(level + midpoint + 14) <= 1 && peak + midpoint <= -1)
    return midpoint;
}

export async function encodeMix(
  mix: string,
  dest: string,
  frames: number,
  signal: AbortSignal,
  reference?: string,
) {
  // A fresh loudnorm on the changed mix can undo the requested gain and
  // raise an unrelated voice instead. Master a 0 dB reference first.
  const filter = await master(reference ?? mix, dest, frames, signal);
  if (!reference) return;
  // Feed loudnorm the reference on the front channels and the edit on
  // the rear pair at negligible power. Both share one dynamic gain and
  // limiter. Extract only the edit and undo the scaling in floating point.
  const bus =
    "[0:a]aformat=sample_fmts=fltp:channel_layouts=stereo[ref];" +
    "[1:a]aformat=sample_fmts=fltp:channel_layouts=stereo,volume=-80dB[edit];" +
    "[ref][edit]join=inputs=2:channel_layout=quad:map=0.0-FL|0.1-FR|1.0-BL|1.1-BR," +
    filter +
    ",pan=stereo|c0=c2|c1=c3,volume=80dB";
  let trim = 0;
  let first: Reading | undefined;
  for (let pass = 0; pass < 3; pass++) {
    const filters = bus + (trim ? ",volume=" + trim + "dB" : "") + "[out]";
    await ff(
      [
        "-i",
        reference,
        "-i",
        mix,
        "-filter_complex",
        filters,
        "-map",
        "[out]",
        ...aac,
        dest,
      ],
      signal,
    );
    const m = await meter(dest, loud, signal);
    const level = Number(m.input_i),
      peak = Number(m.input_tp);
    if (mixPasses(level, peak)) return;
    if (pass === 2) break;
    const next = first
      ? nextRecordingTrim(first, { level, peak, trim })
      : nextRecordingTrim({ level, peak });
    if (next === undefined) break;
    first ??= { level, peak };
    trim = next;
  }
  throw new MixLevelError(
    "No puedo bajar esa toma sin cambiar demasiado el resto de la película. En Montaje prueba una reducción menor o vuelve a 0 dB. Se conserva la exportación anterior.",
  );
}
async function master(
  mix: string,
  dest: string,
  frames: number,
  signal: AbortSignal,
) {
  let target = -14,
    ceiling = -2.1;
  let reuse: { envelope: string; gain: number } | undefined;
  let inputLevel: number | undefined;
  // The third attempt can be the first to leave enough headroom for a
  // measured trim. Complete that one pending correction from PCM. No
  // new loudness target or repeated trim may extend the retry budget.
  for (let pass = 0; pass < 3 || (pass === 3 && reuse); pass++) {
    let envelope: string;
    if (reuse) envelope = reuse.envelope;
    else if (pass && frames <= 90 && inputLevel !== undefined) {
      // Below a three-second loudness window, loudnorm can return the same
      // peak-limited mix for every target. Retry from the measured PCM with
      // sample-compensated lookahead. Decode and check it as usual.
      envelope =
        "aresample=48000,volume=" +
        (-13.7 - inputLevel).toFixed(2) +
        "dB,alimiter=limit=0.68:attack=5:release=70:level=false:latency=true";
    } else {
      const profile =
        "loudnorm=I=" +
        target.toFixed(2) +
        ":TP=" +
        ceiling.toFixed(2) +
        ":LRA=11:print_format=json";
      const m = await meter(mix, profile, signal);
      if (!Number.isFinite(Number(m.input_i)))
        throw new MixLevelError("La mezcla está en silencio.");
      inputLevel = Number(m.input_i);
      envelope =
        profile +
        ":linear=true:measured_I=" +
        m.input_i +
        ":measured_TP=" +
        m.input_tp +
        ":measured_LRA=" +
        m.input_lra +
        ":measured_thresh=" +
        m.input_thresh +
        ":offset=" +
        m.target_offset +
        ",aresample=48000";
    }
    const filter =
      envelope +
      (reuse ? ",volume=" + reuse.gain + "dB" : "") +
      // Dynamic loudnorm can offset timestamps when flushing its last blocks.
      // Restore the exact timeline after resampling, before AAC and QA.
      ",apad,atrim=end_sample=" +
      frames * 1600 +
      ",asetpts=N/SR/TB";
    await ff(["-i", mix, "-af", filter, ...aac, dest], signal);
    const report = await meter(dest, loud, signal);
    const integrated = Number(report.input_i),
      peak = Number(report.input_tp);
    if (mixPasses(integrated, peak)) return filter;
    if (!Number.isFinite(integrated) || !Number.isFinite(peak)) break;
    const gain = mixTrim(integrated, peak);
    if (!reuse && gain != null && gain !== 0) {
      reuse = { envelope, gain };
      continue;
    }
    reuse = undefined;
    if (peak > -1) ceiling = Math.max(-6, ceiling - (peak + 1.65));
    target = Math.max(-16, Math.min(-12, target - 14 - integrated));
  }
  throw new MixLevelError(
    "La mezcla AAC no alcanza el nivel de entrega. Revisa la pista y el sonido original.",
  );
}
function concat(kind: "a" | "r" | "v", segments: readonly unknown[]) {
  return (
    segments.map((_, i) => "[" + kind + i + "]").join("") +
    "concat=n=" +
    segments.length
  );
}

export function trackEncoder(p: Project, tmp: string) {
  const file = (id: string) => artifact(p, id);
  return encodeTrack;
  async function encodeTrack(
    plan: Pick<RenderPlan, "edl" | "musicId" | "archivalSilence">,
    track: string,
    signal: AbortSignal,
  ) {
    const shots = plan.edl.acts.flat(),
      total = plan.edl.durationFrames;
    const mark = plan.edl.keptMoment;
    const cuts = answerAudioCuts(recordingCuts(shots), mark);
    if (plan.archivalSilence) {
      // Only the checked private PCM bed can enter this delivery. Keep its
      // exact sample endpoint in the MP4 edit list, including fractional seconds.
      await ff(
        [
          "-i",
          file(plan.musicId),
          "-map",
          "0:a:0",
          "-af",
          "atrim=end_sample=" + total * 1600,
          ...aac,
          "-movie_timescale",
          "48000",
          track,
        ],
        signal,
      );
      return;
    }
    const audio: string[] = [],
      ag: string[] = [],
      audible: boolean[] = [],
      softened: boolean[] = [];
    const reducedMic = cuts.some(
      (c) => c.keepOriginalAudio && c.originalReduction,
    );
    for (const [i, c] of cuts.entries()) {
      const length = c.outFrame - c.inFrame;
      const ambient =
        !!p.finish?.softenAmbience &&
        !overlapsAnswer(c, mark) &&
        !connectedRecording(cuts, i) &&
        ambientEdge(
          c,
          p.catalog?.clips.find((x) => x.clipId === c.clipId),
        );
      let treatment = "";
      if (c.keepOriginalAudio) {
        const wav = file(c.clipId + ".wav");
        const args = cutInput(wav, c.inFrame, c.outFrame);
        const meter = ambient ? ambienceMeter : "volumedetect";
        const { err } = await ff(
          [...args, "-af", meter, "-f", "null", "-"],
          signal,
        );
        audible[i] = audiblePeak(err);
        if (c.originalReduction && !audible[i])
          throw Error(
            "No detecté sonido suficiente en la toma " +
              (shots.findIndex((shot) => shot.cutId === c.cutId) + 1) +
              ". Vuelve a 0 dB en Montaje o elige otra grabación.",
          );
        if (ambient)
          treatment = ambienceFilter(err, length * 1600, i === cuts.length - 1);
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
      softened[i] = !!treatment;
      ag.push(
        "[" +
          i +
          ":a]apad,atrim=end_sample=" +
          length * 1600 +
          ",asetpts=PTS-STARTPTS" +
          (treatment ||
            edgeFades(
              cuts,
              i,
              ambient || (p.finish?.duckDb === 7 && !c.muteMusic),
              mark,
            )) +
          (reducedMic
            ? ",asplit=2[r" +
              i +
              "][level" +
              i +
              "];[level" +
              i +
              "]anull" +
              recordingLevel(cuts, i, mark)
            : "") +
          "[a" +
          i +
          "]",
      );
    }
    const pauses = musicPauses(shots);
    const windows = ducking(cuts, audible, softened);
    const ramps = windows.map(
      ({ start, end, down = 0.05, up = 0.15 }) =>
        `max(0,min(1,min((t-${start / 30}+0.05)/${down},(${end / 30}+0.15-t)/${up})))`,
    );
    const alpha = maximum(ramps);
    let score =
      "(1-" + (1 - attenuation(p.finish?.duckDb)) + "*(" + alpha + "))";
    if (p.finish?.quietEnding) {
      const { start, end, level } = endingRamp(total, pauses);
      const phase =
        "clip((t-" + start / 30 + ")/" + (end - start) / 30 + ",0,1)";
      score =
        "min(" +
        score +
        "," +
        level +
        "+" +
        (1 - level) / 2 +
        "*(1+cos(PI*" +
        phase +
        ")))";
    }
    const usualScore = score;
    if (p.finish?.quietReturn) {
      const ends = pauses
        .filter(({ end }) => end < total)
        .map(({ end }) => end / 30);
      if (ends.length) {
        // Each completed pause contributes its end in seconds. Future pauses
        // contribute zero. The latest end starts a fresh ceiling on the bed.
        const last = maximum(ends.map((end) => `gte(t,${end})*${end}`));
        const { level, hold, rise } = quietReturn;
        const phase = `clip((t-(${last})-${hold / 30})/${rise / 30},0,1)`;
        const cap = `if(lt(t,${ends[0]}),1,${level}+${(1 - level) / 2}*(1-cos(PI*${phase})))`;
        score = `min(${score},${cap})`;
      }
    }
    const depth = p.finish?.duckDb ?? 14;
    const curves =
      p.finish?.musicBridge && depth
        ? bridgeCurves(
            photoRuns(cuts, p.catalog?.clips ?? []),
            (i) => !!audible[i] && !softened[i],
          )
        : [];
    if (curves.length) score = `min(${score},${bridgeCeiling(curves, depth)})`;
    const closing = closingMix(p.finish, cuts, p.catalog?.clips ?? []);
    const tail =
      closing && audible[closing.before] && !softened[closing.before]
        ? closing
        : undefined;
    // Retain the existing bridges and returns in the mastering reference.
    // Dropping them too can make the edited track miss the loudness window
    // and a second master can undo the quieter chord.
    const referenceScore = tail ? score : usualScore;
    if (tail) {
      const { start, end, level, lift } = tail;
      const phase = `clip((t-${start / 30})/${(end - start) / 30},0,1)`;
      const ceiling = `if(lt(t,${start / 30}),1,${level}+${lift}*pow(sin(PI*${phase}),2))`;
      score = `min(${score},${ceiling})`;
    }
    const anchorBed =
      !reducedMic &&
      (tail ||
        curves.length > 0 ||
        (p.finish?.quietReturn && pauses.some((w) => w.end < total)));
    const reference =
      reducedMic || anchorBed ? join(tmp, "reference.wav") : undefined;
    const original =
      ":v=0:a=1,volume=" +
      attenuation(p.finish?.sourceReduction ?? 0) +
      // Keep filter state across technical act boundaries. Only the
      // original recording enters this filter, before mixing and mastering.
      (p.finish?.reduceWind
        ? ",aformat=sample_fmts=fltp,highpass=f=220:p=2"
        : "");
    ag.push(
      concat("a", cuts) +
        original +
        (anchorBed ? ",asplit=2[orig][baseline]" : "[orig]"),
    );
    if (reducedMic) ag.push(concat("r", cuts) + original + "[baseline]");
    audio.push("-i", file(plan.musicId));
    const source =
      "[" +
      cuts.length +
      ":a]aresample=48000,apad,atrim=end_sample=" +
      total * 1600 +
      ",asetpts=PTS-STARTPTS,asetnsamples=n=240:p=0";
    // Fade the bed, not the last words of a family member.
    const tailSamples =
      p.finish?.dissolve || p.finish?.crossfade ? 21600 : 9600;
    const pauseEdges = bedFilter(plan.edl, pauses);
    const music = (level: string) =>
      "volume='" +
      level +
      pauseEdges +
      "':eval=frame,afade=t=in:ss=0:ns=960,afade=t=out:ss=" +
      (total * 1600 - tailSamples) +
      ":ns=" +
      tailSamples;
    if (anchorBed || tail) {
      ag.push(
        source + ",asplit=2[editedBed][usualBed]",
        "[editedBed]" + music(score) + "[music]",
        "[usualBed]" + music(referenceScore) + "[score]",
      );
    } else {
      ag.push(
        source +
          "," +
          music(score) +
          (reducedMic ? ",asplit=2[music][score]" : "[music]"),
      );
    }
    const combine = "amix=inputs=2:normalize=0:duration=first";
    ag.push("[music][orig]" + combine + "[mix]");
    if (reference) ag.push("[score][baseline]" + combine + "[reference]");
    const mix = join(tmp, "mix.wav");
    const pcm = (label: string, path: string) => [
      "-map",
      label,
      "-c:a",
      "pcm_f32le",
      "-ac",
      "2",
      path,
    ];
    // The mastering reference, when present, is written with the mix.
    await checkSpace(tmp, mixBytes(total) * (reference ? 2 : 1), "mix");
    await ff(
      [
        ...audio,
        "-filter_complex",
        ag.join(";"),
        ...pcm("[mix]", mix),
        ...(reference ? pcm("[reference]", reference) : []),
      ],
      signal,
    );
    if (p.finish?.reduceWind && !reference) {
      // A gust can be much louder than the sound underneath it. Use a
      // sample-compensated limiter on this single recording, keeping the
      // same 48 kHz timeline. Accept only the decoded delivery levels.
      const input = await meter(mix, loud, signal);
      const level = Number(input.input_i);
      if (Number.isFinite(level)) {
        let gain = -14.5 - level;
        for (let attempt = 0; attempt < 2; attempt++) {
          const filter =
            "volume=" +
            gain.toFixed(2) +
            "dB," +
            "aresample=192000,alimiter=limit=0.82:attack=5:release=60:level=false:latency=true," +
            "aresample=48000,apad,atrim=end_sample=" +
            total * 1600 +
            ",asetpts=N/SR/TB";
          await ff(["-i", mix, "-af", filter, ...aac, track], signal);
          const result = await meter(track, loud, signal);
          if (mixPasses(Number(result.input_i), Number(result.input_tp)))
            return;
          const measured = Number(result.input_i);
          if (
            !Number.isFinite(measured) ||
            measured >= -15 ||
            Number(result.input_tp) > -1
          )
            break;
          // Compensate only the measured deficit. Avoid pumping a quiet
          // recording through a series of increasingly hard limiters.
          gain += Math.min(3, -14 - measured);
        }
      }
    }
    try {
      await encodeMix(mix, track, total, signal, reference);
    } catch (error) {
      if (!anchorBed || !(error instanceof MixLevelError)) throw error;
      // A short film can consist almost entirely of capped entrances. Keep
      // its audible mix and normal delivery checks when the usual envelope
      // cannot deliver it. The stricter per-recording contract never falls back.
      await encodeMix(mix, track, total, signal);
    }
  }
}

// An RMS thumbnail cannot tell an even sound from a train of very short
// peaks. Run the same bounded soundtrack through AAC before promising it.
// The worker owns tmp and releases both the PCM and the trial on exit.
export async function canDeliverRecording(
  p: Project,
  tmp: string,
  edl: Edl,
  musicId: string,
  signal: AbortSignal,
) {
  try {
    await trackEncoder(p, tmp)(
      { edl, musicId },
      join(tmp, "audition.m4a"),
      signal,
    );
    return true;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof MixLevelError) return false;
    throw error;
  }
}

export function FfmpegEngineLive(p: Project, tmp: string, picture?: string) {
  const file = (id: string) => artifact(p, id);
  async function still(plan: RenderPlan, frame: number, signal: AbortSignal) {
    for (const c of pictureCuts(plan.edl.acts.flat(), plan.sources)) {
      const length = c.outFrame - c.inFrame;
      if (frame < length) {
        const id =
          hash([
            c.clipId,
            frame + c.inFrame,
            "still4",
            ...sampleInput(p, c.clipId, c.sourceId),
            p.evidence?.[c.clipId]?.encoder,
          ]) + ".jpg";
        if (!sampleHit(p, existsSync(file(id)))) {
          await ff(
            [
              "-ss",
              String((c.inFrame + frame) / 30),
              "-i",
              file(c.sourceId),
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
    if (picture) validateAudioPlan(p, plan);
    else {
      const cached = await findRender(p, plan, signal);
      if (cached) return cached;
    }
    const id = hash([p.run.renderKey, p.run.backend]) + ".mp4";
    const video: string[] = [],
      vg: string[] = [];
    const pictures = pictureCuts(cuts, plan.sources);
    for (const [i, c] of pictures.entries()) {
      const length = c.outFrame - c.inFrame;
      video.push(
        "-ss",
        String(c.inFrame / 30),
        "-threads",
        "1",
        "-i",
        file(c.sourceId),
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
    }
    const track = join(tmp, "encoded.m4a");
    await trackEncoder(p, tmp)(plan, track, signal);
    const prior = picture ? undefined : await previousPicture(p, plan, signal);
    const master = picture ?? prior;
    p.run.pictureReuse = !!prior;
    const look = prior ? "" : finishFilters(p.finish, plan, tmp);
    vg.push(
      concat("v", pictures) + ":v=1:a=0" + (look ? "," + look : "") + "[out]",
    );
    const onFrame = frameProgress(total, (done) => {
      p.run.frameProgress = { done, total };
      p.run.progress = 70 + Math.floor((21 * done) / total);
    });
    if (master)
      await ff(
        [
          "-i",
          master,
          "-i",
          track,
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
          "-c:a",
          "copy",
          ...(plan.archivalSilence ? ["-movie_timescale", "48000"] : []),
          ...privateTags,
          "-movflags",
          "+faststart",
          join(tmp, id),
        ],
        signal,
        onFrame,
      );
    else
      await ff(
        [
          ...video,
          "-i",
          track,
          "-filter_complex",
          vg.join(";"),
          "-map",
          "[out]",
          "-map",
          pictures.length + ":a",
          "-c:a",
          "copy",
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
          ...(plan.archivalSilence ? ["-movie_timescale", "48000"] : []),
          ...privateTags,
          "-movflags",
          "+faststart",
          join(tmp, id),
        ],
        signal,
        onFrame,
      );
    return keepMovie(p, join(tmp, id), signal);
  }
  const wrap = (task: (signal: AbortSignal) => Promise<string>) =>
    Effect.tryPromise({
      try: task,
      catch: (e) =>
        e instanceof StorageError
          ? e
          : isStorageFailure(e)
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
  target: {
    width: number;
    height: number;
    archivalSilence?: true;
    checkMetadata?: boolean;
  } = {
    width: 1920,
    height: 1080,
  },
  notify?: (frame: number) => void,
) {
  const info = await probe(path, signal);
  if (target.checkMetadata && !viewingTags(info))
    throw Error("La película contiene datos de origen. Vuelve a exportar.");
  const { video, audio, fps, streams } = info;
  if (!video) throw Error("No se encontró imagen.");
  const { width, height, codec_name: codec } = video;
  const frames = Number(video.nb_frames);
  const compatible =
    codec === "h264" &&
    audio?.codec_name === "aac" &&
    audio.channels === 2 &&
    audio.sample_rate === "48000" &&
    video.pix_fmt === "yuv420p" &&
    fps === 30 &&
    width === target.width &&
    height === target.height;
  const progress = notify ? frameProgress(expected, notify) : undefined;
  let passed = false;
  let lufs: number | null = null;
  let peakDbtp: number | null = null;
  let silenceCheck;
  if (target.archivalSilence) {
    let digitalZero = false,
      samplesPerChannel = 0;
    if (compatible && streams.length === 2) {
      // Compare native decoded samples before any quantisation or downmix.
      // Channel 1 flags any nonzero input on either channel. Channel 2 flags
      // gaps/overlaps relative to the continuous 48 kHz presentation clock.
      const filter =
        "aeval=exprs='1-eq(val(0),0)*eq(val(1),0)|gte(abs(n-t*s),0.5)':c=stereo," +
        "astats=measure_perchannel=Max_level:measure_overall=Number_of_samples";
      const { err, out } = await ff(
        [
          "-xerror",
          "-err_detect",
          "explode",
          "-i",
          path,
          "-map",
          "0:" + video.index,
          "-map",
          "0:" + audio.index,
          "-af",
          filter,
          "-fps_mode",
          "passthrough",
          "-f",
          "null",
          "-",
        ],
        signal,
        progress ?? (() => {}),
      );
      const flags = [
        ...err.matchAll(/^\[Parsed_astats_\d+ @ [^\]]+\] Max level: (\S+)$/gm),
      ].map((m) => Number(m[1]));
      samplesPerChannel = Number(
        err.match(
          /^\[Parsed_astats_\d+ @ [^\]]+\] Number of samples: (\d+)$/m,
        )?.[1] ?? 0,
      );
      digitalZero =
        flags.length === 2 && flags[0] === 0 && samplesPerChannel > 0;
      const decodedFrames = Number(
        [...out.matchAll(/^frame=\s*(\d+)$/gm)].at(-1)?.[1],
      );
      const samples = expected * 1600;
      passed =
        digitalZero &&
        flags[1] === 0 &&
        decodedFrames === expected &&
        frames === expected &&
        video.start_pts === 0 &&
        audio.start_pts === 0 &&
        Math.abs(Number(video.duration) - expected / 30) < 0.000001 &&
        audio.time_base === "1/48000" &&
        audio.duration_ts === samples &&
        completeSilentSamples(samplesPerChannel, frames);
    }
    silenceCheck = { digitalZero, samplesPerChannel };
  } else {
    const m = metrics(
      (
        await ff(
          ["-xerror", "-i", path, "-af", loud, "-f", "null", "-"],
          signal,
          progress,
        )
      ).err,
    );
    const level = Number(m.input_i),
      peak = Number(m.input_tp);
    lufs = Number.isFinite(level) ? level : null;
    peakDbtp = Number.isFinite(peak) ? peak : null;
    passed =
      compatible &&
      Math.abs(Number(video.start_time) - Number(audio.start_time)) <= 1 / 30 &&
      Math.abs(Number(video.duration) - Number(audio.duration)) <= 1 / 30 &&
      Math.abs(frames - expected) <= 1 &&
      Math.abs(Number(audio.duration) - expected / 30) < 0.034 &&
      mixPasses(level, peak);
  }
  return {
    sha256: await fingerprint(path, signal),
    frames,
    width,
    height,
    fps,
    codec,
    hasAudio: !!audio,
    decoded: !target.archivalSilence || !!silenceCheck?.samplesPerChannel,
    ...(silenceCheck ? { archivalSilence: silenceCheck } : {}),
    lufs,
    peakDbtp,
    passed,
  };
}
