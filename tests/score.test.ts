import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect } from "vitest";
import { performanceOf } from "../src/music/performance";
import { scores } from "../src/scores";
import { compose, writeScore } from "../src/server/media/score";

test("a one-bar score leaves room for each note and resolves inside the film", () => {
  for (const mood of scores) {
    const { score } = compose(mood, 88);
    expect(score.cycles).toBe(1);
    expect(new Set(score.events.map((n) => n.t)).size).toBe(3);
    expect(Math.max(...score.events.map((n) => n.t))).toBeCloseTo(88 / 60, 5);
  }
});

test("Walzer varies the tender melody and leaves room between phrases", () => {
  const { score } = compose(scores[0], 5400);
  const bar = score.seconds / score.cycles;
  const melody = score.events.filter(
    (e) => score.tracks[e.track].name === "felt",
  );
  const phrase = (i: number) =>
    melody
      .filter((e) => Math.floor(e.t / bar / 8 + 1e-6) === i)
      .map((e) => e.note);
  expect(new Set([0, 1, 2].map((i) => phrase(i).join(","))).size).toBe(3);
  expect(melody.some((e, i) => i && e.t - melody[i - 1].t > bar)).toBe(true);
  for (const mood of scores) {
    const { score } = compose(mood, 5400);
    expect(new Set(score.events.map((e) => [e.t, e.note].join("/"))).size).toBe(
      score.events.length,
    );
  }
});

test("the stereo piano is repeatable, breathes and fades at the exact film boundary", async () => {
  const dir = await mkdtemp(join(tmpdir(), "heirloom-piano-"));
  try {
    const frames = 366;
    const { bpm } = compose(scores[0], frames);
    const render = async (name: string) => {
      const file = join(dir, name);
      expect(
        await writeScore(scores[0], frames, file, new AbortController().signal),
      ).toBe(bpm);
      return readFile(file);
    };
    const data = await render("first.wav");
    expect(data.equals(await render("second.wav"))).toBe(true);
    expect(data.length).toBe(44 + frames * 1600 * 4);
    expect(data.readUInt32LE(data.length - 4)).toBe(0);
    // A retimed local score retains its room and fade at both audition edges.
    const from = 173,
      to = 345;
    const excerpt = performanceOf(scores[0], frames, from, to);
    const passage = Buffer.concat([excerpt.header, ...excerpt.blocks()]);
    expect(passage.length).toBe(excerpt.bytes);
    expect(passage.readUInt32LE(40)).toBe((to - from) * 6400);
    expect(
      passage
        .subarray(44)
        .equals(data.subarray(44 + from * 6400, 44 + to * 6400)),
    ).toBe(true);
    const pcm = new Int16Array(
      data.buffer,
      data.byteOffset + 44,
      frames * 1600 * 2,
    );
    let peak = 0,
      side = 0;
    const energy: number[] = [];
    for (let i = 0; i < pcm.length; i += 2) {
      peak = Math.max(peak, Math.abs(pcm[i]), Math.abs(pcm[i + 1]));
      side += Math.abs(pcm[i] - pcm[i + 1]);
      const second = Math.floor(i / 96000);
      energy[second] = (energy[second] ?? 0) + pcm[i] ** 2 + pcm[i + 1] ** 2;
    }
    expect(peak).toBeLessThan(31000);
    expect(side / pcm.length).toBeGreaterThan(10);
    const body = energy.slice(0, -2);
    expect(Math.min(...body)).toBeGreaterThan(0);
    expect(Math.max(...body)).toBeGreaterThan(3 * Math.min(...body));

    const stop = new AbortController();
    const pending = writeScore(
      scores[0],
      frames,
      join(dir, "cancelled.wav"),
      stop.signal,
    );
    stop.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
