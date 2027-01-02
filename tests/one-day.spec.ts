import { expect, test, type Route } from "@playwright/test";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cameraJpeg } from "./year-capture-fixture";
import type { Project } from "../src/schemas/commands";

const digest = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
const ff = (...args: string[]) =>
  execFileSync(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-filter_threads",
      "1",
      "-threads",
      "1",
      ...args,
    ],
    { maxBuffer: 8 * 1024 * 1024 },
  );

function album() {
  const files = readdirSync("public/demo")
    .filter((n) => n.endsWith(".jpg"))
    .sort();
  // Photographs are repository demo material. Both afternoons and all camera
  // timestamps are fictional. Neither import order nor filename orders a day.
  const rows = [
    ["k12", 5, "2003:10:09 16:05:00"],
    ["b44", 1, "2003:10:08 16:20:00"],
    ["w05", 6, "2003:10:08 15:48:00"],
    ["a72", 7, "2003:10:09 13:10:00"],
    ["n08", 0, "2003:10:08 15:04:00"],
    ["r16", 4, ""],
    ["q62", 3, "2003:10:08 15:25:00"],
    ["h21", 2, "2003:10:08 16:57:00"],
  ] as const;
  return rows.map(([name, index, timestamp]) => {
    const jpeg = ff(
      "-i",
      join("public/demo", files[index]),
      "-vf",
      "scale=640:360:force_original_aspect_ratio=increase,crop=640:360",
      "-map_metadata",
      "-1",
      "-frames:v",
      "1",
      "-threads",
      "1",
      "-f",
      "mjpeg",
      "-",
    );
    return {
      name: name + ".jpg",
      mimeType: "image/jpeg",
      buffer: timestamp ? cameraJpeg(timestamp, 0x9003, jpeg) : jpeg,
    };
  });
}

