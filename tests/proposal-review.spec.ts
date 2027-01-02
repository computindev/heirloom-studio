import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { scores } from "../src/scores";
import { writeScore } from "../src/server/media/score";
import { compile } from "../src/server/editorial/bounds";
import { captionProject } from "./caption-project";
import { capturePassage } from "./passage-capture";

function seedReview(root: string, p: ReturnType<typeof captionProject>) {
  const dir = join(root, p.id, "artifacts");
  mkdirSync(dir, { recursive: true });
  const duration = p.catalog!.clips[0].frames / 30;
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=160x90:r=30:d=" + duration,
    "-f",
    "lavfi",
    "-i",
    "sine=f=300:d=" + duration,
    "-threads",
    "1",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    join(dir, p.catalog!.clips[0].proxyId),
  ]);
  const db = new DatabaseSync(join(root, "jobs.sqlite"));
  db.exec(
    "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,data TEXT)",
  );
  db.prepare("INSERT INTO projects (id,data) VALUES (?,?)").run(
    p.id,
    JSON.stringify(p),
  );
  const saved = () =>
    db.prepare("SELECT data FROM projects WHERE id=?").get(p.id)!.data;
  return { db, saved, dir };
}

test("a family can audit a long pending edit on a phone without changing the saved version", async ({
  page,
}) => {
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const p = captionProject(null, {
    clipId: "voice",
    sourceHash: "a".repeat(64),
    frames: 39 * 96,
    description: "Grabación del jardín",
    proxyId: "a".repeat(64) + ".mp4",
  });
  p.id = randomUUID();
  p.name = "El jardín de casa";
  p.output = undefined;
  const source = p.catalog!.clips[0];
  p.catalog = { ...p.catalog!, projectId: p.id, clips: [source] };
  function acts(proposed: boolean) {
    return [0, 1, 2].map((i) => {
      const cut = (j: number) => ({
        clipId: "voice",
        inFrame: (13 * i + j) * 96 + (proposed ? 12 : 6),
        outFrame: (13 * i + j + 1) * 96,
        keepOriginalAudio: !proposed || j === 1,
        muteMusic: proposed && j === 1,
        locked: true,
        cutId: i + "-" + j,
      });
      return [
        cut(0),
        ...Array.from({ length: 12 }, (_, j) => cut(j + 1)),
      ] as const;
    });
  }
  p.edl = compile({ acts: acts(false) }, p.catalog, p.revision);
  p.proposal = compile({ acts: acts(true) }, p.catalog, p.revision + 1);
  p.proposalId = randomUUID();
  p.proposalSource = "agent";
  p.proposalFinish = {
    color: "natural",
    dissolve: false,
    title: "Las tardes en casa",
    credit: "",
  };
  const { db, saved } = seedReview(root, p);
  const initial = saved();
  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/projects/" + p.id + "/director");
    const review = page.getByRole("region", { name: "Propuesta pendiente" });
    await expect(review).toBeVisible({ timeout: 8000 });
    const totals = review.getByRole("table", {
      name: "Comparación de versiones",
    });
    await expect(
      totals.getByRole("row", { name: /Sonido original/ }),
    ).toContainText("39 tomas");
    await expect(
      totals.getByRole("row", { name: /Sonido original/ }),
    ).toContainText("3 tomas");
    await expect(review.getByText(/una sola grabación/)).toBeVisible();
    await expect(
      review.getByText("Las tardes en casa", { exact: true }),
    ).toBeVisible();
    await expect(review).not.toContainText("1 tramo distinto");
    await expect(
      review.getByText(/1\. Grabación del jardín/).first(),
    ).toBeHidden();
    expect(
      await review.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    const chooser = review.getByLabel("Momento para comparar");
    await chooser.selectOption("removedAudio");
    const jump = review.getByRole("button", { name: "Ir al momento" });
    await jump.focus();
    await page.keyboard.press("Enter");
    const compare = review.getByRole("region", {
      name: "Comparación de montaje",
    });
    await expect(compare.getByLabel("Posición del montaje")).toHaveValue("0");
    await expect(
      compare.getByRole("button", { name: "Versión guardada" }),
    ).toHaveAttribute("aria-pressed", "true");
    const accept = review.getByRole("button", { name: "Aceptar y exportar" });
    await expect(accept).toBeDisabled();
    await chooser.selectOption("pause");
    await jump.click();
    await expect(compare.getByLabel("Posición del montaje")).toHaveValue("84");
    await expect(accept).toBeEnabled();
    await expect(compare.locator("video")).toHaveJSProperty("muted", false);
    await review.getByText("Detalle de las tomas por acto").click();
    const act = review.getByText(/Acto 2 · 13 tomas/);
    await act.focus();
    await page.keyboard.press("Enter");
    const shot = review.getByRole("button", { name: "Comparar toma 14" });
    await expect(shot).toHaveAccessibleName("Comparar toma 14 · 00:36:12");
    await expect(shot.locator("..")).toContainText(
      "Entrada 1260 f · Salida 1344 f",
    );
    await shot.click();
    await expect(compare.getByLabel("Posición del montaje")).toHaveValue(
      "1092",
    );
    await compare.getByRole("button", { name: "Versión guardada" }).click();
    await expect(accept).toBeDisabled();
    await expect(
      review.getByText("Detalle de la versión guardada", { exact: true }),
    ).toBeVisible();
    await review.getByText(/Acto 2 · 13 tomas/).click();
    await expect(shot.locator("..")).toContainText(
      "Entrada 1254 f · Salida 1344 f",
    );
    await compare
      .getByRole("button", { name: "Propuesta", exact: true })
      .click();
    await expect(accept).toBeEnabled();
    expect(saved()).toBe(initial);
  } finally {
    db.close();
  }
});

