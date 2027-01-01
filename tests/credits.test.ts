import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import {
  creditLayout,
  creditTiming,
  finalImageFrames,
  openingTiming,
  openingLayout,
  retitle,
} from "../src/credit";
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
const spanish = "¡Gracias, Ana D'Ávila! · Álbum familiar";
test.each([
  ["wide", museum, "white", 1],
  ["portrait", museum, "white", 2],
  ["wide", "Zoë", "black", 1],
  ["wide", spanish, "white", 1],
  ["portrait", spanish, "black", 2],
  ["portrait", "W".repeat(44), "black", 3],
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
    // Inspect the encoded filter output on both sides of the final cut.
    const film = execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-filter_threads",
        "1",
        "-f",
        "lavfi",
        "-i",
        `color=${background}:size=${width}x${height}:r=30`,
        "-vf",
        graph + ",scale=iw/4:ih/4,format=gray",
        "-frames:v",
        "60",
        "-f",
        "rawvideo",
        "-",
      ],
      { maxBuffer: 8_000_000 },
    );
    const w = width / 4,
      h = height / 4;
    expect(film.length).toBe(60 * w * h);
    const first = film[0];
    const changed = (frame: number) => {
      const pixels = film.subarray(frame * w * h, (frame + 1) * w * h);
      return pixels.reduce(
        (sum, x) => sum + Math.max(0, Math.abs(x - first) - 3),
        0,
      );
    };
    expect(changed(0)).toBe(0);
    expect(changed(39)).toBe(0);
    const { start, fade } = creditTiming(60, 20);
    const hold = start + fade;
    expect(changed(start)).toBe(0);
    expect(changed(start + 1)).toBeGreaterThan(0);
    expect(changed(start + 1)).toBeLessThan(changed(hold));
    expect(changed(59)).toBeLessThan(changed(hold));
    const still = film.subarray(hold * w * h, (hold + 1) * w * h);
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
  expect(wide.text).toBe(museum);
  expect(uhd.text).toBe(wide.text);
  expect(Math.abs(uhd.size - 2 * wide.size)).toBeLessThanOrEqual(1);
  const accented = "W\u0301".repeat(22);
  const lines = creditLayout(accented, 1080, 1920)!.text.split("\n");
  expect(lines).toHaveLength(2);
  expect(lines.join("")).toBe(accented);
  expect(lines[1].startsWith("W")).toBe(true);
});

test("keep small-monitor credits legible and preserve punctuation and names", () => {
  for (const [width, height, monitor] of [
    [1920, 1080, 325],
    [1080, 1920, 240],
  ]) {
    for (const label of [museum, spanish, "Zoë"]) {
      const layout = creditLayout(label, width, height)!;
      expect((layout.size * monitor) / width).toBeGreaterThanOrEqual(12);
      expect(layout.text.replaceAll("\n", " ")).toBe(label);
      expect(layout.text).not.toMatch(/\n[·,!]/u);
    }
    expect(creditLayout(spanish, width, height)!.text).toContain("D'Ávila!");
    const stress = creditLayout("W".repeat(44), width, height)!;
    expect((stress.size * monitor) / width).toBeGreaterThanOrEqual(10);
  }
});

test("give the final image a beat, then hold the credit on that shot", () => {
  const sample = creditTiming(216, 108);
  expect(sample.start).toBeGreaterThanOrEqual(108 + 8);
  expect(216 - sample.start - 2 * sample.fade).toBeGreaterThanOrEqual(84);
  const long = creditTiming(600, 180);
  expect(600 - long.start - 2 * long.fade).toBeGreaterThanOrEqual(120);
  const short = creditTiming(300, 15);
  expect(short.start).toBeGreaterThanOrEqual(285);
  expect(300 - short.start - 2 * short.fade).toBeGreaterThan(0);
});

