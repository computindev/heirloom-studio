import { test, expect } from "@playwright/test";
import { hash } from "../src/server/editorial/bounds";

test("una medición tardía de la pista respeta la selección mientras escribo", async ({
  page,
}) => {
  let ready!: () => void, finish!: () => void;
  const release = new Promise<void>((r) => (finish = r));
  const waiting = new Promise<void>((r) => (ready = r));
  const id = hash("Test.wav");
  await page.route(
    (url) => url.pathname.includes("_serverFn") && url.search.includes(id),
    async (route) => {
      const response = await route.fetch();
      ready();
      await release;
      await route.fulfill({ response });
    },
  );
  try {
    await page.goto("/");
    await page.getByText("Nuevo proyecto").click();
    await page.getByLabel("Nombre del proyecto").fill("El verano");
    await page
      .getByLabel("Carpeta de vídeos")
      .selectOption({ label: "Prueba" });
    await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
    await waiting;
    const seconds = page.getByLabel("Duración en segundos");
    await seconds.focus();
    await seconds.selectText();
    await expect(seconds).toHaveValue("30");
    const response = page.waitForResponse((r) => r.url().includes(id));
    finish();
    await response;
    // The measured length is visible, with the selected value ready to replace.
    await expect(page.getByText(/La pista dura 10 s/)).toBeVisible({
      timeout: 8000,
    });
    await page.keyboard.insertText("6");
    await expect(seconds).toHaveValue("6", { timeout: 4000 });
    await seconds.blur();
    await expect(
      page.getByRole("button", { name: "Crear montaje" }),
    ).toBeEnabled();
    await expect(seconds).toHaveValue("6");
  } finally {
    finish();
  }
});
