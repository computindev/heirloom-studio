import { expect, test } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Project } from "../src/schemas/commands";

test("rescue and play an editable copy after a new soundtrack fails", async ({
  page,
}, testInfo) => {
  test.setTimeout(180000);
  const { IMPORT_ROOT, WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const name = "La última película";
  const broken = "zz-prueba-" + randomUUID() + ".wav";
  copyFileSync(join(IMPORT_ROOT, "Prueba", "D.mp4"), join(IMPORT_ROOT, broken));
  const db = new DatabaseSync(join(WORKSPACE_ROOT, "jobs.sqlite"), {
    readOnly: true,
  });
  const project = (id: string) =>
    JSON.parse(
      String(db.prepare("SELECT data FROM projects WHERE id=?").get(id)?.data),
    ) as Project;
  try {
    await page.goto("/");
    await page.getByText("Nuevo proyecto").click();
    await page.getByLabel("Nombre del proyecto").fill(name);
    await page
      .getByLabel("Carpeta de vídeos")
      .selectOption({ label: "Prueba" });
    await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
    await page.getByLabel("Duración en segundos").fill("6");
    await page.getByText("Crear montaje").click();
    await expect(page.getByText("Editar montaje")).toBeVisible({
      timeout: 90000,
    });
    const id = new URL(page.url()).pathname.split("/")[2];
    await expect.poll(() => project(id).run.status).toBe("succeeded");
    const complete = project(id);
    await page
      .getByLabel("Cambiar pista y volver a exportar")
      .selectOption({ label: broken });
    await expect(
      page.getByRole("button", { name: "Reintentar", exact: true }),
    ).toBeVisible();
    const failed = project(id);
    expect(failed.run.status).toBe("failed");
    expect(failed.revision).toBe(complete.revision + 1);

    await page.getByRole("link", { name: "Vista previa", exact: true }).click();
    await page.getByText("Guardar una copia privada").click();
    const panel = page.getByRole("region", { name: "Copia privada" });
    await expect(panel).toContainText("Última película verificada · Versión 1");
    await expect(panel.getByRole("checkbox")).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(panel).toBeInViewport();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(390);
    await panel.screenshot({
      path: testInfo.outputPath("version-verificada.png"),
    });
    await panel
      .getByRole("button", { name: "Guardar copia de la versión 1" })
      .click();
    await expect(panel.getByText("Copia verificada")).toBeVisible();
    const folder = (await panel.locator("code").innerText()).split("/").at(-1)!;
    expect(folder).toContain("-v1-");
    const backup = join(dirname(WORKSPACE_ROOT), folder);
    const film = readFileSync(
      join(backup, "films", "r1-" + complete.output!.id),
    );
    expect(createHash("sha256").update(film).digest("hex")).toBe(
      complete.output!.receipt!.final.sha256,
    );

    await page.goto("/");
    await page.getByText("Recuperar una copia", { exact: true }).click();
    await page.getByLabel("Copia guardada").selectOption({ label: folder });
    const recovery = page.getByRole("region", { name: "Recuperación local" });
    await recovery
      .getByRole("button", { name: "Recuperar como proyecto nuevo" })
      .click();
    await recovery
      .getByRole("link", { name: "Ver película recuperada" })
      .click();
    await expect(
      page.getByRole("heading", { name: name + " · Recuperada" }),
    ).toBeVisible();
    const freshId = new URL(page.url()).pathname.split("/")[2];
    expect(freshId).not.toBe(id);
    const fresh = project(freshId);
    expect(fresh.run.status).toBe("succeeded");
    expect(fresh.edl!.acts).toEqual(complete.edl!.acts);
    expect(fresh.grid!.musicHash).toBe(complete.grid!.musicHash);
    expect(project(id)).toEqual(failed);
    const player = page.locator("video").first();
    await player.evaluate(async (v: HTMLVideoElement) => {
      v.muted = true;
      await v.play();
    });
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0.4);
    await page.getByRole("link", { name: "Montaje", exact: true }).click();
    await page
      .getByRole("button", { name: "Bajar", exact: true })
      .first()
      .click();
    await expect
      .poll(() => project(freshId).output?.revision, { timeout: 45000 })
      .toBe(2);
    expect(project(freshId).edl!.acts).not.toEqual(fresh.edl!.acts);
    expect(project(id)).toEqual(failed);
  } finally {
    db.close();
    rmSync(join(IMPORT_ROOT, broken), { force: true });
  }
});
