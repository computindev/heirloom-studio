import { setMusicPassage } from "../src/mix";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { answerChoices, keepShot } from "../src/kept-moment";
import type { Piece } from "../src/arrange";
import type { Edl, KeptMoment, RenderPlan } from "../src/schemas/contracts";
import { scores } from "../src/scores";
import { compile, withMoment } from "../src/server/editorial/bounds";
import { RenderEngine } from "../src/server/effect/services";
import { artifact } from "../src/server/jobs/db";
import { writeScore } from "../src/server/media/score";
import { FfmpegEngineLive, verify } from "../src/server/render/ffmpeg";
import { captionProject } from "./caption-project";

// Frame windows refer to the 48 kHz stereo float mix before programme mastering.
const window = (pcm: Buffer, first: number, end: number) =>
  pcm.subarray(first * 1600 * 8, end * 1600 * 8);
const ffmpeg = (...args: string[]) =>
  execFileSync("ffmpeg", ["-v", "error", "-filter_threads", "1", ...args], {
    maxBuffer: 8_000_000,
  });
const decode = (file: string) => ffmpeg("-i", file, "-vn", "-f", "f32le", "-");

const voice = (
  inFrame: number,
  outFrame: number,
  mix?: Partial<Piece>,
): Piece => ({
  clipId: "voice",
  inFrame,
  outFrame,
  keepOriginalAudio: true,
  ...mix,
});

// Every cut of the original occupies the same movie frames. Moving a trim
// boundary merely trades an exterior handle for an equal length of picture.
function edition(pieces: Piece[], crossActs = false) {
  const first = pieces[0],
    last = pieces.at(-1)!;
  const lead = {
    clipId: "intro",
    inFrame: 0,
    outFrame: 60 + first.inFrame,
    keepOriginalAudio: false,
  };
  const tail = { ...lead, inFrame: 60 + last.outFrame, outFrame: 300 };
  return crossActs
    ? [[lead, first], pieces.slice(1, -1), [last, tail]]
    : [[lead], pieces, [tail]];
}

