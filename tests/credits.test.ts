import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { creditLayout } from "../src/credit";
import { formats } from "../src/schemas/formats";
import type { Project } from "../src/schemas/commands";
import type { RenderPlan } from "../src/schemas/contracts";
import { hash } from "../src/server/editorial/bounds";
import { finishFilters } from "../src/server/render/finish";

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "hs-credit-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const look = {
  color: "natural",
  dissolve: false,
  title: "",
  credit: "",
} as const;
const plan = {
  ...formats.wide,
  sources: [],
  musicId: "music",
  mixId: "mix",
  edl: {
    durationFrames: 60,
    acts: ["a", "b", "c"].map((clipId) => [
      { clipId, inFrame: 0, outFrame: 20 },
    ]),
  },
} as unknown as RenderPlan;

const museum = "Ilmari Hellström · Helsinki City Museum";
test.each([
  ["wide", museum, "white", 1],
  ["portrait", museum, "white", 2],
  ["wide", "Zoë", "black", 1],
  ["portrait", "W".repeat(44), "black", 2],
  ["wide", "W".repeat(44), "white", 2],
] as const)(
  "closing credit stays in the lower safe area on %s (%s, %s)",
  (format, credit, background, lines) => {
    const dir = scratch();
    const { width, height } = formats[format];
    const graph = finishFilters(
      { ...look, credit },
      { ...plan, width, height },
      dir,
    );
    const text = readFileSync(join(dir, "caption-1.txt"), "utf8");
    expect(text.split("\n")).toHaveLength(lines);
    expect(text.replace(/\s/g, "")).toBe(credit.replace(/\s/g, ""));
    // Downsample the actual filter output. A 60-frame film has a 25-frame
    // credit window starting at 35, with six frames to reach full opacity.
    const film = execFileSync(
      "ffmpeg",
      [
        "-v", "error", "-filter_threads", "1", "-f", "lavfi", "-i",
        `color=${background}:size=${width}x${height}:r=30`,
        "-vf", graph + ",scale=iw/4:ih/4,format=gray",
        "-frames:v", "60", "-f", "rawvideo", "-",
      ],
      { maxBuffer: 8_000_000 },
    );
    const w = width / 4, h = height / 4;
    expect(film.length).toBe(60 * w * h);
    const first = film[0];
    const changed = (frame: number) => {
      const pixels = film.subarray(frame * w * h, (frame + 1) * w * h);
      return pixels.reduce(
        (sum, x) => sum + Math.max(0, Math.abs(x - first) - 3), 0,
      );
    };
    expect(changed(0)).toBe(0);
    expect(changed(35)).toBe(0);
    expect(changed(38)).toBeGreaterThan(0);
    expect(changed(38)).toBeLessThan(changed(41));
    expect(changed(59)).toBeLessThan(changed(41));
    const still = film.subarray(41 * w * h, 42 * w * h);
    const ink = Array.from(still.keys()).filter(
      (i) => Math.abs(still[i] - first) > 120,
    );
    const xs = ink.map((i) => i % w);
    expect(Math.min(...xs)).toBeGreaterThan(w * 0.05);
    expect(Math.max(...xs)).toBeLessThan(w * 0.95);
    expect(ink[0]).toBeGreaterThan(w * h * 0.7);
    expect(ink.at(-1)).toBeLessThan(w * h * 0.95);
    if (background === "white") {
      expect(ink.length).toBeGreaterThan(w * h * 0.01);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(w * 0.88);
    } else {
      expect(ink.at(-1)! - ink[0]).toBeGreaterThan(w * h * 0.03);
    }
  },
);

test("keep names intact where possible and scale the same composition to UHD", () => {
  const portrait = creditLayout(museum, 1080, 1920)!;
  expect(portrait.text).toBe("Ilmari Hellström ·\nHelsinki City Museum");
  const wide = creditLayout(museum, 1920, 1080)!;
  const uhd = creditLayout(museum, 3840, 2160)!;
  expect(uhd.text).toBe(wide.text);
  expect(Math.abs(uhd.size - 2 * wide.size)).toBeLessThanOrEqual(1);
  const accented = "W\u0301".repeat(22);
  const lines = creditLayout(accented, 1080, 1920)!.text.split("\n");
  expect(lines).toHaveLength(2);
  expect(lines.join("")).toBe(accented);
  expect(lines[1].startsWith("W")).toBe(true);
});

test("no empty backing or filter interpolation, even with punctuation", () => {
  const dir = scratch();
  const credit = "D'Ana:\t100% %{n} [test],Ω";
  expect(finishFilters({ ...look, credit: "   " }, plan, dir)).toBe("");
  const graph = finishFilters({ ...look, credit }, plan, dir);
  expect(graph).toContain("expansion=none");
  expect(graph).not.toContain("D'Ana");
  expect(readFileSync(join(dir, "caption-1.txt"), "utf8")).toBe(
    credit.replace("\t", " "),
  );
});

test("only visible closing credits retire old render receipts", async () => {
  const dir = scratch();
  vi.stubEnv("WORKSPACE_ROOT", join(dir, "work"));
  vi.stubEnv("IMPORT_ROOT", join(dir, "imports"));
  onTestFinished(() => { vi.unstubAllEnvs(); });
  const { findRender } = await import("../src/server/render/cache");
  for (const credit of ["", "  ", museum]) {
    const finish = { ...look, title: "Apertura", credit };
    const p = { id: "film", run: { effective: "ffmpeg" }, finish } as Project;
    await findRender(p, plan, new AbortController().signal);
    const version = p.run.engineVersion;
    const previous = hash([
      "export-9", "finish-4", finish,
      plan.edl.acts, plan.musicId, plan.mixId, plan.width, plan.height,
      "ffmpeg", version, version, [],
    ]);
    expect(p.run.renderKey === previous).toBe(!credit.trim());
  }
});
