import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { captionProject } from "./caption-project";
import { join } from "node:path";

test("hear the quiet return, undo it and compare the same entrance against the saved mix", async ({
  page,
}) => {
  const { IMPORT_ROOT, WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const project = captionProject();
  project.id = randomUUID();
  const silentId = "a".repeat(64);
  const silentProxy = silentId + ".mp4";
  const silent = {
    ...project.catalog!.clips[0],
    clipId: silentId,
    proxyId: silentProxy,
    frames: 120,
    transcript: null,
  };
  project.catalog = {
    ...project.catalog!,
    projectId: project.id,
    clips: [...project.catalog!.clips, silent],
  };
  const [first, middle, last] = project.edl!.acts.flat();
  project.edl = {
    ...project.edl!,
    durationFrames: 180,
    acts: [
      [{ ...first, inFrame: 0, outFrame: 60, muteMusic: true }],
      [
        {
          ...middle,
          clipId: silentId,
          inFrame: 0,
          outFrame: 60,
          keepOriginalAudio: true,
        },
      ],
      [{ ...last, inFrame: 60, outFrame: 120, keepOriginalAudio: false }],
    ],
  };
  project.musicId = "walzer-tender";
  project.musicFrames = 180;
  project.grid = {
    musicHash: "piano",
    method: "none",
    beats: [],
    onsets: [],
    confidence: null,
  };
  const dir = join(WORKSPACE_ROOT, project.id, "artifacts");
  mkdirSync(dir, { recursive: true });
  const wav = join(dir, silentId + ".wav");
  const proxy = join(IMPORT_ROOT, "Prueba", "B.mp4");
  const ff = (...args: string[]) =>
    execFileSync("ffmpeg", ["-v", "error", "-filter_threads", "1", ...args]);
  ff("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo:d=4", wav);
  ff(
    "-i",
    proxy,
    "-i",
    wav,
    "-map",
    "0:v",
    "-map",
    "1:a",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    join(dir, silentProxy),
  );
  await page.goto("/");
  const sql = new DatabaseSync(join(WORKSPACE_ROOT, "jobs.sqlite"));
  sql.exec("PRAGMA busy_timeout=5000");
  sql
    .prepare("INSERT INTO projects(id,data) VALUES(?,?)")
    .run(project.id, JSON.stringify(project));
  const base = "/api/media/" + project.id + "/";
  try {
    await page.route("**" + base + "proxy", (route) =>
      route.fulfill({ path: proxy, contentType: "video/mp4" }),
    );
    await page.route("**" + base + "piano", (route) =>
      route.fulfill({
        path: "public/music/walzer-tender.m4a",
        contentType: "audio/mp4",
      }),
    );
    expect(
      (
        await page.request.get(base + silentProxy + "?micIn=119&micOut=121")
      ).status(),
    ).toBe(404);
    const reading = page.waitForResponse((res) =>
      res.url().endsWith(silentProxy + "?micIn=0&micOut=60"),
    );
    await page.evaluate(
      async ({ entry, project }) => (await import(entry)).mount(project),
      { entry: "/tests/quiet-return-screen.tsx", project },
    );
    const bench = page.locator(".bench");
    await bench.getByText("Ajuste fino y sonido de la toma").click();
    const option = bench.getByRole("checkbox", {
      name: "Suavizar la vuelta de la música",
    });
    await expect(option).not.toBeChecked({ timeout: 3000 });
    await option.check();
    await bench.getByRole("button", { name: "Deshacer", exact: true }).click();
    await expect(option).not.toBeChecked();
    await option.check();
    await bench
      .getByRole("button", { name: "Escuchar la primera vuelta" })
      .click();
    await expect
      .poll(
        () =>
          bench
            .locator(".rush audio")
            .evaluate((a: HTMLAudioElement) => (a.paused ? 0 : a.volume)),
        { timeout: 3000, intervals: [30] },
      )
      .toBeCloseTo(0.32, 5);
    expect(await (await reading).json()).toEqual({ audible: false });
    await bench.getByLabel("Pausar montaje").click();
    await bench.getByRole("button", { name: "Guardar y exportar" }).click();
    await page.getByText(/Comparar cortes y sonido/).click();
    const compare = page.getByRole("region", {
      name: "Comparación de montaje",
    });
    await expect(compare.getByLabel("Posición del montaje")).toHaveValue("30");
    await expect(compare).toContainText("Vuelta suave de la música");
    await expect(compare.locator("video")).toHaveJSProperty("muted", false);
    await expect(compare.locator(".rush audio")).toHaveJSProperty(
      "muted",
      true,
    );
    await compare.getByRole("button", { name: "Versión guardada" }).click();
    await expect(compare.getByLabel("Posición del montaje")).toHaveValue("30");
    await expect(compare).not.toContainText("Vuelta suave de la música");
    await compare.getByLabel("Reproducir montaje").click();
    await expect
      .poll(
        () =>
          compare
            .locator(".rush audio")
            .evaluate((a: HTMLAudioElement) =>
              a.muted || a.paused ? 0 : a.volume,
            ),
        { timeout: 4000, intervals: [30] },
      )
      .toBeCloseTo(0.8, 5);
  } finally {
    sql.prepare("DELETE FROM projects WHERE id=?").run(project.id);
    sql.close();
    rmSync(join(WORKSPACE_ROOT, project.id), { recursive: true, force: true });
  }
});

test("meter a pause between two protected words as part of the recording in Montaje and comparison", async ({
  page,
}) => {
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const p = captionProject(
    [
      { inFrame: 40, outFrame: 60, text: "¿Vienes?" },
      { inFrame: 91, outFrame: 105, text: "Sí." },
    ],
    { voice: [] },
  );
  const [first, middle, last] = p.edl!.acts.flat();
  p.edl = {
    ...p.edl!,
    acts: [
      [{ ...first, muteMusic: true }],
      [
        { ...middle, outFrame: 60 },
        { ...middle, cutId: "pause", inFrame: 60, outFrame: 91 },
      ],
      [{ ...last, inFrame: 91 }],
    ],
    keptMoment: {
      clipId: "voice",
      sourceHash: "original",
      inFrame: 40,
      outFrame: 105,
      keepOriginalAudio: true,
      muteMusic: false,
      answer: { inFrame: 40, outFrame: 105, mixChanges: [] },
    },
  };
  p.musicFrames = 120;
  p.grid = {
    musicHash: "piano",
    method: "none",
    beats: [],
    onsets: [],
    confidence: null,
  };
  await page.route("**/api/media/demo/proxy", (r) =>
    r.fulfill({
      path: join(IMPORT_ROOT, "Prueba", "B.mp4"),
      contentType: "video/mp4",
    }),
  );
  await page.route("**/api/media/demo/piano", (r) =>
    r.fulfill({
      path: "public/music/walzer-tender.m4a",
      contentType: "audio/mp4",
    }),
  );
  const probes: string[] = [];
  await page.route("**/api/media/demo/proxy?micIn=**", (r) => {
    const range = new URL(r.request().url()).search;
    probes.push(range);
    return r.fulfill({ json: { audible: range !== "?micIn=60&micOut=91" } });
  });
  await page.goto("/");
  await page.evaluate(async ({ entry, p }) => (await import(entry)).mount(p), {
    entry: "/tests/quiet-return-screen.tsx",
    p,
  });
  const bench = page.locator(".bench");
  await bench.locator(".filmstrip a").nth(2).click();
  const meter = "?micIn=35&micOut=110";
  await expect.poll(() => probes[0], { timeout: 3000 }).toBe(meter);
  await expect(bench.getByLabel("Posición del montaje")).toHaveValue("70");
  await bench.getByText("Ajuste fino y sonido de la toma").click();
  await bench
    .getByRole("checkbox", { name: "Suavizar la vuelta de la música" })
    .check();
  await bench.getByRole("button", { name: "Guardar y exportar" }).click();
  await page.getByText(/Comparar cortes y sonido/).click();
  const compare = page.getByRole("region", { name: "Comparación de montaje" });
  const cursor = compare.getByLabel("Posición del montaje");
  await cursor.fill("70");
  await expect(cursor).toHaveValue("70");
  await expect.poll(() => probes.length).toBeGreaterThanOrEqual(2);
  await compare.getByRole("button", { name: "Versión guardada" }).click();
  await expect(cursor).toHaveValue("70");
  await expect.poll(() => probes.length).toBeGreaterThanOrEqual(3);
  expect([...new Set(probes)]).toEqual([meter]);
});
