import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../src/schemas/commands";

test("comparar las voces de una grabación y exportar la conversación elegida", async ({
  page,
}) => {
  test.setTimeout(210000);
  test.skip(
    !/\bflite\b/.test(
      execFileSync("ffmpeg", ["-hide_banner", "-filters"], {
        encoding: "utf8",
      }),
    ),
    "Requiere las voces ficticias de FFmpeg.",
  );
  const { IMPORT_ROOT, WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const file = join(IMPORT_ROOT, "Tres conversaciones.mp4");
  const exchanges = [
    ["Did you pack the cup", "Yes the blue one", 5000],
    ["Do you remember the garden", "We planted the apple tree there", 18000],
    ["Where is the little boat", "It is here beside the bridge", 31000],
  ] as const;
  const inputs = exchanges.flatMap(([question, reply]) => [
    "-f",
    "lavfi",
    "-i",
    `flite=text='${question}':voice=slt`,
    "-f",
    "lavfi",
    "-i",
    `flite=text='${reply}':voice=rms`,
  ]);
  const mix = exchanges
    .map(
      ([, , delay], i) =>
        `[${2 * i + 1}:a][${2 * i + 2}:a]concat=n=2:v=0:a=1,adelay=${delay}[exchange${i}]`,
    )
    .join(";");
  execFileSync("ffmpeg", [
    "-y",
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=teal:s=320x180:r=30:d=40,drawbox=color=orchid:t=fill:enable='between(t,13,24)',drawbox=color=gold:t=fill:enable='gte(t,26)'",
    ...inputs,
    "-filter_complex_threads",
    "1",
    "-filter_complex",
    mix + ";[exchange0][exchange1][exchange2]amix=inputs=3:normalize=0,apad[a]",
    "-map",
    "0:v",
    "-map",
    "[a]",
    "-t",
    "40",
    "-threads",
    "1",
    file,
  ]);
  const originalHash = () =>
    createHash("sha256").update(readFileSync(file)).digest("hex");
  const before = originalHash();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("La barca");
  await page.getByLabel("Seleccionar archivos").setInputFiles(file);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("8");
  await page.getByLabel("Pista musical").selectOption("walzer-tender");
  await page.getByLabel(/Quiero elegir la historia/).check();
  await page.getByRole("button", { name: "Descubrir historias" }).click();
  const picker = page.getByRole("region", { name: "Historias del álbum" });
  const options = picker
    .getByRole("group")
    .getByRole("button", { name: /Escuchar en/ });
  await expect(options).toHaveCount(3, { timeout: 90000 });
  const id = new URL(page.url()).pathname.split("/")[2];
  const dir = join(WORKSPACE_ROOT, id);
  const project = (): Project =>
    JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  const suggestions = project().stories!.filter((s) => s.kind === "voice");
  expect(await options.allTextContents()).toEqual(
    suggestions.map((s) => s.title),
  );
  expect(new Set(suggestions.map((s) => s.id)).size).toBe(3);
  const choice = suggestions[2];
  expect(choice.voiceExcerpt!.inFrame / 30).toBeGreaterThan(29);
  const player = picker.getByRole("figure", {
    name: "Fragmento de la grabación original",
  });
  const video = player.locator("video");
  await options.first().click();
  await expect(video).toHaveAttribute("src", /^blob:/);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0.2);
  const first = await video.elementHandle();
  await options.last().click();
  await expect(video).toHaveAttribute("src", /^blob:/);
  expect(await first!.evaluate((v) => (v as HTMLVideoElement).paused)).toBe(
    true,
  );
  await expect(video).toHaveJSProperty("muted", false);
  await expect(player).toContainText("Fin del momento");
  const excerpt = choice.voiceExcerpt!;
  const length = await video.evaluate((v: HTMLVideoElement) => v.duration);
  expect(
    Math.abs(length - (excerpt.outFrame - excerpt.inFrame) / 30),
  ).toBeLessThan(0.06);
  // Keep the exact bounded media returned to the listener. Equal length
  // alone cannot distinguish two replies that use different words.
  const audition = Buffer.from(
    await video.evaluate(async (v: HTMLVideoElement) => {
      const bytes = new Uint8Array(
        await (await fetch(v.currentSrc)).arrayBuffer(),
      );
      let encoded = "";
      for (let i = 0; i < bytes.length; i += 24576)
        encoded += String.fromCharCode(...bytes.subarray(i, i + 24576));
      return btoa(encoded);
    }),
    "base64",
  );
  await player.getByRole("button", { name: "Repetir" }).click();
  await expect
    .poll(() =>
      video.evaluate(
        (v: HTMLVideoElement) =>
          !v.paused && v.currentTime > 0.1 && v.currentTime < v.duration / 2,
      ),
    )
    .toBe(true);
  expect(project().edl).toBeUndefined();
  expect(project().output).toBeUndefined();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await picker.getByRole("button", { name: "Crear esta película" }).click();
  await expect(
    page.getByRole("heading", { name: "Listo", exact: true }),
  ).toBeVisible({ timeout: 90000 });
  const result = project();
  expect(result.edl?.acts).toEqual(choice.edl.acts);
  expect(result.qa?.final).toMatchObject({
    passed: true,
    frames: 240,
    hasAudio: true,
  });
  const film = join(dir, "output", "final.mp4");
  const pixel = execFileSync("ffmpeg", [
    "-v",
    "error",
    "-ss",
    "4",
    "-i",
    film,
    "-vf",
    "scale=1:1",
    "-frames:v",
    "1",
    "-threads",
    "1",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgb24",
    "-",
  ]);
  // Gold belongs only to the late recording. Earlier passages are teal and orchid.
  expect(pixel[0]).toBeGreaterThan(200);
  expect(pixel[1]).toBeGreaterThan(150);
  expect(pixel[2]).toBeLessThan(60);
  // Compare the actual words in the MP4 at the same source sample positions.
  const pcm = (path: string | Buffer, from: number) => {
    const bytes = execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        ...(typeof path === "string"
          ? ["-ss", String(from / 30), "-i", path]
          : ["-i", "pipe:0"]),
        "-t",
        String((excerpt.outFrame - excerpt.inFrame) / 30),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "12000",
        "-f",
        "f32le",
        "-",
      ],
      typeof path === "string" ? {} : { input: path },
    );
    return new Float32Array(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength / 4,
    );
  };
  const original = pcm(file, excerpt.inFrame);
  const exported = pcm(film, excerpt.inFrame - choice.edl.acts[0][0].inFrame);
  for (const actual of [pcm(audition, 0), exported]) {
    expect(Math.abs(actual.length - original.length)).toBeLessThan(600);
    let product = 0,
      sourceEnergy = 0,
      exportEnergy = 0;
    for (let i = 0; i < Math.min(original.length, actual.length); i++) {
      product += original[i] * actual[i];
      sourceEnergy += original[i] ** 2;
      exportEnergy += actual[i] ** 2;
    }
    expect(product / Math.sqrt(sourceEnergy * exportEnergy)).toBeGreaterThan(
      0.9,
    );
  }
  expect(originalHash()).toBe(before);
});
