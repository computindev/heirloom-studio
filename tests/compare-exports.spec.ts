import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, renameSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { hash } from "../src/server/editorial/bounds";
import { captionProject } from "./caption-project";

async function pair(
  page: Page,
  missing?: "current" | "older" | "delayed" | "rerender" | "legacy",
  stopped = false,
) {
  const { WORKSPACE_ROOT: root, IMPORT_ROOT } = JSON.parse(
    process.env.HS_TEST_ENV!,
  );
  Object.assign(process.env, { WORKSPACE_ROOT: root, IMPORT_ROOT });
  const p = captionProject();
  p.id = randomUUID();
  p.catalog = { ...p.catalog!, projectId: p.id };
  if (stopped) p.run.status = "cancelled";
  const main = p.output!;
  const previous = {
    ...main,
    frames: 60,
    revision: missing === "rerender" ? main.revision : 2,
    receipt: structuredClone(main.receipt),
  };
  p.history = [previous];
  const dir = join(root, p.id, "artifacts");
  mkdirSync(dir, { recursive: true });
  const { verify } = await import("../src/server/render/ffmpeg");
  for (const m of [main, previous]) {
    const id = (m.id = hash([p.id, m.revision, m.frames]) + ".mp4");
    const duration = m.frames / 30;
    m.receipt!.mixId = hash([id, "mix"]);
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=" +
        (m === main ? "teal" : "orange") +
        ":s=320x180:r=30:d=" +
        duration,
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=" + (m === main ? 1000 : 500) + ":r=48000:d=" + duration,
      "-vf",
      "drawbox=x=140:y=70:w=40:h=40:color=white:t=fill:enable=between(n\\,37\\,37)",
      "-c:v",
      "libx264",
      "-threads",
      "1",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-ac",
      "2",
      "-af",
      "volume=7dB",
      ...(missing === "legacy"
        ? [
            "-metadata",
            "location=+01.0000+002.0000/",
            "-metadata:s:a",
            "handler_name=PRIVATE",
          ]
        : []),
      join(dir, id),
    ]);
    m.receipt!.final = await verify(join(dir, id), m.frames, undefined, {
      width: 320,
      height: 180,
    });
    expect(m.receipt!.final.passed).toBe(true);
  }
  if (missing === "legacy") delete previous.receipt;
  const absent = join(dir, (missing === "current" ? main : previous).id);
  if (missing === "current" || missing === "older")
    renameSync(absent, absent + ".hold");
  const db = new DatabaseSync(join(root, "jobs.sqlite"), { timeout: 5000 });
  try {
    // Save the private track before this film moves into history. An old
    // publication cannot acquire captions after the next render.
    const prior = {
      ...p,
      revision: previous.revision,
      output: previous,
      history: [],
      edl: {
        ...p.edl!,
        revision: previous.revision,
        durationFrames: previous.frames,
      },
    };
    db.prepare("INSERT INTO projects VALUES(?,?)").run(
      p.id,
      JSON.stringify(missing === "delayed" ? prior : p),
    );
  } finally {
    db.close();
  }
  let release = () => {};
  if (missing === "delayed") {
    const { writeOwnerCaptionTrack } =
      await import("../src/server/owner-captions");
    await writeOwnerCaptionTrack({
      edition: {
        projectId: p.id,
        revision: previous.revision,
        artifactId: previous.id,
        sha256: previous.receipt!.final.sha256,
      },
      generation: 0,
      track: { cues: [{ inFrame: 17, outFrame: 35, text: "Esperemos aquí" }] },
    });
    const advance = new DatabaseSync(join(root, "jobs.sqlite"), {
      timeout: 5000,
    });
    try {
      advance
        .prepare("UPDATE projects SET data=? WHERE id=?")
        .run(JSON.stringify(p), p.id);
    } finally {
      advance.close();
    }
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/" + previous.id + "?view=1", async (route) => {
      await blocked;
      await route.continue();
    });
  }
  await page.goto("/projects/" + p.id + "/preview");
  const select = page.getByLabel("Comparar con otra exportación");
  await select.selectOption({ index: 1 });
  const videos = page.locator("video");
  await expect(videos).toHaveCount(2);
  const a = videos.first(),
    b = videos.last();
  if (missing !== "current") await expect(a).toHaveJSProperty("duration", 4);
  const original = page.getByRole("button", {
    name: "A · Versión 3",
    exact: true,
  });
  const other = page.getByRole("button", {
    name: "B · Versión " + previous.revision,
    exact: true,
  });
  return {
    a,
    b,
    original,
    other,
    select,
    p,
    release,
    repair: () => renameSync(absent + ".hold", absent),
  };
}
test("two tagged editions are safe to download, including the one saved before receipts", async ({
  page,
}) => {
  const { p, other, b } = await pair(page, "legacy");
  await expect(b).toHaveJSProperty("duration", 2);
  for (const movie of [p.output!, p.history![0]]) {
    if (movie !== p.output) await other.click();
    const pending = page.waitForEvent("download");
    await page
      .locator('.exportComparison a[download$=".mp4"]:visible')
      .first()
      .click();
    const downloaded = await pending;
    const dest = await downloaded.path();
    const { WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
    const path = join(WORKSPACE_ROOT, p.id, "artifacts", movie.id);
    const tags = (file: string) =>
      execFileSync(
        "ffprobe",
        [
          "-v",
          "error",
          "-show_entries",
          "format_tags:stream_tags",
          "-of",
          "json",
          file,
        ],
        { encoding: "utf8" },
      );
    expect(tags(path)).toMatch(/PRIVATE|location/);
    expect(tags(dest)).not.toMatch(/PRIVATE|location/);
    const legacy = await page.request.get(
      "/api/media/" + p.id + "/" + movie.id,
      { headers: { Range: "bytes=0-2047" } },
    );
    expect(legacy.status()).toBe(206);
    expect(legacy.headers()["cache-control"]).toContain("no-store");
    expect(await legacy.body()).toEqual(readFileSync(dest).subarray(0, 2048));
  }
});

test("alternate editions follow the same frame with a single audible player at phone width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { a, b, original, other, select } = await pair(page);
  await expect(b).toHaveJSProperty("duration", 2);
  await expect(other).toBeVisible({ timeout: 4000 });
  await expect(a).toBeVisible();
  await expect(b).toBeHidden();
  await a.evaluate((v) => {
    const video = v as HTMLVideoElement;
    video.currentTime = 37 / 30 + 0.0003;
    video.volume = 0.4;
    video.playbackRate = 0.75;
  });
  await other.click();
  await expect(b).toBeVisible();
  await expect(a).toBeHidden();
  await expect(other).toHaveAttribute("aria-pressed", "true");
  await expect(b).toHaveJSProperty("paused", true);
  await expect(b).toHaveJSProperty("volume", 0.4);
  await expect(b).toHaveJSProperty("playbackRate", 0.75);
  const frame = () =>
    page
      .locator("video:visible")
      .evaluate((v) => Math.floor((v as HTMLVideoElement).currentTime * 30));
  await expect.poll(frame).toBe(37);
  // Only the 38th decoded picture carries a white square.
  const marker = () =>
    page.locator("video:visible").evaluate((v) => {
      const video = v as HTMLVideoElement;
      if (video.seeking || video.readyState < 2) return false;
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 180;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(video, 0, 0);
      return ctx.getImageData(160, 90, 1, 1).data[2] > 225;
    });
  await expect.poll(marker).toBe(true);
  await other.press("a");
  await expect.poll(frame).toBe(37);
  await expect(a).toBeVisible();
  await expect.poll(marker).toBe(true);
  await original.press("b");
  await expect(b).toBeVisible();
  await expect.poll(frame).toBe(37);
  await b.evaluate(async (v) => {
    const video = v as HTMLVideoElement;
    video.currentTime = 0.1;
    await video.play();
  });
  await original.click();
  await expect(a).toHaveJSProperty("paused", false);
  await expect(b).toHaveJSProperty("paused", true);
  await expect(a).toHaveJSProperty("muted", false);
  await expect(page.locator("video")).toHaveCount(2);
  await a.evaluate((v) => {
    const e = v as HTMLVideoElement;
    e.pause();
    e.currentTime = 2.6;
    e.muted = true;
  });
  await other.click();
  await expect(page.getByText(/termina antes de este punto/)).toBeVisible();
  await expect(a).toBeVisible();
  await expect.poll(frame).toBe(78);
  await page.getByRole("button", { name: "Comparar el inicio" }).click();
  await expect.poll(frame).toBe(0);
  await other.click();
  await expect(b).toHaveJSProperty("muted", true);
  await expect(b).toBeVisible();
  await expect.poll(frame).toBe(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBe(0);
  await b.evaluate((v) => {
    (v as HTMLVideoElement).currentTime = 0.8;
  });
  await select.selectOption("");
  await expect(page.locator("video")).toHaveCount(1);
  await expect.poll(frame).toBe(24);
  await expect(a).toBeVisible();
  await expect(a).toHaveJSProperty("paused", true);
});
test("compare unobstructed pictures on a narrow phone and download exactly the visible export", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 704 });
  const { a, b, select, p, other, original } = await pair(page);
  const viewer = page.getByRole("link", { name: "Descargar visor familiar" });
  await expect(viewer).toBeVisible({ timeout: 4000 });
  const handoff = page.waitForEvent("download");
  await viewer.click();
  const file = await handoff;
  expect(file.suggestedFilename()).toBe("ver-en-familia.html");
  expect(readFileSync(await file.path(), "utf8")).toBe(
    readFileSync("public/ver-en-familia.html", "utf8"),
  );
  const originalBox = await a.boundingBox();
  expect(await select.locator("option").last().innerText()).toBe(
    "Versión 2 · 00:02",
  );
  const visibleDownload = page.locator(
    '.exportComparison a[download$=".mp4"]:visible',
  );
  const clear = page.getByRole("button", { name: "Ocultar controles" });
  const show = page.getByRole("button", { name: "Mostrar controles" });
  await a.evaluate(async (v) => {
    (v as HTMLVideoElement).playbackRate = 0.25;
    await (v as HTMLVideoElement).play();
  });
  await clear.click({ timeout: 5000 });
  await expect(a).toHaveJSProperty("paused", true);
  await expect(a).toHaveJSProperty("controls", false);
  await expect(show).toHaveAttribute("aria-pressed", "true");
  for (const [button, player, edition] of [
    [other, b, p.history![0]!],
    [original, a, p.output!],
  ] as const) {
    await button.click();
    await expect(player).toBeVisible();
    await expect(player).toHaveJSProperty("controls", false);
    await expect(visibleDownload).toHaveCount(1);
    await expect(visibleDownload).toContainText("Versión " + edition.revision, {
      ignoreCase: true,
    });
    const box = await player.boundingBox();
    expect(box!.height).toBeCloseTo(originalBox!.height, 1);
    expect(
      (await visibleDownload.boundingBox())!.y - box!.y - box!.height,
    ).toBeLessThan(28);
    const pending = page.waitForEvent("download");
    await visibleDownload.click();
    const file = await pending;
    expect(file.suggestedFilename()).toContain(
      "-v" + edition.revision + ".mp4",
    );
    expect(
      createHash("sha256")
        .update(readFileSync(await file.path()))
        .digest("hex"),
    ).toBe(edition.receipt!.final.sha256);
  }
  await show.click();
  await expect(a).toHaveJSProperty("controls", true);
  await clear.click();
  await select.selectOption("");
  await expect(a).toHaveJSProperty("controls", true);
});

