import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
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
  const pcm = (
    path: string | Buffer,
    from: number,
    frames = excerpt.outFrame - excerpt.inFrame,
  ) => {
    const bytes = execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        ...(typeof path === "string"
          ? ["-ss", String(from / 30), "-i", path]
          : ["-i", "pipe:0"]),
        "-t",
        String(frames / 30),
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
  function correlation(original: Float32Array, actual: Float32Array) {
    let product = 0,
      sourceEnergy = 0,
      exportEnergy = 0;
    for (let i = 0; i < Math.min(original.length, actual.length); i++) {
      product += original[i] * actual[i];
      sourceEnergy += original[i] ** 2;
      exportEnergy += actual[i] ** 2;
    }
    return product / Math.sqrt(sourceEnergy * exportEnergy);
  }
  const original = pcm(file, excerpt.inFrame);
  const exported = pcm(film, excerpt.inFrame - choice.edl.acts[0][0].inFrame);
  for (const actual of [pcm(audition, 0), exported]) {
    expect(Math.abs(actual.length - original.length)).toBeLessThan(600);
    expect(correlation(original, actual)).toBeGreaterThan(0.9);
  }
  expect(originalHash()).toBe(before);

  // A choice made for the third exchange should not bury the other two.
  const passages: string[] = [];
  const headers: Record<string, string>[] = [];
  page.on("request", (r) => {
    if (r.url().includes("moment=")) {
      passages.push(r.url());
      headers.push(r.headers());
    }
  });
  const home = page.getByRole("region", { name: "Una voz fuera del montaje" });
  await page.goto("/");
  const settings = page.getByRole("button", {
    name: "Voces fuera del montaje",
  });
  await settings.click();
  const from = page.getByLabel("Película para buscar voces");
  await expect(from).toHaveValue("", { timeout: 7000 });
  await expect(home).toHaveCount(0);
  const movie = join(dir, "artifacts", result.output!.id);
  renameSync(movie, movie + ".hold");
  try {
    await from.selectOption(id);
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "Falta la edición verificada" }),
    ).toBeVisible();
    await expect(from).toHaveValue("");
    await expect(home).toHaveCount(0);
  } finally {
    renameSync(movie + ".hold", movie);
  }
  await from.selectOption(id);
  await expect(home).toContainText("La barca");
  await settings.click();
  await page.reload();
  await expect(home).toContainText("La barca");
  expect(passages).toEqual([]);
  const tryReply = home.getByRole("button", { name: "Probar en Montaje" });
  await home.evaluate((el) => {
    el.addEventListener(
      "play",
      (e) => {
        (e.target as HTMLVideoElement).muted = true;
      },
      { capture: true, once: true },
    );
  });
  await home.getByRole("button", { name: "Escuchar el fragmento" }).click();
  const missed = home.locator("video");
  await expect(missed).toHaveAttribute("src", /^blob:/);
  await expect
    .poll(() => missed.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0.12);
  await expect(missed).toHaveJSProperty("muted", true);
  await expect(tryReply).toHaveCount(0);
  await missed.evaluate((v: HTMLVideoElement) => {
    v.muted = false;
    v.volume = 0;
  });
  const atZero = await missed.evaluate((v: HTMLVideoElement) => v.currentTime);
  await expect
    .poll(() => missed.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(atZero + 0.3);
  await expect(tryReply).toHaveCount(0);
  await missed.evaluate((v: HTMLVideoElement) => {
    v.volume = 1;
  });
  await expect(tryReply).toBeVisible({ timeout: 1800 });
  await expect(missed).toHaveJSProperty("muted", false);
  await expect(home).toContainText("Fin del momento");
  await expect(
    home.getByRole("button", { name: /Seguir con el clip|Ver clip completo/ }),
  ).toHaveCount(0);
  const replay = () =>
    page.request.get(passages[0], {
      headers: { "X-Heirloom-Selection": headers[0]["x-heirloom-selection"] },
    });
  expect((await replay()).status()).toBe(200);
  const params = new URL(passages[0]).searchParams;
  expect(params.get("homeVoice")).toMatch(/^[a-f0-9]{64}$/);
  expect(Number(params.get("to"))).toBeLessThan(choice.edl.acts[0][0].inFrame);
  expect(Number(params.get("to")) - Number(params.get("from"))).toBeGreaterThan(
    90,
  );
  await expect(tryReply).toBeVisible({ timeout: 3000 });
  await tryReply.click();
  const offer = page.getByRole("region", { name: "Una voz para el montaje" });
  await expect(offer).toContainText("Después de la toma 3");
  expect(new URL(page.url()).pathname).toBe(`/projects/${id}/director`);
  expect(new URL(page.url()).search).toBe("");
  const recovery = () =>
    page.evaluate((id) => sessionStorage.getItem("heirloom:edit:" + id), id);
  expect(await recovery()).toBeNull();
  await expect(
    page.getByRole("button", { name: "Reproducir montaje" }),
  ).toBeVisible();
  const history = await page.evaluate(() =>
    JSON.stringify(window.history.state),
  );
  for (const privateValue of [
    params.get("homeVoice")!,
    choice.edl.acts[0][0].clipId,
    "inFrame",
  ])
    expect(history).not.toContain(privateValue);
  const openOffer = async () => {
    await home.getByRole("button", { name: "Escuchar el fragmento" }).click();
    await tryReply.click();
    await expect(offer).toContainText("Después de la toma 3");
  };
  // Change only the synthetic export's bytes; its revision and length still match.
  const bytes = readFileSync(movie);
  renameSync(movie, movie + ".hold");
  try {
    writeFileSync(movie, Buffer.alloc(bytes.length));
    await offer.getByRole("button", { name: "Añadir al borrador" }).click();
    await expect(offer).toContainText("ya no están disponibles");
    expect(await recovery()).toBeNull();
  } finally {
    renameSync(movie + ".hold", movie);
  }
  await page.goBack();
  await openOffer();
  await offer
    .getByRole("button", { name: "Dejar el montaje como está" })
    .click();
  await expect(offer).toHaveCount(0);
  expect(await recovery()).toBeNull();
  await page.goBack();
  await openOffer();
  await offer.getByRole("button", { name: "Añadir al borrador" }).click();
  await expect(page.getByRole("button", { name: "Deshacer" })).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Reproducir montaje" }),
  ).toBeVisible();
  const draft = JSON.parse((await recovery())!);
  const cuts = draft.acts.flat();
  expect(cuts.slice(0, -1)).toEqual(
    result.edl!.acts.flat().map(({ cutId, locked, ...shot }) => shot),
  );
  expect(cuts.at(-1)).toEqual({
    clipId: choice.edl.acts[0][0].clipId,
    inFrame: Number(params.get("from")),
    outFrame: Number(params.get("to")),
    keepOriginalAudio: true,
    muteMusic: true,
  });
  expect(draft.durationFrames).toBe(
    result.edl!.durationFrames +
      Number(params.get("to")) -
      Number(params.get("from")),
  );
  expect(project().edl).toEqual(result.edl);
  expect(project().output).toEqual(result.output);
  const start = page.getByRole("button", { name: "Reproducir montaje" });
  const monitor = page.locator(".bench .rush");
  const proxy = monitor.locator("video");
  const score = monitor.locator("audio");
  const workerScript = "**/audition.worker.ts*";
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(workerScript, async (route) => {
    await hold;
    await route.continue().catch(() => {});
  });
  try {
    await start.click();
    await expect(
      monitor.getByText("Preparando la música para esta duración…"),
    ).toBeVisible({ timeout: 3500 });
    await page.evaluate(() =>
      window.dispatchEvent(
        new PageTransitionEvent("pagehide", { persisted: true }),
      ),
    );
    await expect(start).toBeVisible({ timeout: 700 });
  } finally {
    release();
    await page.unroute(workerScript);
  }
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    ),
  );
  await expect(proxy).toHaveJSProperty("paused", true);
  await start.click();
  await expect
    .poll(() => proxy.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(Number(params.get("from")) / 30 + 0.1);
  await expect(proxy).toHaveJSProperty("paused", false);
  await expect(proxy).toHaveJSProperty("muted", false);
  await expect(score).toHaveJSProperty("paused", false);
  const stopped = await monitor.evaluate((el) => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    const paused = [
      el.querySelector("video")!.paused,
      el.querySelector("audio")!.paused,
    ];
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    return paused;
  });
  expect(stopped).toEqual([true, true]);
  await expect(start).toBeVisible();
  await expect(proxy).toHaveJSProperty("paused", true);
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect.poll(recovery).toBeNull();
  await page.goBack();
  // Simulate an earlier tab-local draft waiting for recovery, including a
  // different finishing decision. The handoff must leave these bytes intact.
  const held = JSON.stringify({
    ...draft,
    finish: { ...draft.finish, credit: "El puerto" },
  });
  await page.evaluate(
    ([id, raw]) => sessionStorage.setItem("heirloom:edit:" + id, raw),
    [id, held],
  );
  await home.getByRole("button", { name: "Escuchar el fragmento" }).click();
  await tryReply.click();
  await expect(offer).toContainText("decisiones pendientes");
  await expect(
    offer.getByRole("button", { name: "Añadir al borrador" }),
  ).toHaveCount(0);
  expect(await recovery()).toBe(held);
  await page.getByRole("button", { name: "Descartar borrador" }).click();
  await page.goBack();
  await home.getByRole("button", { name: "Escuchar el fragmento" }).click();
  await home.getByRole("button", { name: "Repetir" }).click();
  await expect(missed).toHaveJSProperty("paused", false);
  const was = await missed.elementHandle();
  await home.getByRole("button", { name: "Descartar esta sugerencia" }).click();
  await expect(home).toHaveCount(0);
  expect(await was!.evaluate((v) => (v as HTMLVideoElement).paused)).toBe(true);
  expect((await replay()).status()).toBe(404);
  await page.reload();
  await settings.click();
  await expect(from).toHaveValue(id);
  await expect(home).toHaveCount(0);
  const next = page.getByRole("button", { name: "Buscar otro fragmento" });
  const restoreVoice = page.getByRole("button", {
    name: "Recuperar sugerencia",
  });
  await expect(next).toBeVisible({ timeout: 5000 });
  const priorRequests = passages.length;
  await page.setViewportSize({ width: 320, height: 730 });
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(home.getByText("¿Reconoces este momento?")).toBeFocused();
  await expect(missed).toHaveCount(0);
  await expect(tryReply).toHaveCount(0);
  expect(passages).toHaveLength(priorRequests);
  expect((await replay()).status()).toBe(404);
  await home.getByRole("button", { name: "Escuchar el fragmento" }).click();
  await expect(tryReply).toBeVisible();
  const alternative = new URL(passages.at(-1)!).searchParams;
  expect(alternative.get("moment")).toBe(params.get("moment"));
  expect(
    Number(alternative.get("to")) <= Number(params.get("from")) ||
      Number(alternative.get("from")) >= Number(params.get("to")),
  ).toBe(true);
  const hide = home.getByRole("button", { name: "Descartar esta sugerencia" });
  await hide.click();
  await expect(home).toHaveCount(0);
  await expect(next).toHaveCount(0);
  await expect(page.getByText(/Por ahora no hay otro fragmento/)).toBeVisible();
  await restoreVoice.click();
  await expect(home.getByText("¿Reconoces este momento?")).toBeFocused();
  await expect(missed).toHaveCount(0);
  await expect(tryReply).toHaveCount(0);
  await from.selectOption("");
  await expect(from).toHaveValue("");
  await expect(home).toHaveCount(0);
  await from.selectOption(id);
  await expect(home).toBeVisible();
  expect((await replay()).status()).toBe(404);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  const secondTab = await page.context().newPage();
  await secondTab.goto("/");
  await expect(
    secondTab.getByRole("region", { name: "Una voz fuera del montaje" }),
  ).toBeVisible();
  await secondTab
    .getByRole("button", { name: "Escuchar el fragmento" })
    .click();
  await secondTab.getByRole("button", { name: "Probar en Montaje" }).click();
  const secondOffer = secondTab.getByRole("region", {
    name: "Una voz para el montaje",
  });
  await expect(secondOffer).toContainText("Después de la toma 3");
  await page
    .getByRole("button", { name: "Buscar recuerdos en mis proyectos" })
    .click();
  const form = page.getByRole("search", {
    name: "Buscar en la biblioteca local",
  });
  await form
    .getByRole("checkbox", {
      name: "Escuchar la misma frase en distintos años",
    })
    .check();
  const phrase = form.getByRole("searchbox");
  await phrase.fill("que empiece el viaje");
  await phrase.press("Enter");
  const privateResult = page.getByText(
    /No encontramos la frase en grabaciones distintas/,
  );
  await expect(privateResult).toBeVisible();
  // Even if the owner's Home refetch stalls, tell the other tab promptly.
  let paused = false;
  let unlock!: () => void;
  const waiting = new Promise<void>((resolve) => {
    unlock = resolve;
  });
  const freeze = async (route: import("@playwright/test").Route) => {
    const request = route.request();
    if (
      request.method() === "POST" &&
      !request.postData()?.includes("choose")
    ) {
      paused = true;
      await waiting;
    }
    await route.continue().catch(() => {});
  };
  await page.route("**/*", freeze);
  try {
    await from.selectOption("");
    await expect.poll(() => paused).toBe(true);
    await expect(secondOffer).toContainText("ya no están disponibles", {
      timeout: 4500,
    });
  } finally {
    unlock();
    await page.unroute("**/*", freeze);
  }
  await expect(home).toHaveCount(0);
  await expect(from).toHaveValue("");
  await expect(privateResult).toBeVisible();
  await expect(page.getByText(/Han cambiado las notas de año/)).toHaveCount(0);
  await expect(
    secondOffer.getByRole("button", { name: "Añadir al borrador" }),
  ).toHaveCount(0);
  expect((await replay()).status()).toBe(404);
  await secondTab.close();
  expect(project().edl).toEqual(result.edl);
  expect(project().output).toEqual(result.output);

  // Colour changes the publication, not the exchange the family declined.
  await from.selectOption(id);
  await home.getByRole("button", { name: "Descartar esta sugerencia" }).click();
  await expect(
    page.getByRole("button", { name: "Recuperar sugerencia" }),
  ).toBeVisible();
  await page.goto("/projects/" + id);
  await page.getByRole("link", { name: "Montaje", exact: true }).click();
  await page.getByText("Color, fundidos y títulos").click();
  await page.getByRole("combobox", { name: /^Color/ }).selectOption("silver");
  await page.getByRole("button", { name: "Guardar y exportar" }).click();
  await expect(
    page
      .getByRole("status", { name: "Película exportada" })
      .getByRole("link", { name: "Ver versión 2" }),
  ).toBeVisible({ timeout: 90000 });
  const priorEdition = project();
  expect(priorEdition.output?.id).not.toBe(result.output!.id);
  await page.goto("/");
  await settings.click();
  await expect(
    page.getByRole("button", { name: "Recuperar sugerencia" }),
  ).toBeVisible();
  await expect(home).toHaveCount(0);
  await page.getByRole("button", { name: "Recuperar sugerencia" }).click();
  await openOffer();
  await offer.getByRole("button", { name: "Añadir al borrador" }).click();
  await page.getByRole("button", { name: "Guardar y exportar" }).click();
  await expect(
    page
      .getByRole("status", { name: "Película exportada" })
      .getByRole("link", { name: "Ver versión 3" }),
  ).toBeVisible({ timeout: 90000 });
  const extended = project();
  const added = extended.edl!.acts.flat().at(-1)!;
  expect(added).toMatchObject(cuts.at(-1));
  expect(extended.finish).toEqual(priorEdition.finish);
  expect(
    extended
      .edl!.acts.flat()
      .slice(0, -1)
      .map(({ cutId, locked, ...shot }) => shot),
  ).toEqual(cuts.slice(0, -1));
  expect(extended.qa?.final).toMatchObject({
    passed: true,
    hasAudio: true,
    frames: draft.durationFrames,
  });
  const duration = added.outFrame - added.inFrame;
  const expectedAudio = pcm(file, added.inFrame, duration);
  const exportedReply = pcm(film, 240, duration);
  expect(Math.abs(expectedAudio.length - exportedReply.length)).toBeLessThan(
    600,
  );
  expect(correlation(expectedAudio, exportedReply)).toBeGreaterThan(0.9);
  expect(createHash("sha256").update(readFileSync(movie)).digest("hex")).toBe(
    result.output!.receipt!.final.sha256,
  );
  await page.goto("/");
  await settings.click();
  await from.selectOption("");
  await expect(from).toHaveValue("");
  expect(originalHash()).toBe(before);
});
