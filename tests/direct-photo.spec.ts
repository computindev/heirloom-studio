import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { numberedAlbum } from "./numbered-album";
import { captionProject } from "./caption-project";

test("the family can direct one album photo in chat and review its movie interval", async ({
  page,
}) => {
  const env = JSON.parse(process.env.HS_TEST_ENV!);
  const p = numberedAlbum({
    ...captionProject(null),
    id: randomUUID(),
    name: "Álbum de prueba",
    output: undefined,
  });
  const artifacts = join(env.WORKSPACE_ROOT, p.id, "artifacts");
  mkdirSync(artifacts, { recursive: true });
  for (const [i, c] of p.catalog!.clips.entries()) {
    if (!c.photo) continue;
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=" + ["black", "green", "red", "blue", "yellow"][i] + ":s=96x54",
      "-frames:v",
      "1",
      "-threads",
      "1",
      join(artifacts, c.keyframeIds[0]),
    ]);
  }
  const db = new DatabaseSync(join(env.WORKSPACE_ROOT, "jobs.sqlite"));
  try {
    db.exec(
      "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,data TEXT)",
    );
    db.prepare("INSERT INTO projects(id,data) VALUES (?,?)").run(
      p.id,
      JSON.stringify(p),
    );
    await page.goto("/projects/" + p.id + "/director");
    await page.getByRole("button", { name: "Hablar con el director" }).click();
    const chat = page.getByRole("dialog", { name: p.name });
    const message = chat.getByLabel("Mensaje para el director");
    await page.setViewportSize({ width: 390, height: 844 });
    await chat.getByLabel("Toma seleccionada").selectOption("3");
    await chat
      .getByText("Cambiar la foto de la toma 3", { exact: true })
      .click();
    const choice = chat.getByRole("button", { name: "Foto 4", exact: true });
    await expect(choice).toHaveAccessibleDescription("Descripción privada 4");
    await choice.press("Enter");
    await expect(message).toHaveValue(
      "Cambia la foto de la toma 3 por la foto 4",
    );
    await message.press("Enter");
    await expect(chat.getByText(/Toma 3.*foto 3.*foto 4/i)).toBeVisible();
    const stage = chat.getByRole("button", { name: "Pasar a revisión" });
    await expect(stage).toBeVisible();
    await message.fill("Termina con la foto 3");
    await message.press("Enter");
    await expect(chat.getByText(/No quedan cambios por revisar/)).toBeVisible();
    await expect(stage).toHaveCount(0);
    await message.fill("Termina con la foto 4");
    await message.press("Enter");
    await expect(stage).toBeVisible();
    await message.fill(
      "Termina con la foto 5 y acorta la toma 2 en 3 fotogramas",
    );
    await message.press("Enter");
    await expect(
      chat.getByText(/Indica una sola foto y una toma/),
    ).toBeVisible();
    await chat.getByRole("button", { name: "Pasar a revisión" }).click();
    const pending = page.getByRole("region", { name: "Propuesta pendiente" });
    await expect(pending).toContainText(/Toma 3.*foto 3.*foto 4/i);
    await expect(pending).toContainText("3,00 s – 4,00 s");
    await expect(pending).toContainText(/sin música/i);
    for (const label of ["Guardada · Foto 3", "Propuesta · Foto 4"]) {
      const image = pending
        .getByRole("figure")
        .filter({ hasText: label })
        .locator("img");
      await expect(image).toHaveJSProperty("naturalWidth", 96);
      await expect(image).toHaveAccessibleName(
        "Descripción privada " + label.at(-1),
      );
    }
    expect(
      await pending.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    const stored = JSON.parse(
      db.prepare("SELECT data FROM projects WHERE id=?").get(p.id)!
        .data as string,
    );
    expect(stored.edl).toEqual(p.edl);
    expect(stored.proposal.acts[2][0]).toMatchObject({
      clipId: "still-4",
      muteMusic: true,
    });
  } finally {
    db.close();
  }
});