test("a phrase can be read while its video is still opening but never seeks the hidden player", async ({
  page,
}) => {
  const { a, b, other, release } = await pair(page, "delayed");
  try {
    await page
      .getByText("Subtítulos locales de la versión 2", { exact: true })
      .click();
    const group = page.locator(".localCaptions").last();
    await group
      .getByRole("button", { name: /Diálogo/ })
      .click({ timeout: 7000 });
    const cue = group.getByRole("button", { name: /Esperemos aquí/ });
    const search = group.getByRole("searchbox");
    await expect(other).toBeDisabled({ timeout: 3000 });
    await expect(cue).toBeDisabled({ timeout: 3000 });
    await expect(
      group.getByRole("button", { name: "Subtítulos", exact: true }),
    ).toBeDisabled();
    await search.press("Enter");
    await expect(a).toBeVisible();
    await expect(b).toHaveJSProperty("currentTime", 0);
    release();
    await expect(cue).toBeEnabled();
    await search.press("Enter");
    await expect(b).toBeVisible();
    await expect
      .poll(() =>
        b.evaluate((v) => Math.floor(30 * (v as HTMLVideoElement).currentTime)),
      )
      .toBe(17);
  } finally {
    release();
  }
});

test("two renders of a single revision keep distinct download names and their own players", async ({
  page,
}) => {
  const { a, b, original, other, p } = await pair(page, "rerender");
  const download = page.locator(
    '.exportComparison a[download$=".mp4"]:visible',
  );
  const expected = [p.output!, p.history![0]!].map(
    (f) => p.name + "-v3-" + f.id.slice(0, 8) + ".mp4",
  );
  await expect(download).toHaveAttribute("download", expected[0]!);
  await other.click();
  await expect(download).toHaveAttribute("download", expected[1]!);
  expect(expected[0]).not.toBe(expected[1]);
  await b.evaluate(async (v) => {
    const player = v as HTMLVideoElement;
    player.playbackRate = 0.25;
    await player.play();
  });
  await original.press("a");
  await expect(a).toHaveJSProperty("paused", false);
  await expect(b).toHaveJSProperty("paused", true);
  const detached = await a.elementHandle();
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const db = new DatabaseSync(join(root, "jobs.sqlite"), { timeout: 5000 });
  try {
    db.prepare("UPDATE projects SET data=? WHERE id=?").run(
      JSON.stringify({ ...p, output: p.history![0], history: [p.output!] }),
      p.id,
    );
  } finally {
    db.close();
  }
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(page.locator("video")).toHaveCount(1, { timeout: 15000 });
  await expect(a).toHaveJSProperty("paused", true);
  await expect(a).toHaveJSProperty("duration", 2);
  await expect
    .poll(() => detached!.evaluate((v) => (v as HTMLVideoElement).paused))
    .toBe(true);
});
test("a same-version comparison keeps the rescue target on film A while B plays", async ({
  page,
}) => {
  const { other, b, p } = await pair(page, "rerender", true);
  await other.click();
  await b.evaluate(async (v) => {
    const player = v as HTMLVideoElement;
    player.muted = true;
    await player.play();
  });
  const actual = "Versión 3 · Copia " + p.output!.id.slice(0, 10);
  const historical = "Versión 3 · Copia " + p.history![0].id.slice(0, 10);
  await expect(
    page.getByRole("link", { name: "Descargar B · " + historical }),
  ).toBeVisible({ timeout: 6000 });
  await page.getByText("Guardar una copia privada").click();
  const backup = page.getByRole("region", { name: "Copia privada" });
  await expect(backup).toContainText("Última película verificada · " + actual);
  await expect(backup).toContainText(/película A del proyecto.*viendo B/);
  await expect(backup).not.toContainText(historical);
  await backup.getByLabel("Solo esta exportación y su montaje").check();
  const [request] = await Promise.all([
    page.waitForRequest(
      (req) =>
        req.method() === "POST" && !!req.postData()?.includes("lastVerified"),
    ),
    backup
      .getByRole("button", { name: "Guardar sin historial · " + actual })
      .click(),
  ]);
  const body = request.postData()!;
  expect(body).toContain(p.output!.id);
  expect(body).toContain(p.output!.receipt!.final.sha256);
  expect(body).not.toContain(p.history![0].id);
  // This comparison fixture has real movies and no complete editing checkpoint.
  await expect(backup.getByRole("alert")).toContainText(
    "Falta una edición terminada",
  );
});

