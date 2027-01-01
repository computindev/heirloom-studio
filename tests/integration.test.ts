import { test, expect } from "vitest";
import { fixture } from "./fixtures";
import { join, dirname } from "node:path";
import { statSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { clean } from "../src/arrange";
test("FFmpeg, recuperación de reserva, cancelación, QA y publicación", async () => {
  const env = fixture();
  Object.assign(process.env, env);
  const { claim, sources, get, command, update, folder, mediaFile } =
    await import("../src/server/jobs/db");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const { folders, music } = sources();
  const order = {
    commandId: "c",
    action: "create",
    name: "Vídeo",
    folderId: folders[0].id,
    musicId: music[0].id,
    targetFrames: 180,
  };
  const receipt = command(order);
  expect(command(order)).toEqual(receipt);
  expect(() => command({ ...order, name: "Cambio" })).toThrow();
  const first = claim()!;
  expect(claim()).toBeUndefined();
  const base = { projectId: first.id, expectedRevision: 1 };
  command({
    ...base,
    action: "cancel",
    commandId: "cancel",
    runId: first.run.id,
  });
  expect(update(first, "succeeded")).toBe(false);
  command({
    ...base,
    action: "retry",
    commandId: "again",
    runId: first.run.id,
  });
  const job = claim()!;
  await processJob(job);
  const p = get(job.id);
  expect(p.run.status, p.run.error).toBe("succeeded");
  expect(p.excluded).toHaveLength(2);
  expect(p.qa?.checks).toHaveLength(9);
  expect(p.qa?.final).toMatchObject({
    width: 1920,
    height: 1080,
    frames: 180,
    passed: true,
  });
  const dest = join(folder(p), "output/final.mp4");
  expect(statSync(dest).ino).toBe(statSync(mediaFile(p, p.output!.id)!).ino);
  command({ ...base, action: "render", commandId: "rerun" });
  const old = claim()!;
  const recorded = p
    .edl!.acts.flat()
    .find((cut) =>
      p.catalog!.clips.some(
        (clip) => clip.clipId === cut.clipId && clip.hasAudio,
      ),
    )!;
  const edit = {
    ...base,
    commandId: "cut",
    action: "edit",
    cutId: recorded.cutId,
    change: { op: "audio", keep: !recorded.keepOriginalAudio },
  };
  command(edit);
  expect(() => command({ ...edit, commandId: "stale" })).toThrow();
  expect(update(old, "succeeded")).toBe(false);
  expect(get(p.id).output?.revision).toBe(1);
  const revised = claim()!;
  await processJob(revised);
  const afterEdit = get(p.id);
  expect(afterEdit.output?.revision).toBe(2);
  expect(get(p.id).qa?.final?.sha256).not.toBe(p.qa?.final?.sha256);
  command({
    projectId: p.id,
    expectedRevision: 2,
    action: "direct",
    commandId: "director",
  });
  await processJob(claim()!);
  expect(get(p.id).proposal?.revision).toBe(3);
  expect(get(p.id).proposalId).toBeTruthy();
  expect(get(p.id).proposalSource).toBe("director");
  expect(get(p.id).edl?.revision).toBe(2);
  command({
    projectId: p.id,
    expectedRevision: 2,
    action: "discard",
    commandId: "discard",
    proposalId: get(p.id).proposalId,
  });
  expect(get(p.id).proposal).toBeUndefined();
  command({
    projectId: p.id,
    expectedRevision: 2,
    action: "render",
    engine: "bloodshot",
    commandId: "fallback",
  });
  const binary = process.env.BLOODSHOT_PATH;
  process.env.BLOODSHOT_PATH = join(env.WORKSPACE_ROOT, "missing");
  await processJob(claim()!);
  expect(get(p.id).run.effective).toBe("ffmpeg");
  const recovered = get(p.id);
  expect(recovered.run.fallback).toBeTruthy();
  expect(recovered.output?.receipt).toMatchObject({
    requested: "bloodshot",
    effective: "ffmpeg",
    fallback: recovered.run.fallback,
  });
  expect(recovered.qa?.engine).toBe("ffmpeg");
  expect(recovered.qa?.checks).toEqual(afterEdit.qa?.checks);
  expect(recovered.output?.receipt?.final.passed).toBe(true);
  // A later QA-only job must not rewrite the published engine or final measurements.
  command({
    projectId: p.id,
    expectedRevision: 2,
    action: "qa",
    commandId: "review-only",
  });
  await processJob(claim()!);
  expect(get(p.id).qa?.final).toBeNull();
  expect(get(p.id).output).toEqual(recovered.output);
  if (binary) process.env.BLOODSHOT_PATH = binary;
  else delete process.env.BLOODSHOT_PATH;
  const oversized = command({ ...order, commandId: "long", targetFrames: 930 });
  await processJob(claim(oversized.projectId)!);
  const failed = get(oversized.projectId);
  expect(failed.run.status).toBe("failed");
  expect(failed.musicFrames).toBe(300);
  expect(failed.usage).toEqual([]);
  command({
    action: "shorterTarget",
    commandId: "reduce",
    projectId: failed.id,
    expectedRevision: 1,
    targetFrames: 180,
  });
  await processJob(claim(failed.id)!);
  expect(get(failed.id).output).toMatchObject({ revision: 2, frames: 180 });
  const source = get(failed.id);
  const original = mediaFile(source, source.output!.id)!;
  const visual = (file: string) =>
    execFileSync(
      "ffmpeg",
      [
        "-loglevel",
        "error",
        "-i",
        file,
        "-map",
        "0:v:0",
        "-c:v",
        "copy",
        "-f",
        "hash",
        "-hash",
        "sha256",
        "-",
      ],
      { encoding: "utf8" },
    );
  const remix = {
    projectId: source.id,
    expectedRevision: 2,
    commandId: "remix",
    action: "save",
    draft: { acts: clean(source.edl!) },
    finish: {
      color: "natural",
      title: "",
      credit: "",
      dissolve: false,
      quietEnding: true,
    },
  };
  command(remix);
  await processJob(claim(source.id)!);
  const quiet = get(source.id);
  expect(quiet.run.status, quiet.run.error).toBe("succeeded");
  expect(quiet.output?.receipt).toMatchObject({
    reuse: false,
    pictureReuse: true,
    final: { passed: true },
  });
  expect(quiet.output?.id).not.toBe(source.output?.id);
  expect(quiet.output?.receipt?.final.sha256).not.toBe(
    source.output?.receipt?.final.sha256,
  );
  expect(visual(mediaFile(quiet, quiet.output!.id)!)).toEqual(visual(original));
  command({
    ...remix,
    commandId: "title",
    expectedRevision: 3,
    finish: { ...remix.finish, title: "Toda una vida" },
  });
  await processJob(claim(source.id)!);
  const title = get(source.id);
  expect(title.run.status, title.run.error).toBe("succeeded");
  expect(title.output?.receipt?.pictureReuse).toBe(false);
  expect(visual(mediaFile(title, title.output!.id)!)).not.toEqual(
    visual(original),
  );
  rmSync(dirname(env.WORKSPACE_ROOT), { recursive: true, force: true });
});

test("la interrupción detiene FFmpeg durante una decodificación real", async () => {
  const { mkdtempSync, existsSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { setTimeout: pause } = await import("node:timers/promises");
  const { ff } = await import("../src/server/media/process");
  const dir = mkdtempSync(join(tmpdir(), "hs-abort-"));
  const log = join(dir, "progress.txt");
  const stop = new AbortController();
  try {
    const job = ff(
      [
        "-stats_period",
        "0.1",
        "-progress",
        log,
        "-re",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=d=15:s=160x90:r=30",
        "-f",
        "null",
        "-",
      ],
      stop.signal,
    );
    await expect
      .poll(() => existsSync(log) && statSync(log).size > 0, { timeout: 5000 })
      .toBe(true);
    stop.abort();
    await expect(job).rejects.toBeDefined();
    const size = statSync(log).size;
    await pause(450);
    expect(statSync(log).size).toBe(size);
  } finally {
    stop.abort();
    rmSync(dir, { recursive: true, force: true });
  }
});

import type { Edl, RenderPlan } from "../src/schemas/contracts";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
test("la pista cae a cero entre cortes y vuelve después, también entre bloques de audio", async () => {
  const { bedFilter } = await import("../src/server/render/ffmpeg");
  const plan = {
    acts: [false, true, false].map((muteMusic) => [
      { inFrame: 0, outFrame: 61, muteMusic },
    ]),
  } as unknown as Edl;
  const pcm = execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "aevalsrc=0.4:s=48000:d=6.1",
    "-af",
    "asetnsamples=n=240:p=0,volume='1" + bedFilter(plan) + "':eval=frame",
    "-f",
    "s16le",
    "-",
  ]);
  const value = (frame: number) => pcm.readInt16LE(frame * 1600 * 2);
  expect(value(40)).toBeGreaterThan(12000);
  expect(value(56)).toBeGreaterThan(5000);
  expect(value(56)).toBeLessThan(7500);
  expect(pcm.subarray(61 * 3200, 122 * 3200).every((n) => n === 0)).toBe(true);
  expect(value(131)).toBeLessThan(7500);
  expect(value(141)).toBe(value(40));
});
test("Silero en CPU local no confunde las tres piezas de Walzer con conversación", async () => {
  const { analyzeSpeech } = await import("../src/server/media/speech");
  const temp = mkdtempSync(join(tmpdir(), "heirloom-vad-"));
  try {
    for (const name of ["tender", "play", "memory"]) {
      const found = await analyzeSpeech(
        "public/music/walzer-" + name + ".m4a",
        360,
        temp,
        new AbortController().signal,
      );
      expect(found).toEqual([]);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}, 30000);
test("el máster AAC conserva los 388 fotogramas de una versión ampliada", async () => {
  const { encodeMix } = await import("../src/server/render/ffmpeg");
  const temp = mkdtempSync(join(tmpdir(), "heirloom-mix-"));
  try {
    const input = join(temp, "mix.wav"),
      output = join(temp, "encoded.m4a");
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=400:r=48000:d=13",
      "-af",
      "atrim=end_sample=620800,volume='if(between(t,4,4.05),6,0.7)':eval=frame",
      "-ac",
      "2",
      input,
    ]);
    await encodeMix(input, output, 388, new AbortController().signal);
    const t = Number(
      execFileSync(
        "ffprobe",
        [
          "-v",
          "error",
          "-show_entries",
          "stream=duration",
          "-of",
          "csv=p=0",
          output,
        ],
        { encoding: "utf8" },
      ),
    );
    expect(Math.abs(t - 388 / 30)).toBeLessThan(0.002);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}, 30000);

test("continuidad de una grabación partida con niveles distintos, en ambos canales", async () => {
  const { recordingLevel } = await import("../src/server/render/ffmpeg");
  const frames = 21;
  const samples = frames * 1600;
  const cuts = ([6, 9, undefined] as const).map((originalReduction, i) => ({
    clipId: "one",
    cutId: "cut" + i,
    locked: false,
    inFrame: frames * i,
    outFrame: frames * (i + 1),
    keepOriginalAudio: true,
    ...(originalReduction && { originalReduction }),
  }));
  const level = recordingLevel(cuts, 1);
  expect(recordingLevel(cuts, 0)).toMatch(/^,volume=/);
  expect(recordingLevel(cuts, 2)).toBe("");
  const output = execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "aevalsrc=0.75|-0.2:s=48000:d=0.7",
    "-af",
    "anull" + level,
    "-f",
    "f32le",
    "-",
  ]);
  expect(output.length).toBe(samples * 8);
  // At the seam each side has its neighbour's gain. Inside the cut,
  // the first and last 5 ms bridge to the selected level exactly once.
  const gain = (db: number) => 10 ** (-db / 20);
  for (const [frame, factor] of [
    [0, gain(6)],
    [120, (gain(6) + gain(9)) / 2],
    [240, gain(9)],
    [samples / 2, gain(9)],
    [samples - 241, gain(9)],
    [samples - 121, (gain(9) + 1) / 2],
    [samples - 1, 1],
  ]) {
    expect(output.readFloatLE(frame * 8)).toBeCloseTo(0.75 * factor, 5);
    expect(output.readFloatLE(frame * 8 + 4)).toBeCloseTo(-0.2 * factor, 5);
  }
  const detached = [
    { ...cuts[0], keepOriginalAudio: false },
    cuts[1],
    { ...cuts[2], inFrame: frames * 2 + 1 },
  ];
  expect(recordingLevel(detached, 1)).toMatch(/^,volume=/);
});

