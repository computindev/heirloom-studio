import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { returnedMarks } from "./returned-marks";
import { hash } from "../src/server/editorial/bounds";

test("proteger una respuesta, cambiar la foto, recortar el plano y exportar desde el móvil", async ({
  page,
}) => {
  test.setTimeout(200000);
  const env = JSON.parse(process.env.HS_TEST_ENV!);
  Object.assign(process.env, env);
  const db = await import("../src/server/jobs/db");
  const ff = (...args: string[]) =>
    execFileSync("ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-filter_threads",
      "1",
      "-filter_complex_threads",
      "1",
      "-threads",
      "1",
      ...args,
    ]);
  const name = "Respuesta-" + randomUUID();
  const album = join(env.IMPORT_ROOT, name);
  const fixture = mkdtempSync(join(tmpdir(), "hs-answer-"));
  const bed = name + ".wav";
  mkdirSync(album, { recursive: true });
  const sql = new DatabaseSync(join(env.WORKSPACE_ROOT, "jobs.sqlite"));
  sql.exec("PRAGMA busy_timeout=5000");
  try {
    const lines = ["Que habia en el patio", "Una ventana azul"];
    const spans: { inFrame: number; outFrame: number; text: string }[] = [];
    let start = 60;
    for (const [i, line] of lines.entries()) {
      const path = join(fixture, i + ".wav");
      ff(
        "-f",
        "lavfi",
        "-i",
        "flite=text='" + line + "'",
        "-ar",
        "48000",
        path,
      );
      const seconds = Number(
        execFileSync(
          "ffprobe",
          [
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "csv=p=0",
            path,
          ],
          { encoding: "utf8" },
        ),
      );
      const end = start + Math.ceil(seconds * 30);
      spans.push({ inFrame: start, outFrame: end, text: line });
      start = end + 15;
    }
    const duration = Math.ceil((start + 60) / 30);
    const input = join(album, "voz.mov");
    ff(
      "-f",
      "lavfi",
      "-i",
      "color=c=red:s=192x108:r=30:d=" + duration,
      "-i",
      join(fixture, "0.wav"),
      "-i",
      join(fixture, "1.wav"),
      "-filter_complex",
      "[1:a]adelay=" +
        spans[0].inFrame * 1600 +
        "S[a];[2:a]adelay=" +
        spans[1].inFrame * 1600 +
        "S[b];[a][b]amix=normalize=0,apad[audio]",
      "-map",
      "0:v",
      "-map",
      "[audio]",
      "-t",
      String(duration),
      "-c:a",
      "pcm_s16le",
      "-threads",
      "1",
      input,
    );
    for (const color of ["blue", "orange"])
      ff(
        "-f",
        "lavfi",
        "-i",
        "color=c=" + color + ":s=192x108",
        "-frames:v",
        "1",
        "-threads",
        "1",
        join(album, color + ".png"),
      );
    ff("-f", "lavfi", "-i", "sine=f=233:d=18", join(env.IMPORT_ROOT, bed));
    const { projectId } = db.command({
      action: "create",
      commandId: randomUUID(),
      name,
      folderId: hash(name),
      musicId: hash(bed),
      targetFrames: 180,
      photos: true,
      mode: "manual",
    });
    const ready = async (revision: number) => {
      await expect
        .poll(
          () => {
            const p = db.get(projectId);
            if (p.run.status === "failed") throw Error(p.run.error);
            return p.run.status === "succeeded" && p.output?.revision;
          },
          { timeout: 85000, intervals: [200, 500] },
        )
        .toBe(revision);
      return db.get(projectId);
    };
    const first = await ready(1);
    const catalog = first.catalog!;
    const source = catalog.clips.find((c) => !c.photo)!;
    const photos = catalog.clips.filter((c) => c.photo);
    // Deterministic timed words for the two synthesized lines. Use the real
    // imported media, score, publication, and all subsequent save/export paths.
    Object.assign(source, {
      voice: spans.map(({ inFrame, outFrame }) => ({ inFrame, outFrame })),
      transcript: spans,
    });
    first.edl = { ...first.edl!, catalogHash: hash(catalog) };
    sql
      .prepare("UPDATE projects SET data=? WHERE id=?")
      .run(JSON.stringify(first), projectId);
    const end = spans[1].outFrame;
    const boundary = spans[1].inFrame;
    const recording = {
      clipId: source.clipId,
      keepOriginalAudio: true,
      muteMusic: true,
    };
    const acts = [
      [{ ...recording, inFrame: 10, outFrame: boundary }],
      [{ ...recording, inFrame: boundary, outFrame: end + 7 }],
      [
        {
          clipId: photos[0].clipId,
          inFrame: 24,
          outFrame: 84,
          keepOriginalAudio: false,
        },
      ],
    ];
    db.command({
      action: "save",
      projectId,
      expectedRevision: 1,
      commandId: randomUUID(),
      draft: { acts },
    });
    const original = await ready(2);
    const originalMedia = readFileSync(
      db.artifact(original, original.output!.id),
    );
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/projects/" + projectId + "/director");
    const bench = page.locator(".bench");
    const strip = bench.locator(".filmstrip a");
    await strip.nth(1).click();
    const context = bench.getByLabel(
      "Incluir el contexto audible antes y después",
    );
    await context.check();
    const protect = bench.getByRole("button", {
      name: /^Proteger respuesta completa/,
    });
    const extended = await protect.textContent();
    await context.uncheck();
    expect(await protect.textContent()).not.toBe(extended);
    const playChoice = bench.getByRole("button", { name: /^Oír original/ });
    const excerpt = page.waitForResponse((r) => {
      const url = new URL(r.url());
      return url.searchParams.get("moment") === source.clipId;
    });
    await playChoice.click();
    const preview = bench.locator(".answerPreview video");
    await expect(preview).toHaveJSProperty("paused", false, { timeout: 12000 });
    const requested = new URL((await excerpt).url()).searchParams;
    expect([requested.get("from"), requested.get("to")]).toEqual([
      String(spans[0].inFrame),
      String(end),
    ]);
    // AAC priming and tail padding can extend the container clock, never the selected source.
    const excerptDuration = await preview.evaluate(
      (v) => (v as HTMLVideoElement).duration,
    );
    expect(
      Math.abs(excerptDuration - (end - spans[0].inFrame) / 30),
    ).toBeLessThan(0.05);
    await expect(
      bench.locator(".answerPreview").getByText("Seguir con el clip"),
    ).toHaveCount(0);
    await expect(bench.locator(".monitor video")).toHaveJSProperty(
      "paused",
      true,
    );
    await context.check();
    await expect(preview).toHaveCount(0);
    await context.uncheck();
    await protect.click();
    await expect(
      bench.locator(".filmstrip a[aria-label*='Respuesta protegida']"),
    ).toHaveCount(2);
    await expect(bench.locator(".keptPosition")).toContainText(
      "Respuesta protegida",
    );
    await bench.getByTitle("Ir al inicio de la respuesta protegida").click();
    const monitor = bench.locator(".monitor video");
    await expect(monitor).toHaveJSProperty("paused", true);
    await expect
      .poll(() =>
        monitor.evaluate((v) =>
          Math.round((v as HTMLVideoElement).currentTime * 30),
        ),
      )
      .toBe(spans[0].inFrame);
    const save = bench.getByRole("button", { name: "Guardar y exportar" });
    await expect(save).toBeEnabled();
    await bench.getByText("Ajuste fino y sonido de la toma").click();
    await strip.first().click();
    const photo = bench.getByLabel("Foto sobre la voz");
    await photo.selectOption(photos[0].clipId);
    await photo.selectOption(photos[1].clipId);
    await expect(save).toBeEnabled();
    await strip.nth(1).click();
    const shorten = bench.getByRole("button", {
      name: "Mover corte siguiente -5 f",
    });
    await shorten.click();
    await expect(save).toBeEnabled();
    await shorten.click();
    await expect(bench.getByRole("alert")).toContainText("respuesta protegida");
    await expect(save).toBeDisabled();
    await bench.getByRole("button", { name: "Deshacer", exact: true }).click();
    await expect(save).toBeEnabled();
    await bench.getByText("Continuar otro día").click();
    const copied = page.waitForEvent("download");
    await bench
      .getByRole("button", { name: "Descargar copia del borrador" })
      .click();
    const raw = JSON.parse(
      readFileSync((await (await copied).path())!, "utf8"),
    );
    expect(raw.current.keptMoment.answer).toMatchObject({
      inFrame: spans[0].inFrame,
      outFrame: end,
    });
    // Rolling a cut gives the removed five frames to the next photograph.
    expect(raw.current.durationFrames).toBe(original.edl!.durationFrames);
    expect(raw.current.acts[1][0].outFrame).toBe(end + 2);
    expect(raw.current.acts[2][0].inFrame).toBe(19);
    await page.reload();
    await expect(
      bench.getByText("Quedó un montaje sin exportar"),
    ).toBeVisible();
    await expect(
      bench.getByText("El proyecto cambió en otra sesión"),
    ).toHaveCount(0);
    await bench.getByRole("button", { name: "Recuperar borrador" }).click();
    await expect(bench.locator(".keptPosition")).toContainText(
      "Respuesta protegida",
    );
    await expect(save).toBeEnabled();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(375);
    await save.click();
    const published = await ready(3);
    expect(published.edl!.keptMoment).toMatchObject({
      clipId: source.clipId,
      inFrame: spans[0].inFrame,
      outFrame: end,
      answer: { mixChanges: [] },
    });
    expect(published.edl!.acts.flat()[0].cutawayPhotoId).toBe(photos[1].clipId);
    expect(published.edl!.acts.flat()[1].outFrame).toBe(end + 2);
    expect(published.output!.receipt!.final.passed).toBe(true);
    expect(readFileSync(db.artifact(published, original.output!.id))).toEqual(
      originalMedia,
    );
    const thumbnail = (file: string, frame: number) =>
      ff(
        "-ss",
        String(frame / 30),
        "-i",
        file,
        "-an",
        "-vf",
        "crop=16:16,scale=1:1",
        "-frames:v",
        "1",
        "-threads",
        "1",
        "-pix_fmt",
        "rgb24",
        "-f",
        "rawvideo",
        "pipe:1",
      );
    const film = db.artifact(published, published.output!.id);
    const ref = thumbnail(db.artifact(published, photos[1].keyframeIds[1]), 0);
    const center = thumbnail(film, Math.floor((boundary - 10) / 2));
    expect(center.length).toBe(3);
    expect(
      Math.max(...center.map((channel, i) => Math.abs(channel - ref[i]))),
    ).toBeLessThan(10);
    // Compare the delivered waveform at the original source clock, including
    // the question, silence between turns and the last sample of the answer.
    const samples = (file: string, at: number) => {
      const b = ff(
        "-i",
        file,
        "-vn",
        "-af",
        "aresample=12000,atrim=start_sample=" +
          at * 400 +
          ":end_sample=" +
          (at + end - spans[0].inFrame) * 400,
        "-ac",
        "1",
        "-ar",
        "12000",
        "-f",
        "f32le",
        "pipe:1",
      );
      return new Float32Array(b.buffer, b.byteOffset, b.length / 4);
    };
    const a = samples(input, spans[0].inFrame),
      b = samples(
        db.artifact(published, published.output!.id),
        spans[0].inFrame - 10,
      );
    expect(a.length).toBe((end - spans[0].inFrame) * 400);
    expect(b.length).toBe(a.length);
    // Programme mastering moves the gain during speech. Test every frame
    // on the original clock so a loud word cannot hide a missing quiet one.
    // The sources are synthesized, including a 15-frame digital pause.
    const samplesPerFrame = 400;
    for (let start = 0; start < a.length; start += samplesPerFrame) {
      let xy = 0,
        xx = 0,
        yy = 0;
      for (let i = start; i < start + samplesPerFrame; i++) {
        xy += a[i] * b[i];
        xx += a[i] * a[i];
        yy += b[i] * b[i];
      }
      const frame = spans[0].inFrame + start / samplesPerFrame;
      const label = "Source frame " + frame;
      if (frame >= spans[0].outFrame && frame < spans[1].inFrame) {
        // Allow low-level resampler and AAC tails on the adjoining frames.
        expect(Math.sqrt(yy / samplesPerFrame), label).toBeLessThan(0.0001);
      } else {
        expect(xx, label).toBeGreaterThan(0);
        expect(xy / Math.sqrt(xx * yy), label).toBeGreaterThan(0.98);
        // Correlation by itself would pass an almost inaudible copy.
        expect(Math.sqrt(yy / xx), label).toBeGreaterThan(0.8);
        expect(Math.sqrt(yy / xx), label).toBeLessThan(5);
      }
    }
    await returnedMarks(page, published, spans[0].inFrame + 3);
    expect(db.get(projectId).revision).toBe(3);
  } finally {
    sql.close();
    rmSync(fixture, { recursive: true, force: true });
    rmSync(album, { recursive: true, force: true });
    rmSync(join(env.IMPORT_ROOT, bed), { force: true });
  }
});