test("a missing copy leaves the available export playable", async ({
  page,
}) => {
  const { a, select } = await pair(page, "older");
  await expect(page.getByText(/No se pudo abrir la versión 2/)).toBeVisible({
    timeout: 5000,
  });
  await expect(a).toBeVisible();
  await a.evaluate((v) => (v as HTMLVideoElement).play());
  await expect(a).toHaveJSProperty("paused", false);
  await select.selectOption("");
  await expect(page.getByText(/No se pudo abrir la versión 2/)).toHaveCount(0);
  await expect(a).toHaveJSProperty("paused", false);
});

test("an absent current file can recover while the other edition stays on screen", async ({
  page,
}) => {
  const { a, b, other, original, repair } = await pair(page, "current");
  await expect(b).toHaveJSProperty("duration", 2);
  await expect(page.getByText(/No se pudo abrir la versión 3/)).toBeVisible({
    timeout: 5000,
  });
  await expect(original).toBeDisabled();
  await other.click();
  await expect(b).toBeVisible();
  await b.evaluate((v) => {
    (v as HTMLVideoElement).currentTime = 0.8;
  });
  repair();
  await page.getByRole("button", { name: "Reintentar A" }).click();
  await expect(original).toBeEnabled();
  await expect(b).toBeVisible();
  await original.click();
  await expect(a).toBeVisible();
  await expect(a).toHaveJSProperty("currentTime", 0.8);
});

