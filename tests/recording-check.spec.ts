import { expect, test } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { recordingProject } from "./recording-check-fixture";

test("audition both joins of the saved mix on a phone and focus the named cut without editing", async ({
  page,
}) => {
  const { IMPORT_ROOT, WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const p = recordingProject();
  p.id = randomUUID();
  p.catalog = { ...p.catalog!, projectId: p.id };
  p.name = "El paseo";
  const root = join(WORKSPACE_ROOT, p.id);
  const dir = join(root, "artifacts");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, p.output!.id);
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-stream_loop",
    "1",
    "-i",
    join(IMPORT_ROOT, "Prueba", "B.mp4"),
    "-t",
    "6",
    "-c",
    "copy",
    file,
  ]);
  p.output!.receipt!.final = {
    ...p.output!.receipt!.final,
    sha256: createHash("sha256").update(readFileSync(file)).digest("hex"),
  };
  const db = new DatabaseSync(join(WORKSPACE_ROOT, "jobs.sqlite"));
  db.exec(
    "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,data TEXT)",
  );
  const saved = JSON.stringify(p);
  db.prepare("INSERT INTO projects(id,data) VALUES(?,?)").run(p.id, saved);
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/projects/" + p.id + "/director");
    const cue = page.getByRole("region", { name: "Escucha sugerida" });
    await expect(cue).toBeVisible({ timeout: 10000 });
    await expect(cue).toContainText("El paseo");
    await expect(cue).toContainText("Toma 3");
    await expect(cue).toContainText("00:03:00");
    expect(await cue.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
      true,
    );
    const bounds = await cue.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
    const audio = cue.locator("audio");
    await expect(audio).toHaveJSProperty("paused", true);
    await audio.evaluate((e: HTMLAudioElement) =>
      e.addEventListener(
        "play",
        () => {
          e.dataset.started = String(e.currentTime);
        },
        { once: true },
      ),
    );
    const play = cue.getByRole("button", { name: "Escuchar entrada y salida" });
    const exportPath = "**/api/media/" + p.id + "/" + p.output!.id + "?view=1";
    await page.route(exportPath, (route) => route.fulfill({ status: 404 }), {
      times: 1,
    });
    await play.focus();
    await play.press("Enter");
    await expect(cue.getByRole("status")).toContainText(
      "No se pudo reproducir",
      { timeout: 3000 },
    );
    await play.press("Enter");
    await expect
      .poll(
        () =>
          audio.evaluate((e: HTMLAudioElement) => Number(e.dataset.started)),
        { timeout: 5000 },
      )
      .toBeCloseTo(2, 1);
    await expect
      .poll(() => audio.evaluate((e: HTMLAudioElement) => e.currentTime))
      .toBeGreaterThan(4.5);
    await expect(audio).toHaveJSProperty("paused", true);
    expect(
      await audio.evaluate((e: HTMLAudioElement) => e.currentTime),
    ).toBeCloseTo(5.5, 1);
    await expect(
      page.getByRole("button", { name: "Guardar y exportar", exact: true }),
    ).toHaveCount(0);

    await cue
      .getByRole("button", { name: "Revisar el nivel de la toma 3" })
      .press("Enter");
    const level = page.getByRole("combobox", {
      name: "Nivel original de esta toma",
      exact: true,
    });
    await expect(level).toBeFocused({ timeout: 3000 });
    await expect(level).toHaveValue("0");
    await level.selectOption("6");
    await expect(cue).toBeHidden();
    await page.getByRole("button", { name: "Deshacer", exact: true }).click();
    await expect(cue).toBeVisible();
    await page.getByRole("button", { name: "Hablar con el director" }).click();
    const dialog = page.getByRole("dialog");
    const chatCue = dialog.getByRole("region", { name: "Escucha sugerida" });
    await expect(chatCue).toContainText("Toma 3");
    await chatCue.getByRole("button", { name: "Seleccionar toma 3" }).click();
    await expect(
      dialog.getByRole("combobox", { name: "Toma seleccionada" }),
    ).toHaveValue("3");
    await chatCue.getByRole("button", { name: "Omitir sugerencia" }).click();
    await dialog.getByRole("button", { name: "Cerrar director" }).click();
    await expect(cue).toBeHidden();
    expect(
      db.prepare("SELECT data FROM projects WHERE id=?").get(p.id)!.data,
    ).toBe(saved);
  } finally {
    db.prepare("DELETE FROM projects WHERE id=?").run(p.id);
    db.close();
    rmSync(root, { recursive: true, force: true });
  }
});
