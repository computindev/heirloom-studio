import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

test("subtítulos locales, navegación, archivo separado y retirada al cambiar la edición", async ({
  page,
}) => {
  const env = JSON.parse(process.env.HS_TEST_ENV!);
  const media = readFileSync(join(env.IMPORT_ROOT, "Prueba", "B.mp4"));
  await page.goto("/");
  const change = await page.evaluateHandle(
    async ({ entry, src }) => {
      const { mount } = await import(entry);
      return mount(src, "es");
    },
    {
      entry: "/tests/caption-screen.tsx",
      src: "data:video/mp4;base64," + media.toString("base64"),
    },
  );
  const controls = page.getByRole("region", { name: "Subtítulos y diálogo" });
  const cc = controls.getByRole("button", { name: "Subtítulos", exact: true });
  const video = page.locator(".summary video");
  await expect(cc).toHaveAttribute("aria-pressed", "false");
  await expect(video.locator("track")).toHaveCount(0);
  await expect(controls).not.toContainText("mamá");
  await cc.click();
  await expect
    .poll(() =>
      video.evaluate(
        (player: HTMLVideoElement) => player.textTracks[0]?.cues?.length,
      ),
    )
    .toBe(2);
  await controls.getByRole("button", { name: /Diálogo/ }).click();
  const search = controls.getByRole("searchbox");
  await search.fill("mama");
  await expect(controls.getByRole("listitem")).toHaveCount(1);
  await search.press("Enter");
  const current = controls.locator('[aria-current="time"]');
  await expect(current).toContainText("mamá");
  await expect
    .poll(() =>
      video.evaluate(
        (player: HTMLVideoElement) =>
          (player.textTracks[0]?.activeCues?.[0] as VTTCue)?.text,
      ),
    )
    .toContain("mamá");
  await search.clear();
  await controls.getByLabel("Frase siguiente").click();
  await expect(current).toContainText("Muy bien");
  await expect(video).toHaveJSProperty("currentTime", 3);
  await expect(video).toHaveJSProperty("paused", true);
  await video.evaluate((player: HTMLVideoElement) => {
    player.currentTime = 3.4;
  });
  await expect
    .poll(() => video.evaluate((player: HTMLVideoElement) => !player.seeking))
    .toBe(true);
  await controls.getByLabel("Frase anterior").click();
  await expect(current).toContainText("mamá");
  await page.setViewportSize({ width: 360, height: 740 });
  await expect
    .poll(() => controls.evaluate((el) => el.scrollWidth <= el.clientWidth))
    .toBe(true);
  await expect(controls.getByLabel("Frase anterior")).toBeDisabled();
  await search.fill("ausente");
  await expect(controls.getByRole("status")).toContainText("No hay frases");
  await expect(controls.getByLabel("Frase siguiente")).toBeDisabled();
  await search.clear();
  for (const [label, format] of [
    ["WebVTT", "vtt"],
    ["SRT", "srt"],
  ]) {
    const pending = page.waitForEvent("download");
    await controls.getByRole("button", { name: "Descargar " + label }).click();
    const download = await pending;
    expect(download.suggestedFilename()).toBe("heirloom-v3.es." + format);
    const text = readFileSync(await download.path(), "utf8");
    expect(text).toContain("mamá");
    expect(text).toContain("Muy bien");
  }
  await cc.click();
  await expect(video.locator("track")).toHaveCount(0);
  await cc.click();
  await expect(video.locator("track")).toHaveCount(1);
  await change.evaluate((update) => update());
  await expect(controls).toHaveCount(0);
  await expect(video.locator("track")).toHaveCount(0);
  await page.getByRole("button", { name: "Ver versión 3 en TV" }).click();
  const dialog = page.getByRole("dialog", { name: "Ver en TV" });
  await expect(dialog).toContainText("Versión 3");
  await expect(
    dialog.getByRole("region", { name: "Gestionar pantallas" }),
  ).toBeVisible();
  await expect(
    dialog.getByText(/Abrir en el Mac|Reproducir a pantalla completa/),
  ).toHaveCount(0);
});

for (const language of ["en", undefined] as const) {
  test(
    "el idioma de la pista y el del archivo coinciden · " +
      (language ?? "sin identificar"),
    async ({ page }) => {
      const env = JSON.parse(process.env.HS_TEST_ENV!);
      const media = readFileSync(join(env.IMPORT_ROOT, "Prueba", "B.mp4"));
      await page.goto("/");
      await page.evaluate(
        async ({ entry, src, lang }) => {
          const { mount } = await import(entry);
          mount(src, lang);
        },
        {
          entry: "/tests/caption-screen.tsx",
          src: "data:video/mp4;base64," + media.toString("base64"),
          lang: language,
        },
      );
      const controls = page.getByRole("region", {
        name: "Subtítulos y diálogo",
      });
      await controls
        .getByRole("button", { name: "Subtítulos", exact: true })
        .click();
      const track = page.locator(".summary video track");
      await expect(track).toHaveCount(1);
      expect(await track.getAttribute("srclang")).toBe(language ?? null);
      await controls.getByRole("button", { name: /Diálogo/ }).click();
      for (const [label, format] of [
        ["WebVTT", "vtt"],
        ["SRT", "srt"],
      ]) {
        const pending = page.waitForEvent("download");
        await controls
          .getByRole("button", { name: "Descargar " + label })
          .click();
        const file = await pending;
        expect(file.suggestedFilename()).toBe(
          "heirloom-v3." + (language ? language + "." : "") + format,
        );
        expect(readFileSync(await file.path(), "utf8")).toContain(
          language ? "Mum" : "mamá",
        );
      }
    },
  );
}