test("a failed historical player returns to the same point, paused and with the same listening settings", async ({
  page,
}) => {
  const { a, b, other, original } = await pair(page);
  await other.click();
  await b.evaluate(async (v) => {
    const movie = v as HTMLVideoElement;
    movie.muted = true;
    movie.volume = 0.3;
    movie.playbackRate = 0.5;
    const done = new Promise<void>((res) =>
      movie.addEventListener("seeked", () => res(), { once: true }),
    );
    movie.currentTime = 1.2;
    await done;
    movie.focus();
    movie.src = "data:video/mp4,broken";
  });
  await expect(page.getByText(/No se pudo abrir la versión 2/)).toBeVisible({
    timeout: 5000,
  });
  await expect(a).toBeVisible();
  await expect(a).toHaveJSProperty("currentTime", 1.2);
  await expect(a).toHaveJSProperty("volume", 0.3);
  await expect(a).toHaveJSProperty("muted", true);
  await expect(a).toHaveJSProperty("playbackRate", 0.5);
  await expect(a).toHaveJSProperty("paused", true);
  await expect(original).toBeFocused();
  await expect(other).toBeDisabled();
  await a.evaluate((v) => {
    (v as HTMLVideoElement).src = "data:video/mp4,broken";
  });
  await expect(page.getByText(/No se pudo abrir la versión 3/)).toBeVisible();
  await expect(page.getByText(/sigue disponible/)).toHaveCount(0);
  await expect(original).toBeDisabled();
});

test("a new publication clears a running comparison even if the same movie is reused", async ({
  page,
}) => {
  const { p, b, other, select } = await pair(page);
  await other.click();
  await b.evaluate(async (v) => {
    const player = v as HTMLVideoElement;
    player.playbackRate = 0.25;
    await player.play();
  });
  const detached = await b.elementHandle();
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const db = new DatabaseSync(join(root, "jobs.sqlite"), { timeout: 5000 });
  const revision = p.revision + 1;
  try {
    db.prepare("UPDATE projects SET data=? WHERE id=?").run(
      JSON.stringify({
        ...p,
        revision,
        edl: { ...p.edl!, revision },
        output: { ...p.output!, revision },
        history: [p.output!, ...p.history!],
      }),
      p.id,
    );
  } finally {
    db.close();
  }
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(
    page.getByRole("heading", { name: "Versión " + revision, exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await expect(select).toHaveValue("");
  await expect(page.locator("video")).toHaveCount(1);
  await expect(page.locator("video")).toHaveJSProperty("paused", true);
  await expect
    .poll(() => detached!.evaluate((v) => (v as HTMLVideoElement).paused))
    .toBe(true);
});