test("a scored answer retains its edge samples, silent pause and authored mix across trims and act splits", async () => {
  const p = captionProject(null, {
    voice: [
      { inFrame: 30, outFrame: 65 },
      { inFrame: 90, outFrame: 150 },
    ],
  });
  const catalog = p.catalog!,
    clip = catalog.clips[0];
  p.finish = {
    title: "",
    credit: "",
    color: "natural",
    dissolve: false,
    duckDb: 7,
  };
  p.run.effective = "ffmpeg";
  const total = 300,
    signal = new AbortController().signal;
  const dir = artifact(p, "");
  mkdirSync(dir, { recursive: true });
  const source = join(dir, "voice.wav");
  const markFor = (pieces: Piece[]) => {
    const acts = edition(pieces);
    const [mark] = answerChoices(acts.flat(), 1, clip);
    expect(mark).toBeDefined();
    return mark;
  };
  async function render(name: string, acts: Piece[][], mark?: KeptMoment) {
    const edl: Edl = withMoment(compile({ acts }, catalog, 3), catalog, mark);
    expect(edl.durationFrames).toBe(total);
    const plan: RenderPlan = {
      edl,
      musicId: "score.wav",
      mixId: "answer-test",
      width: 1920,
      height: 1080,
      sources: ["intro", "voice"].map((clipId) => ({
        clipId,
        sourceId: "slate.mp4",
      })),
    };
    const tmp = join(dir, name);
    mkdirSync(tmp);
    const id = await Effect.runPromise(
      Effect.gen(function* () {
        return yield* (yield* RenderEngine).render(plan);
      }).pipe(Effect.provide(FfmpegEngineLive(p, tmp))),
    );
    return {
      pcm: decode(join(tmp, "mix.wav")),
      movie: join(dir, id),
      key: p.run.renderKey,
    };
  }
  try {
    await writeScore(scores[0], total, join(dir, "score.wav"), signal);
    ffmpeg(
      "-f",
      "lavfi",
      "-i",
      "color=s=96x64:r=30:d=10",
      "-c:v",
      "libx264",
      "-threads",
      "1",
      join(dir, "slate.mp4"),
    );
    // Distinct stereo carriers start at full amplitude on both edges. The
    // middle 25 frames are digital silence, long enough for an ordinary duck to release.
    const gate = "(between(n,48000,103999)+between(n,144000,239999))";
    const tone = (hz: number) => gate + "*0.018*cos(2*PI*" + hz + "*t)";
    ffmpeg(
      "-f",
      "lavfi",
      "-i",
      `aevalsrc='${tone(960)}|${tone(1350)}':s=48000:d=6`,
      "-c:a",
      "pcm_f32le",
      source,
    );
    const handles = [voice(0, 180)],
      tight = [voice(30, 150)],
      mark = markFor(handles);
    const padded = await render("padded", edition(handles), mark);
    const ordinary = await render("ordinary", edition(tight));
    const exactShot = await render(
      "exact-shot",
      edition(tight),
      keepShot(tight[0], catalog),
    );
    expect(exactShot.key).toBe(ordinary.key);
    expect(exactShot.pcm.equals(ordinary.pcm)).toBe(true);
    const trimmed = await render("trimmed", edition(tight), mark);
    const shortHandles = await render(
      "short-handles",
      edition([voice(29, 151)]),
      mark,
    );
    const mic = decode(source);
    const protectedPcm = window(padded.pcm, 90, 210);
    for (const result of [trimmed, shortHandles])
      expect(window(result.pcm, 90, 210).equals(protectedPcm)).toBe(true);
    expect(trimmed.key).not.toBe(ordinary.key);
    // On these two frames the score is at its fixed −7 dB duck. Subtract
    // its known samples to measure the microphone independently at both edges.
    const bed = decode(join(dir, "score.wav"));
    function micLevel(pcm: Buffer, frame: number) {
      let actual = 0,
        original = 0;
      for (let i = frame * 1600 * 2; i < (frame + 1) * 1600 * 2; i++) {
        actual +=
          (pcm.readFloatLE(i * 4) - bed.readFloatLE(i * 4) * 10 ** (-7 / 20)) **
          2;
        original += mic.readFloatLE((i - 60 * 1600 * 2) * 4) ** 2;
      }
      return 10 * Math.log10(actual / original);
    }
    for (const frame of [90, 209]) {
      expect(micLevel(trimmed.pcm, frame)).toBeCloseTo(0, 4);
      expect(micLevel(ordinary.pcm, frame)).toBeLessThan(-12);
    }

    // A laugh and the breath after it live inside the camera take. Only the
    // bed changes, including when a picture edit crosses the pause.
    const interval = { inFrame: 56, outFrame: 94 };
    const pauseMix = async (name: string, acts: Piece[][]) => {
      const paused = setMusicPassage(acts, 1, interval);
      const [mark] = answerChoices(paused.flat(), 1, clip);
      return render(name, paused, mark);
    };
    const within = await pauseMix("inside-one-shot", edition(tight));
    const crossing = await pauseMix(
      "inside-three-acts",
      edition([voice(30, 65), voice(65, 90), voice(90, 150)], true),
    );
    expect(within.key).not.toBe(trimmed.key);
    // Floating-point PCM can encode either sign of digital zero.
    const heard = window(within.pcm, 116, 154);
    const dryPassage = window(mic, 56, 94);
    let peakError = 0;
    for (let i = 0; i < heard.length; i += 4)
      peakError = Math.max(
        peakError,
        Math.abs(heard.readFloatLE(i) - dryPassage.readFloatLE(i)),
      );
    expect(peakError).toBe(0);
    expect(window(within.pcm, 0, 105).equals(window(trimmed.pcm, 0, 105))).toBe(
      true,
    );
    expect(
      window(within.pcm, 173, total).equals(window(trimmed.pcm, 173, total)),
    ).toBe(true);
    expect(crossing.pcm.equals(within.pcm)).toBe(true);
    expect(
      window(trimmed.pcm, 116, 154).equals(window(within.pcm, 116, 154)),
    ).toBe(false);

    const plainSplit = await render(
      "split-score",
      edition([voice(30, 65), voice(65, 90), voice(90, 150)], true),
      mark,
    );
    expect(plainSplit.pcm.equals(trimmed.pcm)).toBe(true);

    // Muting a neighbouring picture ramps the piano inside the words.
    // New marks refuse that change. A mark made after the two mutes and
    // an older mark without stored edges must both reproduce that mix.
    const outerPauses = edition(tight);
    outerPauses[0][0] = { ...outerPauses[0][0], muteMusic: true };
    outerPauses[2][0] = { ...outerPauses[2][0], muteMusic: true };
    await expect(render("blocked", outerPauses, mark)).rejects.toMatchObject({
      _tag: "EdlValidationError",
      reason: expect.stringContaining("respuesta protegida"),
    });
    const [afterPauses] = answerChoices(outerPauses.flat(), 1, clip);
    expect(afterPauses.scoreEdges).toEqual({ previous: 0, next: 0 });
    const pausedBed = await render("outer-pauses", outerPauses, afterPauses);
    const { scoreEdges: _, ...legacy } = mark;
    const older = await render("legacy-edges", outerPauses, legacy);
    expect(pausedBed.pcm.equals(older.pcm)).toBe(true);
    const block = 240 * 8;
    const word = window(pausedBed.pcm, 90, 210);
    const dry = window(mic, 30, 150);
    expect(word.subarray(0, block).equals(dry.subarray(0, block))).toBe(true);
    expect(word.subarray(-block).equals(dry.subarray(-block))).toBe(true);
    expect(word.equals(protectedPcm)).toBe(false);
    expect(
      window(pausedBed.pcm, 112, 142).equals(window(trimmed.pcm, 112, 142)),
    ).toBe(true);

    // Exterior gain edits may meet either protected edge. Move their 5 ms
    // smoothing onto the outside part of that continuous recording.
    const low = { originalReduction: 6 } as const;
    const quietMark = markFor([voice(0, 180, low)]);
    const quiet = await render(
      "quiet",
      edition([voice(0, 180, low)]),
      quietMark,
    );
    const neighbors = await render(
      "neighbors",
      edition([voice(0, 30), voice(30, 150, low), voice(150, 180)]),
      quietMark,
    );
    expect(
      window(neighbors.pcm, 90, 210).equals(window(quiet.pcm, 90, 210)),
    ).toBe(true);
    // Preserve an actual change of level and score silence at source frame
    // 120 while splitting the quieter first take through its silent interior.
    const last = voice(120, 150, { muteMusic: true });
    const mixed = [voice(30, 120, low), last],
      mixedMark = markFor(mixed);
    expect(mixedMark.answer?.mixChanges).toEqual([
      { at: 120, muteMusic: true },
    ]);
    const joined = await render("joined", edition(mixed), mixedMark);
    const split = await render(
      "split",
      edition(
        [voice(30, 65, low), voice(65, 90, low), voice(90, 120, low), last],
        true,
      ),
      mixedMark,
    );
    expect(split.pcm.equals(joined.pcm)).toBe(true);
    expect(micLevel(split.pcm, 155)).toBeCloseTo(-6, 4);
    expect(decode(split.movie).equals(decode(joined.movie))).toBe(true);
    // The muted last part must contain precisely the unattenuated source.
    expect(window(split.pcm, 185, 210).equals(window(mic, 125, 150))).toBe(
      true,
    );
    const report = await verify(split.movie, total, signal, {
      width: 96,
      height: 64,
    });
    expect(report).toMatchObject({ passed: true, frames: total });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