test("time the credit against the final visible image across act seams and inserts", () => {
  const shot = { clipId: "a", inFrame: 0, outFrame: 100 };
  const tail = { ...shot, inFrame: 100, outFrame: 150 };
  expect(finalImageFrames([shot, tail], () => undefined)).toBe(150);
  expect(
    finalImageFrames([shot, { ...tail, inFrame: 101 }], () => undefined),
  ).toBe(49);
  expect(
    finalImageFrames([shot, { ...tail, clipId: "b" }], () => undefined),
  ).toBe(50);
  const insert = { ...shot, cutawayPhotoId: "photo" };
  expect(finalImageFrames([insert], () => 30)).toBe(35);
  expect(finalImageFrames([insert, tail], () => 30)).toBe(85);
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

test("quiet endings with a final music pause require a new mix and keep all other render keys", async () => {
  const dir = scratch();
  vi.stubEnv("WORKSPACE_ROOT", join(dir, "work"));
  vi.stubEnv("IMPORT_ROOT", join(dir, "imports"));
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const { findRender } = await import("../src/server/render/cache");
  for (const quietEnding of [true, false])
    for (const muteMusic of [true, false]) {
      const changed = structuredClone(plan);
      Object.assign(changed.edl.acts[2][0], { muteMusic });
      const finish = { ...look, quietEnding };
      const p = { id: "film", run: { effective: "ffmpeg" }, finish } as Project;
      await findRender(p, changed, new AbortController().signal);
      const version = p.run.engineVersion;
      const old = hash([
        "export-9",
        "finish-4",
        finish,
        changed.edl.acts,
        plan.musicId,
        plan.mixId,
        plan.width,
        plan.height,
        "ffmpeg",
        version,
        version,
        [],
      ]);
      expect(p.run.renderKey === old).toBe(!(quietEnding && muteMusic));
    }
});

test("only visible closing credits retire old render receipts", async () => {
  const dir = scratch();
  vi.stubEnv("WORKSPACE_ROOT", join(dir, "work"));
  vi.stubEnv("IMPORT_ROOT", join(dir, "imports"));
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const { findRender } = await import("../src/server/render/cache");
  for (const credit of ["", "  ", museum]) {
    const finish = { ...look, title: "Apertura", credit };
    const p = { id: "film", run: { effective: "ffmpeg" }, finish } as Project;
    await findRender(p, plan, new AbortController().signal);
    const version = p.run.engineVersion;
    const previous = hash([
      "export-9",
      "finish-4",
      finish,
      ...(credit.trim() ? ["credit-2"] : []),
      plan.edl.acts,
      plan.musicId,
      plan.mixId,
      plan.width,
      plan.height,
      "ffmpeg",
      version,
      version,
      [],
    ]);
    expect(p.run.renderKey === previous).toBe(!credit.trim());
  }
});

test.each(["wide", "portrait"] as const)(
  "large cards share fitted words and backing in %s",
  (format) => {
    const dir = scratch();
    const { width, height } = formats[format];
    const graph = finishFilters(
      { ...look, largeCards: true, title: museum, credit: spanish },
      { ...plan, width, height },
      dir,
    );
    for (const [index, raw] of [museum, spanish].entries()) {
      const layout = creditLayout(raw, width, height, index ? true : "title")!;
      expect(layout.size).toBeGreaterThan(
        creditLayout(raw, width, height)!.size,
      );
      expect(readFileSync(join(dir, `caption-${index}.txt`), "utf8")).toBe(
        layout.text,
      );
      expect(layout.text.replaceAll("\n", " ")).toBe(raw);
      expect(graph).toContain(`:fontsize=${layout.size}`);
    }
    expect(graph.match(/box=1/g)).toHaveLength(2);
    const pixels = execFileSync("ffmpeg", [
      "-v",
      "error",
      "-filter_threads",
      "1",
      "-f",
      "lavfi",
      "-i",
      `color=white:size=${width}x${height}:r=30`,
      "-vf",
      graph + ",select='eq(n,12)+eq(n,53)',scale=160:90,format=gray",
      "-fps_mode",
      "passthrough",
      "-frames:v",
      "2",
      "-f",
      "rawvideo",
      "-",
    ]);
    for (let frame = 0; frame < 2; frame++) {
      const picture = pixels.subarray(frame * 14400, (frame + 1) * 14400);
      expect(picture.length).toBe(14400);
      const ink = Array.from(picture.keys()).filter((i) => picture[i] < 150);
      expect(ink.length).toBeGreaterThan(50);
      expect(Math.min(...ink.map((i) => i % 160))).toBeGreaterThan(4);
      expect(Math.max(...ink.map((i) => i % 160))).toBeLessThan(155);
      expect(ink.at(-1)!).toBeLessThan(14400 - 160);
    }
  },
);

test("quiet return reuses an approved mix when disabled or without a return, and reuses its picture when enabled", async () => {
  const { findRender, pictureKey } = await import("../src/server/render/cache");
  for (const mutedShot of [0, 2, -1]) {
    const changed = structuredClone(plan);
    if (mutedShot >= 0)
      Object.assign(changed.edl.acts[mutedShot][0], { muteMusic: true });
    const p = {
      id: "return",
      run: { effective: "ffmpeg" },
      finish: look,
    } as Project;
    const signal = new AbortController().signal;
    await findRender(p, changed, signal);
    const legacyKey = p.run.renderKey;
    const picture = pictureKey(changed.edl, p.finish);
    for (const quietReturn of [false, true]) {
      p.finish = { ...look, quietReturn };
      await findRender(p, changed, signal);
      expect(p.run.renderKey === legacyKey).toBe(
        !quietReturn || mutedShot !== 0,
      );
      expect(pictureKey(changed.edl, p.finish)).toBe(picture);
    }
  }
});

test("turning off quiet return finds the verified legacy export with an absent finish", async () => {
  const { findRender, keepMovie, publishRender } =
    await import("../src/server/render/cache");
  const { artifact } = await import("../src/server/jobs/db");
  const { mkdirSync } = await import("node:fs");
  const { fingerprint } = await import("../src/server/media/ingest");
  const p = { id: "quiet-legacy", run: { effective: "ffmpeg" } } as Project;
  const signal = new AbortController().signal;
  const changed = structuredClone(plan);
  Object.assign(changed.edl.acts[0][0], { muteMusic: true });
  mkdirSync(artifact(p, ""), { recursive: true });
  const movie = artifact(p, "synthetic.mp4");
  execFileSync(process.env.FFMPEG_PATH || "ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=s=160x90:r=30:d=1",
    "-f",
    "lavfi",
    "-i",
    "sine=d=1:r=48000",
    "-c:v",
    "libx264",
    "-threads",
    "1",
    "-c:a",
    "aac",
    movie,
  ]);
  await findRender(p, changed, signal);
  const key = p.run.renderKey;
  const id = await keepMovie(p, movie, signal);
  publishRender(p, id, await fingerprint(movie, signal));
  p.finish = { ...look, quietReturn: true };
  expect(await findRender(p, changed, signal)).toBeUndefined();
  p.finish = { ...look, quietReturn: false };
  expect(await findRender(p, changed, signal)).toBe(id);
  expect(p.run.renderKey).toBe(key);
  p.finish = { ...look, musicBridge: false };
  expect(await findRender(p, changed, signal)).toBe(id);
  expect(p.run.renderKey).toBe(key);
  p.finish = { ...p.finish, duckDb: 7 };
  expect(await findRender(p, changed, signal)).toBeUndefined();
});

test("quiet return mastering retires only receipts with an effective return and no per-shot reduction", async () => {
  const { findRender } = await import("../src/server/render/cache");
  for (const reduced of [false, true]) {
    const changed = structuredClone(plan);
    Object.assign(changed.edl.acts[0][0], {
      muteMusic: true,
      keepOriginalAudio: true,
      ...(reduced ? { originalReduction: 6 } : {}),
    });
    const p = {
      id: "return-receipts",
      run: { effective: "ffmpeg" },
      finish: { ...look, quietReturn: true },
    } as Project;
    await findRender(p, changed, new AbortController().signal);
    const version = p.run.engineVersion;
    const previous = hash([
      "export-9",
      ...(reduced ? ["relative-mic-1"] : []),
      "finish-4",
      look,
      "quiet-return-1",
      changed.edl.acts,
      plan.musicId,
      plan.mixId,
      plan.width,
      plan.height,
      "ffmpeg",
      version,
      version,
      [],
    ]);
    expect(p.run.renderKey === previous).toBe(reduced);
  }
});

test("music bridge cache preserves ordinary mix and picture keys across edits", async () => {
  const { captionProject } = await import("./caption-project");
  const { findRender, pictureKey } = await import("../src/server/render/cache");
  const p = captionProject(null),
    src = p.catalog!.clips[0];
  p.catalog = {
    ...p.catalog!,
    clips: [
      { ...src, clipId: "a", photo: true, hasAudio: false },
      { ...src, clipId: "b", voice: [] },
    ],
  };
  const changed = structuredClone(plan);
  Object.assign(changed.edl.acts[1][0], { keepOriginalAudio: true });
  const signal = new AbortController().signal;
  for (const active of [true, false]) {
    Object.assign(changed.edl.acts[0][0], { muteMusic: !active });
    for (const duckDb of [0, 7] as const) {
      p.finish = { ...look, duckDb };
      await findRender(p, changed, signal);
      const base = p.run.renderKey,
        picture = pictureKey(changed.edl, p.finish);
      for (const musicBridge of [true, false]) {
        p.finish = { ...look, duckDb, musicBridge };
        await findRender(p, changed, signal);
        expect(p.run.renderKey === base).toBe(
          !active || !musicBridge || !duckDb,
        );
        expect(pictureKey(changed.edl, p.finish)).toBe(picture);
      }
    }
  }
});

test("only a visible change in opening treatment invalidates an earlier export", async () => {
  const { captionProject } = await import("./caption-project");
  const { findRender, pictureKey } = await import("../src/server/render/cache");
  const p = captionProject(null);
  const signal = new AbortController().signal;
  const receipt = async (title: string, lowerTitle?: boolean) => {
    p.finish = {
      ...look,
      title,
      ...(lowerTitle === undefined ? {} : { lowerTitle }),
    };
    await findRender(p, plan, signal);
    return [p.run.renderKey, pictureKey(plan.edl, p.finish)];
  };
  const first = await receipt("Juntos");
  expect(await receipt("Juntos", false)).toEqual(first);
  const newLook = await receipt("Juntos", true);
  expect(newLook[0]).not.toBe(first[0]);
  expect(newLook[1]).not.toBe(first[1]);
  expect(await receipt("", true)).toEqual(await receipt(""));
  expect(await receipt("", false)).toEqual(await receipt(""));
});

test("opening holds through a continuous take and leaves before the photographic insert", () => {
  const a = { clipId: "a", inFrame: 0, outFrame: 30 },
    tail = { ...a, inFrame: 30, outFrame: 150 };
  expect(openingTiming(600, [a, tail], () => undefined, true)).toMatchObject({
    length: 120,
  });
  expect(
    openingTiming(600, [a, { ...tail, inFrame: 31 }], () => undefined, true)
      .length,
  ).toBeLessThan(30);
  expect(
    openingTiming(
      600,
      [a, { ...tail, cutawayPhotoId: "still" }],
      () => 120,
      true,
    ).length,
  ).toBeLessThan(60);
  expect(
    openingTiming(45, [{ ...a, outFrame: 15 }], () => undefined, true).length,
  ).toBeLessThan(15);
  expect(openingTiming(45, [a], () => undefined).length).toBe(18);
  expect(retitle(look, "Tarde")).toMatchObject({ lowerTitle: true });
  expect(
    retitle({ ...look, title: "Anterior" }, "Otra tarde"),
  ).not.toHaveProperty("lowerTitle");
  const blank = retitle({ ...look, title: "Título aprobado" }, "");
  expect(retitle(blank, "Revisado")).toMatchObject({ lowerTitle: false });
  expect(retitle({ ...look, lowerTitle: false }, "Tarde")).toMatchObject({
    lowerTitle: false,
  });
  for (const { width, height } of Object.values(formats)) {
    for (const large of [true, false]) {
      const card = openingLayout(spanish, width, height, large, true)!;
      expect(card.text.split("\n").join(" ")).toBe(spanish);
      expect(card.bottom).toBe(Math.round(height * 0.1));
      expect(card.size).toBeGreaterThanOrEqual(
        width > height ? height * 0.066 : width * 0.054,
      );
    }
  }
});
test("a lower opening gets room to read without covering a later photograph or the first reply", () => {
  const dir = scratch();
  const { width, height } = formats.wide;
  const title = "Yellowstone · Distintos años";
  const finish = { ...look, title, lowerTitle: true };
  const picture = {
    ...plan,
    edl: {
      ...plan.edl,
      durationFrames: 5400,
      acts: [
        [{ clipId: "opening", inFrame: 0, outFrame: 135 }],
        [{ clipId: "answer", inFrame: 0, outFrame: 240 }],
        [{ clipId: "end", inFrame: 0, outFrame: 5025 }],
      ],
    },
  } as unknown as RenderPlan;
  const graph = finishFilters(finish, picture, dir);
  expect(graph).toContain(":box=1:boxcolor=black@0.66:");
  expect(graph).toContain(":fontsize=84:");
  expect(graph).toContain(":y=h-");
  expect(graph).toContain("(120-n)");
  const legacy = finishFilters({ ...look, title }, picture, dir);
  expect(legacy).not.toContain(":box=1");
  expect(legacy).toContain("(86-n)");
  expect(legacy).not.toContain(":fontsize=84:");
  const studio = execFileSync("ffmpeg", [
    "-v",
    "error",
    "-filter_threads",
    "1",
    "-f",
    "lavfi",
    "-i",
    `color=white:size=${width}x${height}:r=30`,
    "-vf",
    graph + ",select='eq(n,99)+eq(n,120)',scale=320:180,format=gray",
    "-fps_mode",
    "passthrough",
    "-frames:v",
    "2",
    "-f",
    "rawvideo",
    "-",
  ]);
  const frame = 320 * 180;
  const ink = Array.from(studio.subarray(0, frame).keys()).filter(
    (i) => studio[i] < 128,
  );
  expect(ink.length).toBeGreaterThan(900);
  expect(Math.min(...ink)).toBeGreaterThan(frame * 0.76);
  expect(Math.max(...ink)).toBeLessThan(frame * 0.92);
  expect(studio.subarray(frame).length).toBe(frame);
  expect(studio.subarray(frame).every((v) => v > 230)).toBe(true);
});

test("older tagged exports lose embedded labels without changing approved packets", async () => {
  const base = scratch();
  const file = join(base, "viejo.mp4");
  const marker = join(base, "titles.txt");
  const { writeFileSync, chmodSync, appendFileSync } = await import("node:fs");
  const { sha256 } = await import("../src/server/archive/files");
  const { delivery } = await import("../src/server/media/delivery");
  const { probe } = await import("../src/server/media/process");
  const { viewingTags } = await import("../src/server/media/metadata");
  const ff = (...args: string[]) =>
    execFileSync(process.env.FFMPEG_PATH || "ffmpeg", ["-v", "error", ...args]);
  writeFileSync(
    marker,
    ";FFMETADATA1\n" +
      Array.from(
        { length: 400 },
        (_, i) =>
          "[CHAPTER]\nTIMEBASE=1/1000\nSTART=" +
          i * 5 +
          "\nEND=" +
          (i + 1) * 5 +
          "\ntitle=PRIVATE CHAPTER " +
          "x".repeat(1024) +
          "\n",
      ).join(""),
  );
  ff(
    "-f",
    "lavfi",
    "-i",
    "color=s=160x90:r=30:d=2",
    "-f",
    "lavfi",
    "-i",
    "sine=d=2:r=48000",
    "-i",
    marker,
    "-map",
    "0:v",
    "-map",
    "1:a",
    "-map_chapters",
    "2",
    "-metadata",
    "location=+01.0000+002.0000/",
    "-metadata:s:a",
    "handler_name=PRIVATE AUDIO",
    "-metadata",
    "comment=PRIVATE FILM",
    "-c:v",
    "libx264",
    "-threads",
    "1",
    "-c:a",
    "aac",
    file,
  );
  const packet = (path: string, track: string) =>
    ff(
      "-i",
      path,
      "-map",
      "0:" + track,
      "-c",
      "copy",
      "-f",
      "hash",
      "-hash",
      "sha256",
      "-",
    )
      .toString()
      .trim();
  const approved = await sha256(file);
  const ctrl = new AbortController();
  const view = () => delivery(file, approved, ctrl.signal);
  const before = await probe(file);
  expect(before.chapterCount).toBeGreaterThan(0);
  expect(JSON.stringify(before)).toMatch(/PRIVATE/);
  expect(viewingTags(before)).toBe(false);
  const [a, b] = await Promise.all([view(), view()]);
  expect(a).toBe(b);
  expect(a).not.toBe(file);
  const after = await probe(a);
  expect(viewingTags(after)).toBe(true);
  expect(
    JSON.stringify([after.tags, ...after.streams.map((s) => s.tags)]),
  ).not.toMatch(/PRIVATE|location/i);
  expect(after.video?.nb_frames).toBe("60");
  for (const s of ["a", "v"]) expect(packet(a, s)).toBe(packet(file, s));
  const clean = await sha256(a);
  chmodSync(a, 0o600);
  writeFileSync(a, readFileSync(file));
  expect(await sha256(await view())).toBe(clean);
  expect(await sha256(file)).toBe(approved);
  appendFileSync(file, "changed");
  await expect(view()).rejects.toThrow();
});
