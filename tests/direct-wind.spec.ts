import { expect, test, type Response } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Project } from "../src/schemas/commands";

test("el director compara el mismo micrófono y deja descartar o guardar cada filtro", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const input = info.outputPath("Sendero.mp4");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=olive:s=180x320:r=30:d=7.2",
    "-f",
    "lavfi",
    "-i",
    "anoisesrc=amplitude=0.031:sample_rate=48000:seed=392:duration=7.2",
    "-threads",
    "1",
    input,
  ]);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await button("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Sendero");
  await page.getByLabel("Seleccionar archivos").setInputFiles(input);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByLabel("Formato de salida").selectOption("portrait");
  await page.getByLabel("Pista musical").selectOption("walzer-memory");
  await page.getByLabel(/Quiero elegir la historia/).check();
  await button("Descubrir historias").click();
  await button("Escuchar el ambiente").click();
  await button("Crear esta película").click();
  const ready = page.getByRole("heading", { name: "Listo", exact: true });
  await expect(ready).toBeVisible();
  const { WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const manifest = join(
    WORKSPACE_ROOT,
    new URL(page.url()).pathname.split("/")[2],
    "manifest.json",
  );
  const read = (): Project => JSON.parse(readFileSync(manifest, "utf8"));
  const original = read();
  const requested: Response[] = [];
  page.on("response", (r) => {
    const url = new URL(r.url());
    if (r.ok() && url.searchParams.has("wind")) requested.push(r);
  });
  const chat = page.getByRole("dialog", { name: "Sendero" });
  const submit = async (message: string) => {
    await button("Hablar con el director").click();
    await chat.getByRole("button", { name: message, exact: true }).click();
    await chat.getByLabel("Enviar al director").click();
    await expect(chat.getByText("Comparar cortes y sonido")).toBeVisible();
  };
  const stage = () =>
    chat.getByRole("button", { name: "Pasar a revisión" }).click();
  await submit("Reduce el viento");
  const message = chat.getByLabel("Mensaje para el director");
  const send = async (text: string) => {
    await message.fill(text);
    await message.press("Enter");
    await expect(message).toHaveValue("");
    await expect(message).toBeEnabled();
  };
  await send("Quita el filtro de viento");
  await expect(
    chat.getByText(/La prueba coincide con la versión guardada/),
  ).toBeVisible();
  await expect(chat.getByText("Comparar cortes y sonido")).toHaveCount(0);
  await send("¿Cuánto dura?");
  await expect(
    chat.getByRole("button", { name: "Pasar a revisión" }),
  ).toHaveCount(0);
  expect(read().proposalId).toBeUndefined();
  await chat.getByRole("button", { name: "Deshacer cambio" }).click();
  await expect(chat.getByText("Comparar cortes y sonido")).toBeVisible();
  const wav = join(
    dirname(manifest),
    "artifacts",
    original.catalog!.clips[0].clipId + ".wav",
  );
  renameSync(wav, wav + ".offline");
  try {
    await chat.getByText("Comparar cortes y sonido").click();
    await expect(chat.getByRole("alert")).toContainText(
      "No pude verificar la imagen y el sonido",
    );
    await expect(chat.locator(".monitor video")).not.toHaveAttribute(
      "src",
      /.+/,
    );
  } finally {
    renameSync(wav + ".offline", wav);
  }
  await chat.getByRole("button", { name: "Reintentar fragmento" }).click();
  const compare = chat.getByRole("region", { name: "Comparación de montaje" });
  const video = compare.locator("video");
  await expect(video).toHaveAttribute("src", /^blob:/);

  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime))
    .toBeGreaterThan(2.2);
  await compare.getByLabel("Pausar montaje").click();
  const frame = await compare.getByLabel("Posición del montaje").inputValue();
  await compare.getByRole("button", { name: "Versión guardada" }).click();
  await expect(video).toHaveAttribute("src", /^blob:/);
  await expect(compare.getByLabel("Posición del montaje")).toHaveValue(frame);
  await expect(
    chat.getByRole("button", { name: "Pasar a revisión" }),
  ).toBeDisabled();
  const pair = requested
    .slice(-2)
    .map((r) => Object.fromEntries(new URL(r.url()).searchParams));
  const trackHash = (input: Buffer) =>
    execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-i",
        "pipe:0",
        "-map",
        "0:a:0",
        "-c",
        "copy",
        "-f",
        "hash",
        "-hash",
        "sha256",
        "pipe:1",
      ],
      { input, encoding: "utf8" },
    ).trim();
  const filteredTrack = trackHash(await requested.at(-2)!.body());
  const savedTrack = trackHash(await requested.at(-1)!.body());
  expect(filteredTrack).not.toBe(savedTrack);
  const exportTrack = (p: Project) =>
    trackHash(readFileSync(join(dirname(manifest), "artifacts", p.output!.id)));
  expect(savedTrack).toBe(exportTrack(original));
  expect(pair[0]).toMatchObject({
    from: "0",
    to: "180",
    wind: "1",
    recording: original.run.id,
  });
  expect(pair[1]).toEqual({ ...pair[0], wind: "0" });
  await compare.getByRole("button", { name: "Propuesta", exact: true }).click();
  await chat.getByText("Cerrar comparación", { exact: true }).click();
  await send("Título: Sendero");
  await send("Deja el sonido original sin filtro");
  await stage();
  await expect(button("Descartar")).toBeEnabled();
  expect(read().proposalFinish).toMatchObject({ title: "Sendero" });
  expect(read().proposalFinish?.reduceWind).toBeUndefined();
  expect(read().proposal!.acts).toEqual(original.edl!.acts);
  await button("Descartar").click();
  await expect(
    page.getByRole("heading", { name: "Propuesta pendiente" }),
  ).toHaveCount(0);
  expect(read().output).toEqual(original.output);
  expect(read().revision).toBe(original.revision);
  await submit("Reduce el viento");
  await stage();
  await button("Aceptar y exportar").click();
  await expect
    .poll(() => read().output?.revision, { timeout: 60000 })
    .toBe(original.revision + 1);
  const filtered = read();
  expect(filtered.finish?.reduceWind).toBe(true);
  expect(exportTrack(filtered)).toBe(filteredTrack);
  expect(filtered.edl!.acts).toEqual(original.edl!.acts);
  expect(filtered.output!.receipt!.final).toMatchObject({
    passed: true,
    frames: 180,
    hasAudio: true,
  });
  expect(filtered.history).toContainEqual(original.output);
  await submit("Deja el sonido original sin filtro");
  await stage();
  await button("Aceptar y exportar").click();
  await expect
    .poll(() => read().output?.revision, { timeout: 60000 })
    .toBe(filtered.revision + 1);
  const restored = read();
  expect(restored.finish?.reduceWind).toBeUndefined();
  expect(exportTrack(restored)).toBe(savedTrack);
  expect(restored.history).toContainEqual(filtered.output);
  expect(restored.edl!.acts).toEqual(original.edl!.acts);
});