test("keyboard audition skips the shared cake photo and pause to inspect the added pause and removed portrait", async ({
  page,
}) => {
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const p = captionProject(null, {
    frames: 450,
    proxyId: "a".repeat(64) + ".mp4",
  });
  p.id = randomUUID();
  p.name = "El cumpleaños";
  p.output = undefined;
  const source = p.catalog!.clips[0];
  const photos = ["La torta", "Retrato de la abuela"].map((description, i) => {
    const clipId = (i ? "b" : "c").repeat(64),
      still = clipId + ".jpg";
    return {
      ...source,
      clipId,
      sourceHash: clipId,
      description,
      photo: true,
      frames: 120,
      hasAudio: false,
      keyframeIds: [still, still, still],
    };
  });
  p.catalog = { ...p.catalog!, projectId: p.id, clips: [source, ...photos] };
  function acts(proposed: boolean) {
    const cut = (i: number, photo?: string) => ({
      clipId: source.clipId,
      cutId: String(i),
      locked: true,
      inFrame: i * 90,
      outFrame: (i + 1) * 90,
      keepOriginalAudio: true,
      muteMusic: i === 0 || (proposed && i === 2),
      ...(photo ? { cutawayPhotoId: photo } : {}),
    });
    return [
      [cut(0, photos[0].clipId)],
      [cut(1), cut(2)],
      [cut(3, proposed ? undefined : photos[1].clipId), cut(4)],
    ] as const;
  }
  p.edl = compile({ acts: acts(false) }, p.catalog, p.revision);
  p.proposal = compile({ acts: acts(true) }, p.catalog, p.revision + 1);
  p.proposalId = randomUUID();
  p.proposalSource = "agent";
  p.proposalFinish = {
    color: "natural",
    dissolve: false,
    title: "",
    credit: "",
    quietEnding: true,
  };
  const { db, saved, dir } = seedReview(root, p);
  try {
    for (const [i, c] of photos.entries())
      copyFileSync(
        join(
          "public/demo",
          i
            ? "1470770841072-f978cf4d019e.jpg"
            : "1470071459604-3b5ec3a7fe05.jpg",
        ),
        join(dir, c.keyframeIds[0]),
      );
    const initial = saved();
    await page.setViewportSize({ width: 320, height: 750 });
    await page.goto("/projects/" + p.id + "/director");
    const r = page.getByRole("region", { name: "Propuesta pendiente" });
    const c = r.getByRole("region", { name: "Comparación de montaje" });
    const accept = r.getByRole("button", { name: "Aceptar y exportar" });
    for (const [kind, frame, side] of [
      ["pause", 180, "Propuesta"],
      ["overlay", 292, "Versión guardada"],
      ["ending", 270, "Propuesta"],
    ] as const) {
      await r.getByLabel("Momento para comparar").selectOption(kind);
      await r.getByRole("button", { name: "Ir al momento" }).focus();
      await page.keyboard.press("Enter");
      await expect(
        r.getByText("Comparar cortes y sonido", { exact: true }),
      ).toBeFocused();
      await expect(c.getByLabel("Posición del montaje")).toHaveValue(
        String(frame),
      );
      await expect(
        c.getByRole("button", { name: side, exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      if (side === "Versión guardada") {
        await expect(accept).toBeDisabled();
        await expect(
          c.getByRole("img", { name: /Retrato de la abuela/ }),
        ).toBeVisible();
      } else await expect(accept).toBeEnabled();
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
    expect(saved()).toBe(initial);
  } finally {
    db.close();
  }
});

test("a keyboard listener compares both local levels after an inserted photo and leaves the saved edit intact", async ({
  page,
}) => {
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const p = captionProject(null, {
    frames: 300,
    description: "Grabación del patio",
    proxyId: "a".repeat(64) + ".mp4",
  });
  p.id = randomUUID();
  p.output = undefined;
  const source = p.catalog!.clips[0];
  const photo = {
    ...source,
    clipId: "photo",
    sourceHash: "still",
    description: "El patio",
    photo: true,
    hasAudio: false,
    frames: 120,
  };
  p.catalog = { ...p.catalog!, projectId: p.id, clips: [source, photo] };
  const cut = (
    inFrame: number,
    outFrame: number,
    originalReduction?: 6 | 9,
  ) => ({
    clipId: source.clipId,
    inFrame,
    outFrame,
    keepOriginalAudio: true,
    ...(originalReduction ? { originalReduction } : {}),
  });
  const intro = cut(0, 60, 6);
  const shifted = cut(255, 285, 6);
  p.edl = compile(
    { acts: [[intro], [cut(60, 150)], [cut(150, 240, 9), cut(240, 255)]] },
    p.catalog,
    p.revision,
  );
  p.proposal = compile(
    {
      acts: [
        [
          { ...cut(0, 45), clipId: photo.clipId, keepOriginalAudio: false },
          intro,
        ],
        [cut(70, 150, 9)],
        [cut(150, 240), shifted],
      ],
    },
    p.catalog,
    p.revision + 1,
  );
  p.proposalSource = "history";
  p.proposalId = randomUUID();
  p.musicId = scores[0].id;
  p.musicFrames = p.edl.durationFrames;
  p.grid = {
    musicHash: "d".repeat(64) + ".wav",
    beats: [],
    onsets: [],
    method: "none",
    confidence: null,
  };
  const { db, saved, dir } = seedReview(root, p);
  try {
    await writeScore(
      scores[0],
      p.musicFrames,
      join(dir, p.grid.musicHash),
      new AbortController().signal,
    );
    const initial = saved();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/projects/" + p.id + "/director");
    const review = page.getByRole("region", { name: "Propuesta pendiente" });
    const groups = review.getByRole("group", {
      name: /^Toma .*Grabación del patio/,
    });
    await expect(groups).toHaveCount(2, { timeout: 8000 });
    const first = groups.first();
    await expect(first).toHaveAccessibleName(
      "Toma 3 · Grabación del patio · 00:03:15",
    );
    const savedCue = first.getByRole("button", {
      name: /Escuchar guardada.*toma 2.*0 dB/i,
    });
    const proposalCue = first.getByRole("button", {
      name: /Escuchar propuesta.*−9 dB/i,
    });
    const compare = review.getByRole("region", {
      name: "Comparación de montaje",
    });
    const accept = review.getByRole("button", { name: "Aceptar y exportar" });
    await review
      .getByLabel("Momento para comparar")
      .selectOption({ label: "Toma 3 · Original de 0 dB a −9 dB · propuesta" });
    await review.getByRole("button", { name: /Ir al momento/ }).click();
    await expect(compare.getByLabel("Posición del montaje")).toHaveValue("105");
    await expect(
      compare.getByRole("button", { name: "Reproducir montaje" }),
    ).toBeVisible();
    const player = compare.locator("video");
    let savedUrls: string[] = [];
    for (const [button, frame, volume, side] of [
      [savedCue, 70, 1, "Versión guardada"],
      [proposalCue, 105, 10 ** (-9 / 20), "Propuesta"],
    ] as const) {
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(
        compare.getByRole("button", { name: side, exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(player).toHaveJSProperty("muted", false);
      await expect
        .poll(() => player.evaluate((v: HTMLVideoElement) => v.duration))
        .toBeCloseTo(80 / 30, 1);
      expect(
        await player.evaluate((v: HTMLVideoElement) => v.volume),
      ).toBeCloseTo(volume);
      await expect
        .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
        .toBeGreaterThan(0.05);
      await expect
        .poll(async () =>
          Number(await compare.getByLabel("Posición del montaje").inputValue()),
        )
        .toBeGreaterThan(frame);
      if (side === "Versión guardada") {
        savedUrls = await compare
          .locator("video,audio")
          .evaluateAll((els) => els.map((el) => (el as HTMLMediaElement).src));
        expect(savedUrls).toHaveLength(2);
        await expect(accept).toBeDisabled();
        await expect(compare).not.toContainText(
          "La imagen cambia en la propuesta",
        );
      } else {
        await expect(accept).toBeEnabled();
        // The inserted photo changes the duration of this piano score.
        // The worker returns exactly this side's 80-frame stereo WAV.
        const bytes = await compare
          .locator("audio")
          .evaluate(
            async (el: HTMLAudioElement) =>
              (await (await fetch(el.src)).arrayBuffer()).byteLength,
          );
        expect(bytes).toBe(44 + 80 * 6400);
        const released = await page.evaluate(
          (urls) =>
            Promise.all(
              urls.map((url) =>
                fetch(url).then(
                  () => false,
                  () => true,
                ),
              ),
            ),
          savedUrls,
        );
        expect(released).toEqual([true, true]);
      }
    }
    const position = compare.getByLabel("Posición del montaje");
    // Allow the short preview to finish, then move back inside the changed interval.
    await expect(
      compare.getByRole("button", { name: "Reproducir montaje" }),
    ).toBeVisible({ timeout: 5000 });
    await expect(position).toHaveValue("184");
    // The saved side remounts a video. Its edit coordinate must survive even
    // when metadata arrives after the user has switched from the proposal.
    const proxy = "**/api/media/" + p.id + "/" + source.proxyId;
    let openProxy = () => {};
    const delayed = new Promise<void>((resolve) => {
      openProxy = resolve;
    });
    await page.route(proxy, async (route) => {
      await delayed;
      await route.continue();
    });
    try {
      await position.fill("112");
      await compare.getByRole("button", { name: "Versión guardada" }).click();
      await expect(position).toHaveValue("77");
      await expect(player).toHaveJSProperty("readyState", 0, { timeout: 3000 });
    } finally {
      openProxy();
    }
    await expect
      .poll(
        () =>
          player.evaluate((v: HTMLVideoElement) =>
            v.readyState >= 2 && !v.seeking
              ? Math.round(v.currentTime * 30)
              : null,
          ),
        { timeout: 8000 },
      )
      .toBe(77);
    await expect(position).toHaveValue("77");
    await compare
      .getByRole("button", { name: "Propuesta", exact: true })
      .click();
    await expect(position).toHaveValue("112");
    const restore = groups.last();
    await expect(restore).toHaveAccessibleName(
      "Toma 4 · Grabación del patio · 00:06:05",
    );
    await expect(
      restore.getByRole("button", {
        name: /Escuchar guardada.*toma 3.*−9 dB/i,
      }),
    ).toBeVisible();
    await restore
      .getByRole("button", { name: /Escuchar propuesta.*0 dB/i })
      .click();
    await expect(player).toHaveJSProperty("volume", 1);
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0.05);
    // Simulate a background tab even if headless Chromium keeps it visible.
    const pausedOnHide = await player.evaluate((el: HTMLVideoElement) => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
      const stopped = el.paused;
      Reflect.deleteProperty(document, "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      return stopped;
    });
    expect(pausedOnHide).toBe(true);
    await expect(
      compare.getByRole("button", { name: "Reproducir montaje" }),
    ).toBeVisible();
    await expect(player).toHaveJSProperty("paused", true);
    for (const [legend, label, frame, side] of [
      [/Guardada · Toma 4/, "Ver fragmento · 0 dB", "240", "Versión guardada"],
      [/Propuesta · Toma 5/, "Ver fragmento · −6 dB", "275", "Propuesta"],
    ] as const) {
      await review
        .getByRole("group", { name: legend })
        .getByRole("button", { name: label })
        .click();
      await expect(
        compare.getByRole("button", { name: side, exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(compare.getByLabel("Posición del montaje")).toHaveValue(
        frame,
      );
      await expect(player).toHaveJSProperty("paused", true);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(390);
    expect(saved()).toBe(initial);
  } finally {
    db.close();
  }
});

async function stallPlayingPreview(page: Page, after: number) {
  const time = await page.waitForFunction((threshold) => {
    const video = document.querySelector<HTMLVideoElement>(
      ".compareEdits video",
    );
    const score = document.querySelector<HTMLAudioElement>(
      ".compareEdits audio",
    );
    if (
      !video ||
      !score ||
      video.paused ||
      score.paused ||
      video.currentTime <= threshold ||
      score.currentTime <= 0.15
    )
      return false;
    const before = video.currentTime;
    const stop = performance.now() + 1600;
    while (performance.now() < stop) {
      /* Stall frame, timer and media callbacks; the audio renderer runs separately. */
    }
    return before;
  }, after);
  return time.jsonValue();
}

test("a stalled owner tab plays only the shared picture, microphone and score", async ({
  page,
  request,
}) => {
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const clipId = "b".repeat(64);
  const p = captionProject(null, {
    clipId,
    frames: 120,
    proxyId: clipId + "-2.mp4",
  });
  p.id = randomUUID();
  p.output = undefined;
  const clip = p.catalog!.clips[0];
  p.catalog = { ...p.catalog!, projectId: p.id, clips: [clip] };
  p.evidence = {
    [clipId]: {
      sampleFrames: [41, 0, 119],
      sampling: "fixture",
      audioOffsetSamples: 0,
      provider: "fixture",
    },
  };
  const cut = (inFrame: number, outFrame: number, originalReduction?: 9) => ({
    clipId,
    inFrame,
    outFrame,
    keepOriginalAudio: true,
    ...(originalReduction ? { originalReduction } : {}),
  });
  p.edl = compile(
    { acts: [[cut(0, 21)], [cut(41, 75)], [cut(75, 110)]] },
    p.catalog,
    p.revision,
  );
  p.proposal = compile(
    { acts: [[cut(0, 30)], [cut(41, 73, 9)], [cut(75, 110)]] },
    p.catalog,
    p.revision + 1,
  );
  p.proposalId = randomUUID();
  p.proposalSource = "agent";
  p.grid = {
    musicHash: "e".repeat(64) + ".wav",
    beats: [],
    onsets: [],
    method: "none",
    confidence: null,
  };
  const { db, saved, dir } = seedReview(root, p);
  const ff = (...args: string[]) =>
    execFileSync("ffmpeg", ["-nostdin", "-y", "-v", "error", ...args]);
  const marker = (from: number, to: number, a: number, b: number, c: number) =>
    `aevalsrc='0.35*sin(2*PI*t*if(lt(n,${from * 1600}),${a},if(lt(n,${to * 1600}),${b},${c})))':s=48000:d=4`;
  try {
    const initial = saved();
    const wav = join(dir, clipId + ".wav");
    ff("-f", "lavfi", "-i", marker(41, 73, 2600, 400, 4200), wav);
    ff(
      "-f",
      "lavfi",
      "-i",
      "aevalsrc='0.35*sin(2*PI*t*if(lt(n,21*1600),3400,if(lt(n,30*1600),1500,if(lt(n,53*1600),1800,if(lt(n,62*1600),2200,5400)))))':s=48000:d=4",
      join(dir, p.grid.musicHash),
    );
    ff(
      "-f",
      "lavfi",
      "-i",
      "color=lime:s=160x90:r=30:d=4,drawbox=color=red:t=fill:enable='lt(n,41)',drawbox=color=blue:t=fill:enable='gte(n,73)'",
      "-f",
      "lavfi",
      "-i",
      marker(41, 73, 2600, 900, 4200),
      "-threads",
      "1",
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
      join(dir, clip.proxyId),
    );

    const path = "/api/media/" + p.id + "/" + clip.proxyId;
    const query = new URLSearchParams({
      listen: p.proposalId,
      clip: clipId,
      from: "41",
      to: "73",
    });
    for (const [name, value] of [
      ["clip", "another"],
      ["listen", "old"],
      ["from", "40"],
      ["to", "74"],
      ["to", "Infinity"],
      ["score", "other"],
    ]) {
      const bad = new URLSearchParams(query);
      bad.set(name, value);
      expect((await request.get(path + "?" + bad)).status()).toBe(404);
    }
    expect(
      (
        await request.get(path + "?" + query, {
          headers: { origin: "http://other.invalid" },
        })
      ).status(),
    ).toBe(404);
    const passageUrl = path + "?" + query;
    const replace = db.prepare("UPDATE projects SET data=? WHERE id=?");
    replace.run(JSON.stringify({ ...p, proposalId: randomUUID() }), p.id);
    expect((await request.get(passageUrl)).status()).toBe(404);
    replace.run(
      JSON.stringify({
        ...p,
        catalog: { ...p.catalog, clips: [{ ...clip, frames: 121 }] },
      }),
      p.id,
    );
    expect((await request.get(passageUrl)).status()).toBe(404);
    replace.run(initial, p.id);
    const track = join(dir, p.grid.musicHash);
    renameSync(track, track + ".waiting");
    ff("-f", "lavfi", "-i", "anullsrc=r=48000:d=1", track);
    expect((await request.get(passageUrl + "&score=saved")).status()).toBe(404);
    // A camera album can have an imported score that ends halfway through
    // its last movie frame. Only that endpoint may be completed with silence.
    const ending = {
      ...p,
      edl: compile(
        { acts: [[cut(75, 110)], [cut(0, 21)], [cut(41, 73)]] },
        p.catalog,
        p.revision,
      ),
      proposal: compile(
        { acts: [[cut(75, 110)], [cut(0, 30)], [cut(41, 73, 9)]] },
        p.catalog,
        p.revision + 1,
      ),
    };
    const frames = ending.proposal.durationFrames;
    for (const [missing, extra, musicId, status] of [
      [200, 0, p.musicId, 200],
      [800, 0, p.musicId, 200],
      [801, 0, p.musicId, 404],
      [200, 1, p.musicId, 404],
      [200, 0, scores[0].id, 404],
    ] as const) {
      replace.run(
        JSON.stringify({ ...ending, musicId, musicFrames: frames + extra }),
        p.id,
      );
      ff(
        "-f",
        "lavfi",
        "-i",
        `anullsrc=r=48000,atrim=end_sample=${frames * 1600 - missing}`,
        track,
      );
      expect((await request.get(passageUrl + "&score=proposal")).status()).toBe(
        status,
      );
    }
    replace.run(initial, p.id);
    renameSync(track + ".waiting", track);
    const repeated = await Promise.all(
      Array.from({ length: 8 }, () => request.get(passageUrl)),
    );
    expect(repeated.some((res) => res.status() === 429)).toBe(true);
    expect(repeated.some((res) => res.ok())).toBe(true);
    expect(repeated.every((res) => res.ok() || res.status() === 429)).toBe(
      true,
    );
    const excerpt = await request.get(passageUrl);
    expect(excerpt.ok()).toBe(true);
    expect(excerpt.headers()["cache-control"]).toContain("no-store");
    expect(excerpt.headers()["x-heirloom-passage"]).toBe("1");
    const picture = execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-i",
        "pipe:0",
        "-map",
        "0:v:0",
        "-vf",
        "scale=1:1",
        "-pix_fmt",
        "rgb24",
        "-f",
        "rawvideo",
        "pipe:1",
      ],
      { input: await excerpt.body() },
    );
    expect(picture.length).toBe(32 * 3);
    for (let i = 0; i < picture.length; i += 3) {
      expect(picture[i + 1]).toBeGreaterThan(220);
      expect(picture[i] + picture[i + 2]).toBeLessThan(30);
    }
    for (const [side, source] of [
      ["guardada", "wav"],
      ["propuesta", "proxy"],
    ] as const) {
      if (source === "proxy") unlinkSync(wav);
      const snapshot = () =>
        readdirSync(dir)
          .sort()
          .map((file) => [
            file,
            createHash("sha256")
              .update(readFileSync(join(dir, file)))
              .digest("hex"),
          ]);
      const files = snapshot();
      await page.goto("/projects/" + p.id + "/director");
      const review = page.getByRole("region", { name: "Propuesta pendiente" });
      await review
        .getByText("Comparar cortes y sonido", { exact: true })
        .click();
      await page.evaluate(capturePassage, ".compareEdits");
      const compare = review.getByRole("region", {
        name: "Comparación de montaje",
      });
      await compare.getByRole("button", { name: "Repetir toma" }).click();
      const listen = review.getByRole("button", {
        name: new RegExp("Escuchar " + side, "i"),
      });
      if (source === "wav") {
        const proxy = join(dir, clip.proxyId);
        renameSync(proxy, proxy + ".waiting");
        // The catalog still claims 120 frames, but this incomplete local
        // restore has just four picture frames left after the requested start.
        ff(
          "-f",
          "lavfi",
          "-i",
          "color=red:s=160x90:r=30:d=1.5",
          "-threads",
          "1",
          "-c:v",
          "libx264",
          proxy,
        );
        await listen.click();
        await expect(compare.getByRole("alert")).toContainText(
          "fragmento compartido",
        );
        await expect(compare.locator("video")).not.toHaveAttribute("src", /.+/);
        renameSync(proxy + ".waiting", proxy);
        const retry = compare.getByRole("button", {
          name: "Reintentar fragmento",
        });
        // A generic video response with a successful status is still the
        // wrong resource for paired listening.
        const isPicture = (u: URL) =>
          u.pathname === path &&
          u.searchParams.has("listen") &&
          !u.searchParams.has("score");
        await page.route(
          isPicture,
          (r) => r.fulfill({ path: proxy, contentType: "video/mp4" }),
          { times: 1 },
        );
        const generic = page.waitForResponse(
          (r) => isPicture(new URL(r.url())) && r.status() === 200,
        );
        await retry.click();
        await generic;
        await expect(compare.getByRole("alert")).toContainText(
          "fragmento compartido",
        );
        await expect(compare.locator("video")).not.toHaveAttribute("src", /.+/);
        await expect(compare.locator("audio")).not.toHaveAttribute("src", /.+/);
        await retry.click();
      } else await listen.click();
      await expect(compare.locator("video")).toHaveAttribute("src", /^blob:/);
      await expect(compare.locator("video")).not.toHaveAttribute(
        "poster",
        /.+/,
      );
      await expect(compare.locator("audio")).toHaveAttribute("src", /^blob:/);
      expect(await stallPlayingPreview(page, 0.15)).toBeLessThan(0.8);
      await expect(compare.getByLabel("Posición del montaje")).toHaveValue(
        side === "guardada" ? "52" : "61",
      );
      await expect(compare.locator("video")).toHaveJSProperty("paused", true);
      await expect(compare.locator("audio")).toHaveJSProperty("paused", true);
      const measurement = await page.evaluate(() => window.readPassage());
      await test.info().attach("speaker-output-" + source, {
        contentType: "application/json",
        body: JSON.stringify(measurement),
      });
      const [
        mic,
        proxyMic,
        savedScore,
        commonScore,
        proposalScore,
        ...outside
      ] = measurement.amps;
      expect(source === "wav" ? mic : proxyMic).toBeGreaterThan(0.07);
      expect(source === "wav" ? proxyMic : mic).toBeLessThan(0.02);
      expect(commonScore).toBeGreaterThan(0.02);
      expect(side === "guardada" ? savedScore : proposalScore).toBeGreaterThan(
        0.02,
      );
      expect(side === "guardada" ? proposalScore : savedScore).toBeLessThan(
        0.015,
      );
      expect(Math.max(...outside)).toBeLessThan(0.02);
      expect(measurement.tail).toBeLessThan(0.001);
      if (side === "propuesta") {
        // Calibrate the tap against the ordinary full-media preview. The
        // same renderer must detect the following tone when it is available.
        await compare.getByLabel("Posición del montaje").fill("32");
        await expect(compare.locator("video")).toHaveAttribute("src", path);
        await compare
          .getByRole("button", { name: "Reproducir montaje" })
          .click();
        await stallPlayingPreview(page, 43 / 30 + 0.1);
        await expect
          .poll(() => page.evaluate(() => window.readPassage().amps[7]))
          .toBeGreaterThan(0.07);
        await test.info().attach("full-preview-control", {
          contentType: "application/json",
          body: JSON.stringify(
            await page.evaluate(() => window.readPassage().amps[7]),
          ),
        });
      }
      expect(snapshot()).toEqual(files);
    }
    expect(saved()).toBe(initial);
  } finally {
    db.close();
  }
});
