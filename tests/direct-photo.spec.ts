import { expect, test } from "@playwright/test";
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
    await message.fill("Cambia la foto de la toma 3 por la foto 4");
    await message.press("Enter");
    await expect(chat.getByText(/Toma 3.*foto 3.*foto 4/i)).toBeVisible();
    await chat.getByRole("button", { name: "Pasar a revisión" }).click();
    const pending = page.getByRole("region", { name: "Propuesta pendiente" });
    await expect(pending).toContainText(/Toma 3.*foto 3.*foto 4/i);
    await expect(pending).toContainText("3,00 s – 4,00 s");
    await expect(pending).toContainText(/sin música/i);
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
