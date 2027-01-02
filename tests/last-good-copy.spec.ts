import { expect, test } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Project } from "../src/schemas/commands";

for (const scope of ["history", "edition"] as const) {
  test(
    "rescue and play an editable copy after a new soundtrack fails · " + scope,
    async ({ page }, testInfo) => {
      test.setTimeout(180000);
      const { IMPORT_ROOT, WORKSPACE_ROOT } = JSON.parse(
        process.env.HS_TEST_ENV!,
      );
      const name = "La última película · " + scope;
      const broken = "zz-prueba-" + randomUUID() + ".wav";
      copyFileSync(
        join(IMPORT_ROOT, "Prueba", "D.mp4"),
        join(IMPORT_ROOT, broken),
      );
      const db = new DatabaseSync(join(WORKSPACE_ROOT, "jobs.sqlite"), {
        readOnly: true,
      });
      const project = (id: string) =>
        JSON.parse(
          String(
            db.prepare("SELECT data FROM projects WHERE id=?").get(id)?.data,
          ),
        ) as Project;
      try {
        await page.goto("/");
        await page.getByText("Nuevo proyecto").click();
        await page.getByLabel("Nombre del proyecto").fill(name);
        await page
          .getByLabel("Carpeta de vídeos")
          .selectOption({ label: "Prueba" });
        await page
          .getByLabel("Pista musical")
          .selectOption({ label: "Test.wav" });
        await page.getByLabel("Duración en segundos").fill("6");
        await page.getByText("Crear montaje").click();
        await expect(page).toHaveURL(/\/projects\/[a-f0-9-]+/);
        await expect(
          page.getByRole("heading", { name, exact: true }),
        ).toBeVisible();
        await expect(page.getByText("Editar montaje")).toBeVisible({
          timeout: 90000,
        });
        const id = new URL(page.url()).pathname.split("/")[2];
        await expect.poll(() => project(id).run.status).toBe("succeeded");
        const initial = project(id);
        if (scope === "edition") {
          await page
            .getByRole("link", { name: "Montaje", exact: true })
            .click();
          await page.getByText("Editar corte", { exact: true }).first().click();
          await page
            .getByRole("button", { name: "Acortar", exact: true })
            .click();
          await expect
            .poll(() => project(id).output?.revision, { timeout: 45000 })
            .toBe(2);
          await page
            .getByRole("link", { name: "Resumen", exact: true })
            .click();
        }
        const complete = project(id);
        const revision = complete.output!.revision;
        const edition =
          "Versión " +
          revision +
          " · Copia " +
          complete.output!.id.slice(0, 10);
        await page
          .getByLabel("Cambiar pista y volver a exportar")
          .selectOption({ label: broken });
        await expect(
          page.getByRole("button", { name: "Reintentar", exact: true }),
        ).toBeVisible();
        const failed = project(id);
        expect(failed.run.status).toBe("failed");
        expect(failed.revision).toBe(complete.revision + 1);

        await page
          .getByRole("link", { name: "Vista previa", exact: true })
          .click();
        if (scope === "edition") {
          await page
            .getByLabel("Comparar con otra exportación")
            .selectOption("r1-" + initial.output!.id);
          await page
            .getByRole("button", { name: "B · Versión 1", exact: true })
            .click();
          await page
            .locator(".exportComparison video:visible")
            .evaluate(async (v) => {
              const player = v as HTMLVideoElement;
              player.muted = true;
              await player.play();
            });
        }
        const disclosure = page.getByText("Guardar una copia privada");
        if (scope === "edition") {
          // The summary can be the last visible row when reached by keyboard.
          await disclosure.focus();
          await disclosure.evaluate((el) =>
            el.scrollIntoView({ block: "end" }),
          );
          await disclosure.press("Enter");
        } else await disclosure.click();
        const panel = page.getByRole("region", { name: "Copia privada" });
        await expect(panel).toContainText(
          "Última película verificada · " + edition,
        );
        await expect(
          panel.getByLabel("Con el historial de ediciones"),
        ).toBeChecked();
        await expect(disclosure).toBeFocused();
        await expect(
          panel.getByLabel("Con el historial de ediciones"),
        ).toBeInViewport({ timeout: 5000 });
        if (scope === "edition") {
          expect(initial.output!.id).not.toBe(complete.output!.id);
          expect(initial.output!.receipt!.final.sha256).not.toBe(
            complete.output!.receipt!.final.sha256,
          );
          rmSync(join(WORKSPACE_ROOT, id, "artifacts", initial.output!.id));
          await panel
            .getByRole("button", { name: "Guardar con historial · " + edition })
            .click();
          await expect(panel.getByRole("alert")).toBeVisible();
          await expect(panel.getByText("Copia verificada")).toHaveCount(0);
          await expect(
            panel.getByLabel("Con el historial de ediciones"),
          ).toBeChecked();
          await panel.getByLabel("Solo esta exportación y su montaje").check();
        }
        await expect(panel.getByRole("checkbox")).toHaveCount(0);
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(panel).toBeInViewport({ timeout: 5000 });
        if (scope === "history") {
          await expect(disclosure).toBeFocused();
          await expect(
            panel.getByLabel("Con el historial de ediciones"),
          ).toBeInViewport({ timeout: 5000 });
          await page.setViewportSize({ width: 768, height: 425 });
          await expect(disclosure).toBeInViewport({ timeout: 5000 });
          await page.setViewportSize({ width: 390, height: 844 });
          await expect(
            panel.getByLabel("Con el historial de ediciones"),
          ).toBeInViewport({ timeout: 5000 });
        }
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(390);
        await panel.screenshot({
          path: testInfo.outputPath("version-verificada.png"),
        });
        await panel
          .getByRole("button", {
            name:
              (scope === "edition"
                ? "Guardar sin historial · "
                : "Guardar con historial · ") + edition,
          })
          .click();
        await expect(panel.getByText("Copia verificada")).toBeVisible();
        const folder = (await panel.locator("code").innerText())
          .split("/")
          .at(-1)!;
        expect(folder).toContain("-v" + revision + "-");
        const backup = join(dirname(WORKSPACE_ROOT), folder);
        const rescuedFilm = "r" + revision + "-" + complete.output!.id;
        expect(readdirSync(join(backup, "films"))).toEqual([rescuedFilm]);
        const film = readFileSync(join(backup, "films", rescuedFilm));
        expect(createHash("sha256").update(film).digest("hex")).toBe(
          complete.output!.receipt!.final.sha256,
        );

        await page.goto("/");
        await page.getByText("Recuperar una copia", { exact: true }).click();
        await page.getByLabel("Copia guardada").selectOption({ label: folder });
        const recovery = page.getByRole("region", {
          name: "Recuperación local",
        });
        await expect(recovery).toContainText(edition);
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
        if (scope === "edition") {
          await page.getByText("Editar corte", { exact: true }).first().click();
          await page
            .getByRole("button", { name: "Acortar", exact: true })
            .click();
        } else {
          await page
            .getByRole("button", { name: "Bajar", exact: true })
            .first()
            .click();
        }
        await expect
          .poll(() => project(freshId).output?.revision, { timeout: 45000 })
          .toBe(revision + 1);
        const edited = project(freshId);
        expect(edited.edl!.acts).not.toEqual(fresh.edl!.acts);
        if (scope === "edition") {
          expect(edited.output!.frames).toBeLessThan(fresh.output!.frames);
          expect(edited.output!.receipt!.final.sha256).not.toBe(
            fresh.output!.receipt!.final.sha256,
          );
        }
        expect(project(id)).toEqual(failed);
      } finally {
        db.close();
        rmSync(join(IMPORT_ROOT, broken), { force: true });
      }
    },
  );
}