test("el nivel de una sola toma sobrevive al AAC y no amplifica el resto para compensarlo", async () => {
  const { encodeMix } = await import("../src/server/render/ffmpeg");
  const temp = mkdtempSync(join(tmpdir(), "heirloom-relative-level-"));
  const ff = (...args: string[]) =>
    execFileSync(
      "ffmpeg",
      ["-y", "-loglevel", "error", "-filter_threads", "1", ...args],
      { maxBuffer: 4 * 1024 * 1024 },
    );
  const reference = join(temp, "reference.wav"),
    baseline = join(temp, "first.m4a"),
    mix = join(temp, "mix.wav"),
    out = join(temp, "final.m4a");
  const signal = new AbortController().signal;
  // Distinct left/right frequencies catch swapped channels or reference leakage.
  // The middle recording is deliberately quieter than both neighbours.
  function input(file: string, reduction: number, dominant = false) {
    const middle = (dominant ? 0.42 : 0.06) * 10 ** (-reduction / 20);
    const outside = dominant ? 0.012 : 0.2;
    const tone = (hz: number) =>
      "if(between(t,3,5.99999)," +
      middle +
      "," +
      outside +
      ")*sin(2*PI*t*" +
      hz +
      ")";
    ff(
      "-f",
      "lavfi",
      "-i",
      "aevalsrc='" + tone(540) + "|" + tone(900) + "':s=48000:d=9",
      "-c:a",
      "pcm_f32le",
      file,
    );
  }
  function levels(path: string) {
    const audio = ff("-i", path, "-f", "f32le", "-");
    const at = (sec: number, hz: number, channel: number) => {
      let energy = 0;
      for (let n = 0; n < 48000; n++)
        energy +=
          audio.readFloatLE((sec * 48000 + n) * 8 + channel * 4) *
          Math.sin((2 * Math.PI * n * hz) / 48000);
      return 20 * Math.log10(Math.abs(energy) / 24000);
    };
    return [
      at(1, 540, 0),
      at(4, 540, 0),
      at(4, 900, 1),
      at(7, 900, 1),
      at(4, 900, 0),
    ];
  }
  try {
    input(reference, 0);
    await encodeMix(reference, baseline, 270, signal);
    const before = levels(baseline);
    for (const db of [6, 9]) {
      input(mix, db);
      await encodeMix(mix, out, 270, signal, reference);
      const current = levels(out);
      expect(Math.abs(current[0] - before[0])).toBeLessThan(0.65);
      expect(Math.abs(current[3] - before[3])).toBeLessThan(0.65);
      for (const i of [1, 2])
        expect(Math.abs(current[i] - before[i] + db)).toBeLessThan(0.65);
      expect(current[4]).toBeLessThan(current[1] - 30);
    }
    // A dominant crowd cannot be attenuated without falling outside the
    // loudness contract. A fresh independent normalization would cancel it.
    input(reference, 0, true);
    input(mix, 9, true);
    await expect(encodeMix(mix, out, 270, signal, reference)).rejects.toThrow(
      /0 dB/,
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
test("a short piano phrase survives AAC delivery at the original sample position", async () => {
  const { encodeMix } = await import("../src/server/render/ffmpeg");
  const { writeScore } = await import("../src/server/media/score");
  const { scores } = await import("../src/scores");
  const dir = mkdtempSync(join(tmpdir(), "short-aac-"));
  const signal = new AbortController().signal;
  try {
    // The eight-second Nostalgia phrase on FFmpeg 6 and 7 reaches a
    // correctable level only on the third loudness profile.
    for (const [frames, mood] of [
      [65, scores[0]],
      [73, scores[0]],
      [135, scores[0]],
      [240, scores[2]],
    ] as const) {
      const original = join(dir, frames + ".wav");
      const mix = join(dir, "mix.wav");
      const output = join(dir, "short.m4a");
      await writeScore(mood, frames, original, signal);
      execFileSync("ffmpeg", [
        "-y",
        "-v",
        "error",
        "-i",
        original,
        "-af",
        // Match the editor's floating-point bed before the fades. Applying
        // afade to the score's integer samples changes AAC reconstruction.
        (frames === 240 ? "aformat=sample_fmts=fltp," : "") +
          "afade=t=in:ss=0:ns=960,afade=t=out:ss=" +
          (frames * 1600 - 9600) +
          ":ns=9600",
        "-c:a",
        "pcm_f32le",
        mix,
      ]);
      await encodeMix(mix, output, frames, signal);
      const source = (path: string) => {
        const b = execFileSync(
          "ffmpeg",
          [
            "-v",
            "error",
            "-i",
            path,
            "-f",
            "f32le",
            "-ac",
            "1",
            "-ar",
            "48000",
            "-",
          ],
          { maxBuffer: (frames * 1600 + 2048) * 4 },
        );
        return new Float32Array(b.buffer, b.byteOffset, b.length / 4);
      };
      const a = source(mix),
        b = source(output);
      if (frames === 240) {
        const { ff } = await import("../src/server/media/process");
        const { err } = await ff(
          [
            "-i",
            output,
            "-af",
            "loudnorm=I=-14:TP=-2.1:LRA=11:print_format=json",
            "-f",
            "null",
            "-",
          ],
          signal,
        );
        const level = Number(err.match(/"input_i"\s*:\s*"([^"]+)"/)?.[1]);
        const peak = Number(err.match(/"input_tp"\s*:\s*"([^"]+)"/)?.[1]);
        expect(level).toBeGreaterThanOrEqual(-15);
        expect(level).toBeLessThanOrEqual(-13);
        expect(Number.isFinite(peak)).toBe(true);
        expect(peak).toBeLessThanOrEqual(-1);
      }
      expect(b.length).toBeGreaterThanOrEqual(frames * 1600 - 1);
      expect(b.length).toBeLessThan(frames * 1600 + 1024);
      // The limiter uses lookahead. Its delay must be compensated at both ends.
      const dot = (lag: number) => {
        let sum = 0;
        for (let i = 360; i < Math.min(30000, a.length); i++)
          sum += a[i] * b[i + lag];
        return sum;
      };
      const offsets = Array.from({ length: 601 }, (_, i) => i - 300);
      const correlations = offsets.map(dot);
      expect(
        Math.abs(offsets[correlations.indexOf(Math.max(...correlations))]),
      ).toBeLessThanOrEqual(2);
    }
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
}, 30000);

test("el ruido sostenido entra después del silencio sin perder muestras", async () => {
  const { ambienceMeter, ambienceFilter } =
    await import("../src/server/render/ffmpeg");
  const { ff } = await import("../src/server/media/process");
  // The first 80 ms are silent, as on a camera with a late microphone.
  const input = [
    "-f",
    "lavfi",
    "-i",
    "anoisesrc=color=pink:amplitude=0.21:r=48000:d=1.92:seed=1,adelay=80,aformat=channel_layouts=stereo",
  ];
  const { err } = await ff([...input, "-af", ambienceMeter, "-f", "null", "-"]);
  expect(Number(err.match(/mean_volume: ([-.\d]+)/)?.[1])).toBeLessThan(-30);
  const filter = ambienceFilter(err, 96000, false);
  const render = (fx: string) =>
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      ...input,
      "-af",
      "anull" + fx,
      "-f",
      "s16le",
      "-",
    ]);
  const original = render(""),
    softened = render(filter);
  expect(softened.length).toBe(96000 * 4);
  const change = (startMs: number, endMs: number) => {
    const energy = (buf: Buffer) => {
      let sum = 0;
      for (let i = startMs * 48 * 4; i < endMs * 48 * 4; i += 2)
        sum += buf.readInt16LE(i) ** 2;
      return sum;
    };
    return 10 * Math.log10(energy(softened) / energy(original));
  };
  const body = change(700, 1100);
  expect(body).toBeLessThan(-2);
  expect(body).toBeGreaterThan(-6);
  expect(change(80, 110)).toBeLessThan(body - 30);
  expect(change(1200, 1500)).toBeCloseTo(body, 1);
  expect(change(1900, 2000)).toBeLessThan(body - 15);
});

test("quiet return in the CPU mix preserves the dry microphone, duck and ending under the original piano", async () => {
  const { Effect } = await import("effect");
  const { mkdirSync } = await import("node:fs");
  const { artifact } = await import("../src/server/jobs/db");
  const { RenderEngine } = await import("../src/server/effect/services");
  const { FfmpegEngineLive, verify } =
    await import("../src/server/render/ffmpeg");
  const { findRender } = await import("../src/server/render/cache");
  const { writeScore } = await import("../src/server/media/score");
  const { scores } = await import("../src/scores");
  const { endingGain } = await import("../src/mix");
  const { captionProject } = await import("./caption-project");
  const p = captionProject();
  const cut = (
    clipId: string,
    frames: number,
    mic = false,
    muteMusic = false,
  ) => ({
    clipId,
    inFrame: 0,
    outFrame: frames,
    cutId: clipId,
    locked: true,
    keepOriginalAudio: mic,
    muteMusic,
  });
  const total = 450;
  const edl: Edl = {
    ...p.edl!,
    durationFrames: total,
    acts: [
      [cut("before", 30), cut("laugh", 30, true, true)],
      [cut("photo", 65), cut("ambience", 35, true)],
      [cut("pause", 30, false, true), cut("last", 260)],
    ],
  };
  const plan = {
    edl,
    width: 1920,
    height: 1080,
    musicId: "piano.wav",
    mixId: "return",
    sources: edl.acts
      .flat()
      .map(({ clipId }) => ({ clipId, sourceId: "slate.mp4" })),
  } as const;
  const dir = artifact(p, "");
  mkdirSync(dir, { recursive: true });
  const signal = new AbortController().signal;
  const ff = (...args: string[]) =>
    execFileSync("ffmpeg", ["-v", "error", "-filter_threads", "1", ...args], {
      maxBuffer: 6_000_000,
    });
  const picture = join(dir, "slate.mp4");
  try {
    await writeScore(scores[0], total, join(dir, plan.musicId), signal);
    ff(
      "-f",
      "lavfi",
      "-i",
      "color=s=64x48:r=30:d=15",
      "-threads",
      "1",
      "-c:v",
      "libx264",
      picture,
    );
    for (const id of ["laugh", "ambience"])
      ff(
        "-f",
        "lavfi",
        "-i",
        "sine=f=370:r=48000:d=2",
        "-ac",
        "2",
        join(dir, id + ".wav"),
      );
    p.finish = {
      title: "",
      credit: "",
      color: "natural",
      dissolve: false,
      quietEnding: true,
    };
    p.run.effective = "ffmpeg";
    async function render(
      name: string,
      delivery: RenderPlan = plan,
      slate = picture,
    ) {
      const tmp = join(dir, name);
      mkdirSync(tmp);
      await findRender(p, delivery, signal);
      const id = await Effect.runPromise(
        Effect.gen(function* () {
          return yield* (yield* RenderEngine).render(delivery);
        }).pipe(Effect.provide(FfmpegEngineLive(p, tmp, slate))),
      );
      expect(
        (
          await verify(join(dir, id), delivery.edl.durationFrames, signal, {
            width: 64,
            height: 48,
          })
        ).passed,
      ).toBe(true);
      // Measure the float mix before programme loudness normalization and AAC.
      return ff("-i", join(tmp, "mix.wav"), "-t", "15", "-f", "f32le", "-");
    }
    const saved = await render("old");
    p.finish = { ...p.finish, quietReturn: true };
    const proposal = await render("new");
    const frameBytes = 1600 * 2 * 4;
    expect(proposal.length).toBe(total * frameBytes);
    const excerpt = (pcm: Buffer, from: number, to: number) =>
      pcm.subarray(from * frameBytes, to * frameBytes);
    const rms = (bytes: Buffer) => {
      let sum = 0;
      for (let i = 0; i < bytes.length; i += 4)
        sum += bytes.readFloatLE(i) ** 2;
      return Math.sqrt(sum / (bytes.length / 4));
    };
    for (const [from, to] of [
      [0, 60],
      [128, 155],
      [160, 190],
      [365, 445],
    ]) {
      expect(excerpt(proposal, from, to).equals(excerpt(saved, from, to))).toBe(
        true,
      );
    }
    expect(rms(excerpt(saved, 33, 58))).toBeGreaterThan(0.01);
    expect(rms(excerpt(saved, 160, 190))).toBe(0);
    // The renderer evaluates the gain at each 240-sample block's timestamp.
    // Compare its actual PCM energy against the envelope at that same instant.
    for (const target of [69, 90, 115, 199, 218, 270, 310, 340]) {
      const sample = Math.ceil((target * 1600) / 240) * 240;
      const frame = sample / 1600;
      const block = (pcm: Buffer) =>
        pcm.subarray(sample * 8, (sample + 240) * 8);
      const end = frame < 190 ? 60 : 190;
      const phase = Math.max(0, Math.min(1, (frame - end - 45) / 180));
      const cap = 0.4 + 0.3 * (1 - Math.cos(Math.PI * phase));
      const ending = endingGain(total, frame);
      const expected = Math.min(cap, ending) / ending;
      expect(
        rms(block(proposal)) / rms(block(saved)),
        "frame " + frame,
      ).toBeCloseTo(expected, 5);
    }
    // The short film spends most of its running time in a return or its
    // quiet ending. The approved envelope is too quiet to pass delivery.
    const { encodeMix } = await import("../src/server/render/ffmpeg");
    const fallback = join(dir, "ordinary-master.m4a");
    await encodeMix(join(dir, "new", "mix.wav"), fallback, total, signal);
    const audioHash = (file: string) =>
      ff(
        "-i",
        file,
        "-map",
        "0:a",
        "-c:a",
        "copy",
        "-f",
        "hash",
        "-",
      ).toString();
    expect(audioHash(join(dir, "new", "encoded.m4a"))).toBe(
      audioHash(fallback),
    );

    // Two entrances followed by 30 s of uninterrupted score, as in the
    // rehearsal. Read the first 15 s from each AAC at the original playhead.
    const longSlate = join(dir, "long.mp4");
    ff("-stream_loop", "2", "-i", picture, "-c:v", "copy", longSlate);
    ff(
      "-stream_loop",
      "2",
      "-i",
      join(dir, plan.musicId),
      "-c:a",
      "copy",
      join(dir, "long-piano.wav"),
    );
    const longPlan = {
      ...plan,
      musicId: "long-piano.wav",
      edl: {
        ...edl,
        durationFrames: 1350,
        acts: [edl.acts[0], edl.acts[1], [edl.acts[2][0], cut("last", 1160)]],
      },
    } as const;
    p.finish = { ...p.finish, quietReturn: false };
    await render("long-old", longPlan, longSlate);
    p.finish = { ...p.finish, quietReturn: true };
    await render("long-new", longPlan, longSlate);
    const decoded = (name: string) =>
      ff("-i", join(dir, name, "encoded.m4a"), "-t", "15", "-f", "f32le", "-");
    const oldAac = decoded("long-old"),
      newAac = decoded("long-new");
    const changeDb = (start: number, end: number) =>
      20 *
      Math.log10(
        rms(excerpt(newAac, start, end)) / rms(excerpt(oldAac, start, end)),
      );
    for (const [start, end] of [
      [60, 105],
      [190, 235],
    ]) {
      expect(changeDb(start, end)).toBeGreaterThan(-10);
      expect(changeDb(start, end)).toBeLessThan(-6.3);
    }
    for (const [start, end] of [
      [33, 58],
      [130, 152],
      [425, 445],
    ])
      expect(Math.abs(changeDb(start, end))).toBeLessThan(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("quiet return audition measures the exact stereo WAV interval, including antiphase and silence", async () => {
  const { measureAudibleCut } = await import("../src/server/render/ffmpeg");
  const temp = mkdtempSync(join(tmpdir(), "hs-peak-"));
  try {
    const path = join(temp, "stereo.wav");
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "aevalsrc='if(lt(t,1),0,0.02*sin(2*PI*440*t))|-if(lt(t,1),0,0.02*sin(2*PI*440*t))':s=48000:d=2",
      "-threads",
      "1",
      path,
    ]);
    const signal = new AbortController().signal;
    expect(await measureAudibleCut(path, 0, 30, signal)).toBe(false);
    expect(await measureAudibleCut(path, 29, 31, signal)).toBe(true);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("music bridge reaches the photo in PCM and AAC while the recordings stay aligned", async () => {
  const { Effect } = await import("effect");
  const { mkdirSync } = await import("node:fs");
  const { captionProject } = await import("./caption-project");
  const { artifact } = await import("../src/server/jobs/db");
  const { RenderEngine } = await import("../src/server/effect/services");
  const { FfmpegEngineLive, verify, measureAudibleCut } =
    await import("../src/server/render/ffmpeg");
  const { findRender } = await import("../src/server/render/cache");
  const { writeScore } = await import("../src/server/media/score");
  const { scores } = await import("../src/scores");
  const p = captionProject(null),
    source = p.catalog!.clips[0];
  const shot = (clipId: string, frames: number, mic = false) => ({
    clipId,
    cutId: clipId,
    locked: true,
    inFrame: 0,
    outFrame: frames,
    keepOriginalAudio: mic,
  });
  const acts = [
    [shot("intro", 540), shot("field", 60, true)],
    [shot("photo", 120), shot("answer", 60, true)],
    [
      shot("video", 30),
      shot("still", 120),
      shot("lastMic", 60, true),
      shot("silentPhoto", 45),
      shot("silentMic", 60, true),
      shot("tail", 105),
    ],
  ] as const;
  const frames = 1200;
  const catalogClip = (c: (typeof acts)[number][number]) => ({
    ...source,
    clipId: c.clipId,
    photo: ["photo", "still", "silentPhoto"].includes(c.clipId),
    hasAudio: c.keepOriginalAudio,
    voice: [],
    frames: c.outFrame,
  });
  const [firstCut, ...otherCuts] = acts.flat();
  p.catalog = {
    ...p.catalog!,
    clips: [catalogClip(firstCut), ...otherCuts.map(catalogClip)],
  };
  const plan: RenderPlan = {
    edl: { ...p.edl!, durationFrames: frames, acts },
    musicId: "music.wav",
    mixId: "bridge",
    width: 1920,
    height: 1080,
    sources: acts
      .flat()
      .map((c) => ({ clipId: c.clipId, sourceId: "slate.mp4" })),
  };
  p.run.effective = "ffmpeg";
  p.finish = {
    title: "",
    credit: "",
    dissolve: false,
    color: "natural",
    duckDb: 18,
  };
  const dir = artifact(p, ""),
    slate = join(dir, "slate.mp4");
  const ff = (...args: string[]) =>
    execFileSync("ffmpeg", ["-v", "error", "-filter_threads", "1", ...args], {
      maxBuffer: 16_000_000,
    });
  const sig = new AbortController().signal;
  mkdirSync(dir, { recursive: true });
  try {
    await writeScore(scores[0], frames, join(dir, plan.musicId), sig);
    ff(
      "-f",
      "lavfi",
      "-i",
      "color=s=64x48:r=30:d=40",
      "-c:v",
      "libx264",
      "-threads",
      "1",
      slate,
    );
    for (const id of ["field", "answer", "lastMic"])
      ff(
        "-f",
        "lavfi",
        "-i",
        "sine=f=463:r=48000:d=2",
        "-ac",
        "2",
        join(dir, id + ".wav"),
      );
    ff(
      "-f",
      "lavfi",
      "-i",
      "anullsrc=r=48000:cl=stereo",
      "-t",
      "2",
      join(dir, "silentMic.wav"),
    );
    expect(
      await measureAudibleCut(join(dir, "field.wav"), 0, 60, sig, true),
    ).toBe(false);
    expect(await measureAudibleCut(join(dir, "field.wav"), 0, 60, sig)).toBe(
      true,
    );
    async function run(name: string) {
      const tmp = join(dir, name);
      mkdirSync(tmp);
      await findRender(p, plan, sig);
      const id = await Effect.runPromise(
        Effect.gen(function* () {
          return yield* (yield* RenderEngine).render(plan);
        }).pipe(Effect.provide(FfmpegEngineLive(p, tmp, slate))),
      );
      const receipt = await verify(join(dir, id), frames, sig, {
        width: 64,
        height: 48,
      });
      expect(receipt.passed).toBe(true);
      const decode = (file: string) => ff("-i", file, "-f", "f32le", "-");
      return {
        pcm: decode(join(tmp, "mix.wav")),
        aac: decode(join(tmp, "encoded.m4a")),
      };
    }
    const usual = await run("usual");
    p.finish = { ...p.finish, musicBridge: true };
    const bridge = await run("bridge");
    const rms = (buf: Buffer, from: number, to: number) => {
      const slice = buf.subarray(from * 12800, to * 12800);
      let sum = 0;
      for (let i = 0; i < slice.length; i += 4)
        sum += slice.readFloatLE(i) ** 2;
      return Math.sqrt(sum / (slice.length / 4));
    };
    const delta = (format: "pcm" | "aac", from: number, to: number) =>
      20 *
      Math.log10(rms(bridge[format], from, to) / rms(usual[format], from, to));
    expect(delta("pcm", 654, 666)).toBeCloseTo(-13.32, 3);
    expect(Math.abs(delta("aac", 654, 666) + 13.32)).toBeLessThan(1);
    expect(delta("pcm", 851, 875)).toBe(0);
    expect(delta("pcm", 925, 928)).toBeLessThan(-14);
    expect(
      Math.abs(delta("aac", 925, 928) - delta("pcm", 925, 928)),
    ).toBeLessThan(1);
    for (const [from, to] of [
      [40, 500],
      [548, 590],
      [727, 770],
      [940, 978],
      [991, 1035],
      [1050, 1170],
    ]) {
      expect(
        bridge.pcm
          .subarray(from * 12800, to * 12800)
          .equals(usual.pcm.subarray(from * 12800, to * 12800)),
      ).toBe(true);
      expect(Math.abs(delta("aac", from, to))).toBeLessThan(0.5);
    }
    p.finish = { ...p.finish, softenAmbience: true, musicBridge: false };
    const softened = await run("softened");
    p.finish = { ...p.finish, musicBridge: true };
    const combined = await run("combined");
    expect(combined.pcm.equals(softened.pcm)).toBe(true);
    expect(combined.aac.equals(softened.aac)).toBe(true);

    // A microphone trim keeps its stricter mastering reference. The music
    // pause, returning piano and closing ceiling still bound every photo.
    Object.assign(acts[0][1], { originalReduction: 6 });
    Object.assign(acts[2][0], { muteMusic: true });
    p.finish = {
      ...p.finish,
      softenAmbience: false,
      quietEnding: true,
      quietReturn: true,
      musicBridge: false,
    };
    const edited = await run("protected");
    p.finish = { ...p.finish, musicBridge: true };
    const both = await run("protected-bridge");
    for (const [from, to] of [
      [540, 600],
      [780, 810],
      [930, 990],
    ]) {
      expect(
        both.pcm
          .subarray(from * 12800, to * 12800)
          .equals(edited.pcm.subarray(from * 12800, to * 12800)),
      ).toBe(true);
    }
    expect(rms(both.pcm, 781, 809)).toBe(0);
    for (let frame = 810; frame < 930; frame++) {
      expect(rms(both.pcm, frame, frame + 1)).toBeLessThanOrEqual(
        rms(edited.pcm, frame, frame + 1) + 1e-7,
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("archival silence checks both decoded channels and keeps the ordinary loudness gate", async () => {
  const { verify } = await import("../src/server/render/ffmpeg");
  const dir = mkdtempSync(join(tmpdir(), "archival-delivery-"));
  const ff = (...args: string[]) =>
    execFileSync("ffmpeg", ["-y", "-v", "error", "-threads", "1", ...args]);
  const size = { width: 96, height: 64 };
  const silent = { ...size, archivalSilence: true as const };
  const picture = join(dir, "picture.mp4");
  const movie = join(dir, "film.mp4");
  const frames = 59; // Exercises both a fractional second and AAC padding.
  const samples = frames * 1600;
  try {
    ff(
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=96x64:r=30",
      "-frames:v",
      String(frames),
      "-c:v",
      "libx264",
      "-threads",
      "1",
      picture,
    );
    function mux(input: string, extra: string[] = [], length = samples) {
      ff(
        "-i",
        picture,
        "-f",
        "lavfi",
        "-i",
        input,
        "-map",
        "0:v",
        "-map",
        "1:a",
        ...extra,
        "-c:v",
        "copy",
        "-af",
        "atrim=end_sample=" + length,
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movie_timescale",
        "48000",
        movie,
      );
    }
    const zero = "anullsrc=r=48000:cl=stereo";
    mux(zero);
    expect(await verify(movie, frames, undefined, silent)).toMatchObject({
      passed: true,
      frames,
      hasAudio: true,
      lufs: null,
      peakDbtp: null,
      archivalSilence: { digitalZero: true },
    });
    expect((await verify(movie, frames, undefined, size)).passed).toBe(false);
    expect((await verify(movie, frames + 1, undefined, silent)).passed).toBe(
      false,
    );
    // An isolated, very quiet second-channel signal can disappear in a
    // 16-bit thumbnail or a loudness gate. Verify this AAC really contains it.
    mux("aevalsrc=0|0.0000001*sin(2*PI*991*t):s=48000");
    const decoded = ff("-i", movie, "-map", "0:a", "-f", "f32le", "-");
    expect(
      Array.from(
        new Float32Array(
          decoded.buffer,
          decoded.byteOffset,
          decoded.length / 4,
        ),
      ).some((v, i) => i % 2 === 1 && v !== 0),
    ).toBe(true);
    expect((await verify(movie, frames, undefined, silent)).passed).toBe(false);
    mux(zero);
    const { readFileSync, writeFileSync } = await import("node:fs");
    const { packets } = JSON.parse(
      execFileSync(
        "ffprobe",
        [
          "-v",
          "error",
          "-select_streams",
          "a",
          "-show_packets",
          "-show_entries",
          "packet=pos,size",
          "-of",
          "json",
          movie,
        ],
        { encoding: "utf8" },
      ),
    ) as {
      packets: { pos: string; size: string }[];
    };
    const damaged = readFileSync(movie);
    const packet = packets[Math.floor(packets.length / 2)];
    damaged.fill(
      255,
      Number(packet.pos),
      Number(packet.pos) + Number(packet.size),
    );
    writeFileSync(movie, damaged);
    // FFmpeg 6 can return success from the process with only the first
    // half decoded. Versions 7 and 8 abort the process. Neither outcome
    // may authorize this film. An unrelated exception still fails the test.
    const [check] = await Promise.allSettled([
      verify(movie, frames, undefined, silent),
    ]);
    if (check.status === "fulfilled") {
      expect(check.value.passed).toBe(false);
      expect(check.value.archivalSilence?.samplesPerChannel).toBeLessThan(
        samples,
      );
    } else {
      expect(check.reason).toMatchObject({
        message: "Error de procesamiento multimedia.",
      });
    }
    mux(zero, ["-map", "1:a"]);
    expect((await verify(movie, frames, undefined, silent)).passed).toBe(false);
    mux(zero, [], samples - 1600);
    expect((await verify(movie, frames, undefined, silent)).passed).toBe(false);
    expect((await verify(picture, frames, undefined, silent)).passed).toBe(
      false,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a closing photograph keeps a restrained chord after a quiet field recording through AAC mastering", async () => {
  const { Effect } = await import("effect");
  const { mkdirSync } = await import("node:fs");
  const { captionProject } = await import("./caption-project");
  const { artifact } = await import("../src/server/jobs/db");
  const { RenderEngine } = await import("../src/server/effect/services");
  const { FfmpegEngineLive, verify } =
    await import("../src/server/render/ffmpeg");
  const { findRender } = await import("../src/server/render/cache");
  const { writeScore } = await import("../src/server/media/score");
  const { scores } = await import("../src/scores");
  const p = captionProject(null, { voice: [] });
  const [mic, still] = p.catalog!.clips;
  Object.assign(still, { photo: true, hasAudio: false });
  const [first, middle, last] = p.edl!.acts.flat();
  const photo = { clipId: still.clipId, inFrame: 0, keepOriginalAudio: false };
  const plan: RenderPlan = {
    edl: {
      ...p.edl!,
      durationFrames: 300,
      acts: [
        [{ ...first, ...photo, outFrame: 100 }],
        [{ ...middle, clipId: mic.clipId, inFrame: 0, outFrame: 81 }],
        [{ ...last, ...photo, outFrame: 119 }],
      ],
    },
    musicId: "music.wav",
    mixId: "end",
    width: 1920,
    height: 1080,
    sources: [mic, still].map((c) => ({
      clipId: c.clipId,
      sourceId: "slate.mp4",
    })),
  };
  p.run.effective = "ffmpeg";
  p.finish = {
    title: "",
    credit: "",
    color: "natural",
    dissolve: false,
    duckDb: 18,
    quietEnding: true,
    musicBridge: true,
  };
  const dir = artifact(p, ""),
    slate = join(dir, "slate.mp4");
  const ff = (...args: string[]) =>
    execFileSync("ffmpeg", ["-v", "error", "-filter_threads", "1", ...args], {
      maxBuffer: 5000000,
    });
  const sig = new AbortController().signal;
  mkdirSync(dir, { recursive: true });
  try {
    await writeScore(scores[0], 300, join(dir, plan.musicId), sig);
    ff(
      "-f",
      "lavfi",
      "-i",
      "color=s=64x48:r=30:d=10",
      "-c:v",
      "libx264",
      "-threads",
      "1",
      slate,
    );
    ff(
      "-f",
      "lavfi",
      "-i",
      "sine=f=416:r=48000:d=2.7",
      "-af",
      "volume=-26dB",
      "-ac",
      "2",
      join(dir, mic.clipId + ".wav"),
    );
    async function run(name: string) {
      const tmp = join(dir, name);
      mkdirSync(tmp);
      await findRender(p, plan, sig);
      const id = await Effect.runPromise(
        Effect.gen(function* () {
          return yield* (yield* RenderEngine).render(plan);
        }).pipe(Effect.provide(FfmpegEngineLive(p, tmp, slate))),
      );
      const path = join(dir, id);
      expect(
        (await verify(path, 300, sig, { width: 64, height: 48 })).passed,
      ).toBe(true);
      const decode = (file: string) =>
        ff("-i", file, "-vn", "-f", "f32le", "-");
      return {
        key: p.run.renderKey,
        pcm: decode(join(tmp, "mix.wav")),
        aac: decode(path),
      };
    }
    const old = await run("original");
    p.finish = { ...p.finish, photoEnding: true };
    const next = await run("quiet");
    expect(next.key).not.toEqual(old.key);
    const diff = (format: "pcm" | "aac", from: number, to: number) => {
      const power = (bytes: Buffer) => {
        let sum = 0;
        for (let i = from * 12800; i < to * 12800; i += 4)
          sum += bytes.readFloatLE(i) ** 2;
        return sum;
      };
      return 10 * Math.log10(power(next[format]) / power(old[format]));
    };
    expect(
      next.pcm
        .subarray(0, 181 * 12800)
        .equals(old.pcm.subarray(0, 181 * 12800)),
    ).toBe(true);
    expect(diff("pcm", 183, 190)).toBeLessThan(-9);
    expect(diff("aac", 183, 190)).toBeLessThan(-8);
    expect(diff("aac", 201, 207)).toBeLessThan(-4);
    expect(Math.abs(diff("aac", 101, 179))).toBeLessThan(0.8);
    expect(Math.abs(diff("aac", 10, 96))).toBeLessThan(0.8);
    // A per-shot trim still compares against the untrimmed source. Keep
    // the usual final chord on its reference channel too, so the piano
    // cannot be boosted by a fresh pass over the edited gain curve.
    Object.assign(plan.edl.acts[1][0], { originalReduction: 6 });
    const trimmed = await run("trimmed");
    const reference = ff(
      "-i",
      join(dir, "trimmed", "reference.wav"),
      "-vn",
      "-f",
      "f32le",
      "-",
    );
    expect(reference.equals(old.pcm)).toBe(true);
    expect(
      trimmed.pcm.subarray(181 * 12800).equals(next.pcm.subarray(181 * 12800)),
    ).toBe(true);
    Object.assign(mic, { voice: null });
    await findRender(p, plan, sig);
    const unmeasured = p.run.renderKey;
    p.finish = { ...p.finish, photoEnding: undefined };
    await findRender(p, plan, sig);
    expect(p.run.renderKey).toEqual(unmeasured);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60000);