test("descubrir un día, quitar una foto y ver solo los originales aprobados", async ({
  page,
}, info) => {
  test.setTimeout(240000);
  const files = album();
  const video = ff(
    "-f",
    "lavfi",
    "-i",
    "smptebars=s=320x180:r=30:d=2",
    "-c:v",
    "libx264",
    "-threads",
    "1",
    "-movflags",
    "frag_keyframe+empty_moov",
    "-f",
    "mp4",
    "-",
  );
  const ambience = ff(
    "-f",
    "lavfi",
    "-i",
    "anoisesrc=color=pink:amplitude=0.18:sample_rate=48000:seed=88",
    "-af",
    "highpass=f=110,lowpass=f=900,afade=t=in:d=0.4,afade=t=out:st=17:d=1",
    "-ac",
    "2",
    "-t",
    "18",
    "-c:a",
    "pcm_s16le",
    "-f",
    "wav",
    "-",
  );
  const outside: string[] = [];
  await page.route("**/*", (route) => {
    if (
      /^https?:/.test(route.request().url()) &&
      new URL(route.request().url()).hostname !== "127.0.0.1"
    ) {
      outside.push(route.request().url());
      return route.abort();
    }
    return route.continue();
  });
  const localPosts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") localPosts.push(r.url());
  });
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Dos tardes de prueba");
  const upload = page.waitForResponse(
    (r) => r.url().endsWith("/api/import") && r.ok(),
  );
  await page.getByLabel("Seleccionar archivos").setInputFiles([
    ...Array.from({ length: 226 }, (_, i) => ({
      ...files[5],
      name: "x" + String(i).padStart(3, "0") + ".jpg",
    })),
    ...files,
    { name: "u40.mp4", mimeType: "video/mp4", buffer: video },
    { name: "aire.wav", mimeType: "audio/wav", buffer: ambience },
  ]);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  const { folderId, musicId } = await (await upload).json();
  await expect(page.getByLabel("Pista musical")).toHaveValue(musicId);
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByLabel(/Quiero elegir la historia/).check();
  await page.getByRole("button", { name: "Descubrir historias" }).click();
  const discover = page.getByRole("link", {
    name: "Buscar fotos de un mismo día",
  });
  await expect(discover).toBeVisible({ timeout: 90000 });
  await discover.click();
  const panel = page.getByRole("region", { name: "Fotos de un mismo día" });
  const search = panel.getByRole("button", {
    name: "Buscar días en mis fotos",
  });
  await expect(search).toBeVisible();
  const { WORKSPACE_ROOT, IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const id = new URL(page.url()).pathname.split("/")[2];
  const project = (): Project => {
    const db = new DatabaseSync(join(WORKSPACE_ROOT, "jobs.sqlite"), {
      readOnly: true,
    });
    try {
      return JSON.parse(
        String(
          db.prepare("SELECT data FROM projects WHERE id=?").get(id)!.data,
        ),
      );
    } finally {
      db.close();
    }
  };
  const p = project();
  expect(p.catalog!.clips).toHaveLength(9);
  expect(p.edl).toBeUndefined();
  await page.getByText("Recuerdos entre años", { exact: true }).click();
  const correction = {
    sourceHash: digest(files[6].buffer),
    year: 2003,
    month: 10,
    day: 3,
    event: "Nota privada de prueba",
    evidence: "Cuaderno de prueba",
  };
  await page.getByLabel("Importar notas").setInputFiles({
    name: "nota.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 1, entries: [correction] })),
  });
  await expect(page.getByText(/1 nota privada/)).toBeVisible();
  await page.getByText("Recuerdos entre años", { exact: true }).click();
  const before = [...localPosts];
  const scanResponse = page.waitForResponse((r) => {
    const req = r.request();
    if (req.method() !== "POST" || !r.url().includes("_serverFn")) return false;
    const data = req.postData();
    return !!data?.includes('"projectId"') && data.includes(p.id);
  });
  await search.click();
  const scan = await scanResponse;
  expect(scan.headers()["cache-control"]).toContain("no-store");
  expect(before).not.toContain(scan.url());
  const choose = panel.getByRole("combobox", { name: "Elige un día" });
  await expect(choose.locator("option")).toHaveText([
    "8 de octubre de 2003 · 4 fotos",
    "9 de octubre de 2003 · 2 fotos",
  ]);
  await expect(panel.getByText(/234 JPEG revisados/)).toBeVisible();
  expect(localPosts.filter((url) => url === scan.url())).toHaveLength(2);
  const originals = panel.locator("fieldset");
  await expect(originals.getByRole("checkbox")).toHaveCount(4);
  await choose.selectOption("2003-10-09");
  await expect(originals.getByRole("checkbox")).toHaveCount(2);
  await panel.getByRole("button", { name: "Cerrar la búsqueda" }).click();
  expect(project()).toEqual(p);
  await page.locator("#un-dia > summary").click();
  await search.click();
  await expect(choose).toHaveValue("2003-10-08");
  const preview = panel.getByRole("region", { name: "Propuesta de película" });
  await preview.getByText("Probar con música").click();
  const approve = panel.getByRole("button", { name: "Aprobar y exportar" });
  await expect(approve).toBeVisible();
  await originals.getByRole("checkbox", { name: /15:48:00/ }).uncheck();
  await expect(approve).toHaveCount(0);
  await expect(preview).toContainText("3 fotos");
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator("body")).toBeVisible();
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await panel.screenshot({ path: info.outputPath("mobile.png") });
  await page.setViewportSize({ width: 1280, height: 940 });
  await panel.screenshot({ path: info.outputPath("review.png") });
  await preview.getByText("Probar con música").click();
  const selected = [files[4], files[1], files[7]];
  const albumDir = readdirSync(IMPORT_ROOT).find(
    (name) => digest(JSON.stringify(name)) === folderId,
  )!;
  const sourceDir = join(IMPORT_ROOT, albumDir);
  const name = readdirSync(sourceDir).find(
    (n) =>
      n.endsWith(".jpg") &&
      digest(readFileSync(join(sourceDir, n))) === digest(selected[0].buffer),
  )!;
  const path = join(sourceDir, name);
  const attempted = page.waitForRequest((request) => {
    const data = request.postData();
    return (
      request.method() === "POST" &&
      request.url().includes("_serverFn") &&
      !!data?.includes(p.id) &&
      data.includes('"notesRevision"') &&
      data.includes('"day"')
    );
  });
  writeFileSync(path, files[5].buffer);
  try {
    await approve.click();
    await expect(preview.getByRole("alert")).toContainText(
      "La selección del día cambió",
    );
    expect(project()).toEqual(p);
  } finally {
    writeFileSync(path, selected[0].buffer);
  }
  // Keep the owner on the choice being verified even when the server
  // hasn't yet received the approval.
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = false;
  // Library polling and unrelated Home requests can race a click. Hold
  // only the second submission to the same server function we just exercised.
  const approvalUrl = (await attempted).url();
  const holdApproval = async (route: Route) => {
    if (route.request().method() === "POST") {
      started = true;
      await held;
    }
    await route.fallback();
  };
  await page.route(approvalUrl, holdApproval);
  try {
    await approve.click();
    await expect.poll(() => started).toBe(true);
    await expect(choose).toBeDisabled();
    const summary = page.locator("#un-dia > summary");
    await summary.press("Enter");
    await expect(panel).toBeVisible();
    await expect(choose).toBeDisabled();
    await expect(choose).toHaveValue("2003-10-08");
    await expect(
      originals.getByRole("checkbox", { name: /15:48:00/ }),
    ).not.toBeChecked();
  } finally {
    release();
    await page.unroute(approvalUrl, holdApproval);
  }
  await page.getByRole("link", { name: "Ver la exportación" }).click();
  const player = page.locator("video[controls]").first();
  await expect(player).toBeVisible({ timeout: 90000 });
  const final = project();
  expect(final.output?.receipt?.final.passed).toBe(true);
  const shots = final.edl!.acts.flat();
  const hashes = shots.map(
    (c) => final.catalog!.clips.find((x) => x.clipId === c.clipId)!.sourceHash,
  );
  expect(hashes).toEqual(selected.map((f) => digest(f.buffer)));
  expect(shots.every((s) => s.inFrame === 0 && !s.keepOriginalAudio)).toBe(
    true,
  );
  const perPhoto = shots[0].outFrame;
  expect(shots.map((s) => s.outFrame)).toEqual([perPhoto, perPhoto, perPhoto]);
  expect(JSON.stringify(final)).not.toContain(correction.event);
  expect(JSON.stringify(final)).not.toContain("2003-10-08");
  const noted = new DatabaseSync(join(WORKSPACE_ROOT, "private-years.sqlite"), {
    readOnly: true,
  });
  try {
    const row = noted
      .prepare("SELECT revision,data FROM memories WHERE project=?")
      .get(id)!;
    expect(row.revision).toBe(1);
    expect(JSON.parse(String(row.data)).entries).toEqual([correction]);
  } finally {
    noted.close();
  }
  const playback = await player.evaluate(async (el: HTMLVideoElement) => {
    el.muted = false;
    el.currentTime = 0;
    const end = new Promise<void>((resolve) =>
      el.addEventListener("ended", () => resolve(), { once: true }),
    );
    await el.play();
    await end;
    return {
      ended: el.ended,
      volume: el.volume,
      muted: el.muted,
      duration: el.duration,
      decoded: el.getVideoPlaybackQuality().totalVideoFrames,
    };
  });
  expect(playback.ended).toBe(true);
  expect(playback.muted).toBe(false);
  expect(playback.volume).toBeGreaterThan(0);
  expect(playback.duration).toBeCloseTo(final.edl!.durationFrames / 30, 1);
  expect(playback.decoded).toBeGreaterThan(60);
  expect(outside).toEqual([]);
  const mp4 = join(WORKSPACE_ROOT, id, "artifacts", final.output!.id);
  copyFileSync(mp4, info.outputPath("one-day.mp4"));
  const candidates = files.map((f) =>
    execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-threads",
        "1",
        "-i",
        "pipe:0",
        "-frames:v",
        "1",
        "-vf",
        "scale=32:18:flags=area",
        "-pix_fmt",
        "rgb24",
        "-f",
        "rawvideo",
        "-",
      ],
      { input: f.buffer },
    ),
  );
  const frames = ff(
    "-i",
    mp4,
    "-vf",
    "scale=32:18:flags=area",
    "-pix_fmt",
    "rgb24",
    "-f",
    "rawvideo",
    "-",
  );
  const pixels = 32 * 18 * 3;
  expect(frames.length).toBe(final.edl!.durationFrames * pixels);
  const nearest: string[] = [];
  let largestError = 0,
    smallestLead = 255;
  for (let offset = 0; offset < frames.length; offset += pixels) {
    const frame = frames.subarray(offset, offset + pixels);
    const differences = candidates
      .map((original, i) => ({
        i,
        mae:
          original.reduce((sum, v, j) => sum + Math.abs(v - frame[j]), 0) /
          pixels,
      }))
      .sort((a, b) => a.mae - b.mae);
    nearest.push(files[differences[0].i].name);
    largestError = Math.max(largestError, differences[0].mae);
    smallestLead = Math.min(
      smallestLead,
      differences[1].mae - differences[0].mae,
    );
  }
  expect(nearest).toEqual(
    selected.flatMap((f) => Array(perPhoto).fill(f.name)),
  );
  expect(largestError).toBeLessThan(8);
  writeFileSync(
    info.outputPath("measurements.json"),
    JSON.stringify(
      {
        imported: 235,
        jpegFiles: 234,
        scanRequests: 2,
        indexed: p.catalog!.clips.length,
        days: [4, 2],
        approved: selected.map((f) => f.name),
        framesPerPhoto: perPhoto,
        frames: nearest.length,
        playback,
        largestError,
        smallestLead,
        bytes: readFileSync(mp4).length,
        externalRequests: outside.length,
      },
      null,
      2,
    ),
  );
});
