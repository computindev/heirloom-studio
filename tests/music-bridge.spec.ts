import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { captionProject } from "./caption-project";

test("audition a measured bridge on the photo and compare the saved entrance at the same frame", async ({
  page,
}) => {
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const p = captionProject(null);
  const src = { ...p.catalog!.clips[0], voice: [], frames: 120 };
  const photo = { ...src, clipId: "still", photo: true, hasAudio: false };
  p.catalog = { ...p.catalog!, clips: [src, photo] };
  const [first, middle, last] = p.edl!.acts.flat();
  p.edl = {
    ...p.edl!,
    durationFrames: 240,
    acts: [
      [{ ...first, clipId: src.clipId, inFrame: 0, outFrame: 60 }],
      [
        {
          ...middle,
          clipId: photo.clipId,
          keepOriginalAudio: false,
          inFrame: 0,
          outFrame: 120,
        },
      ],
      [{ ...last, clipId: src.clipId, inFrame: 60, outFrame: 120 }],
    ],
  };
  p.finish = {
    title: "",
    credit: "",
    dissolve: false,
    color: "natural",
    duckDb: 18,
    softenAmbience: true,
  };
  p.musicFrames = 240;
  p.grid = {
    musicHash: "piano",
    method: "none",
    beats: [],
    onsets: [],
    confidence: null,
  };
  await page.route("**/api/media/demo/proxy", (r) =>
    r.fulfill({
      path: join(IMPORT_ROOT, "Prueba", "B.mp4"),
      contentType: "video/mp4",
    }),
  );
  await page.route("**/api/media/demo/piano", (r) =>
    r.fulfill({
      path: "public/music/walzer-tender.m4a",
      contentType: "audio/mp4",
    }),
  );
  const probes = new Set<string>();
  let ordinaryEntrance = true;
  await page.route("**/api/media/demo/proxy?micIn=**", (r) => {
    probes.add(new URL(r.request().url()).search);
    return r.fulfill({
      json: {
        audible:
          !r
            .request()
            .url()
            .includes("micIn=60&micOut=120&ordinaryAmbience=1") ||
          ordinaryEntrance,
      },
    });
  });
  const mount = () =>
    page.evaluate(async ({ entry, p }) => (await import(entry)).mount(p), {
      entry: "/tests/quiet-return-screen.tsx",
      p,
    });
  await page.goto("/");
  // Mount only after Home is listening. A shelf must never silence a
  // separate edit monitor, which mixes more than one source on purpose.
  await expect(
    page.getByRole("heading", { name: "Mis proyectos" }),
  ).toBeVisible();
  await mount();
  const bench = page.locator(".bench");
  await bench.getByText("Ajuste fino y sonido de la toma").click();
  const bridge = bench.getByRole("checkbox", {
    name: "Suavizar la música entre las tomas",
  });
  await expect(bridge).not.toBeChecked();
  await bridge.check();
  await bench
    .getByRole("button", { name: "Escuchar el paso al ambiente" })
    .click();
  await expect
    .poll(
      () =>
        bench
          .locator("audio")
          .evaluate((a: HTMLAudioElement) => (a.paused ? 0 : a.volume)),
      { intervals: [20], timeout: 7000 },
    )
    .toBeCloseTo(0.8 * 10 ** (-13.32 / 20), 4);
  await bench.getByLabel("Pausar montaje").click();
  expect(probes).toContain("?micIn=0&micOut=60&ordinaryAmbience=1");
  expect(probes).toContain("?micIn=60&micOut=120&ordinaryAmbience=1");
  await bench.getByRole("button", { name: "Deshacer", exact: true }).click();
  await expect(bridge).not.toBeChecked();
  await bridge.check();
  await bench.getByRole("button", { name: "Guardar y exportar" }).click();
  await page.getByText(/Comparar cortes y sonido/).click();
  const compare = page.getByRole("region", { name: "Comparación de montaje" });
  await expect(compare.getByLabel("Posición del montaje")).toHaveValue("60");
  await expect(compare).toContainText("Música suave entre las tomas");
  await compare.getByRole("button", { name: "Versión guardada" }).click();
  await expect(compare.getByLabel("Posición del montaje")).toHaveValue("60");
  await compare.getByLabel("Reproducir montaje").click();
  await expect
    .poll(() =>
      compare
        .locator("audio")
        .evaluate((a: HTMLAudioElement) => (a.paused ? 0 : a.volume)),
    )
    .toBeCloseTo(0.8, 6);
  ordinaryEntrance = false;
  p.finish = { ...p.finish, musicBridge: true };
  await page.reload();
  await mount();
  await bench.getByText("Ajuste fino y sonido de la toma").click();
  await bench
    .getByRole("button", { name: "Escuchar el paso al ambiente" })
    .click();
  await expect(bench).toContainText("Esta entrada conserva la música habitual");
  await expect
    .poll(() =>
      bench
        .locator("audio")
        .evaluate((a: HTMLAudioElement) => (a.paused ? 0 : a.volume)),
    )
    .toBeCloseTo(0.8, 6);
  await bridge.uncheck();
  await expect(bridge).not.toBeChecked();
});

test("hear the final photo at the saved duck level and retain the original release on undo", async ({
  page,
}) => {
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const p = captionProject(null, { voice: [], frames: 120 });
  const [mic, still] = p.catalog!.clips;
  Object.assign(still, { photo: true, hasAudio: false, frames: 120 });
  const [first, middle, last] = p.edl!.acts.flat();
  const photo = { clipId: still.clipId, inFrame: 0, keepOriginalAudio: false };
  p.edl = {
    ...p.edl!,
    durationFrames: 300,
    acts: [
      [{ ...first, ...photo, outFrame: 100 }],
      [{ ...middle, clipId: mic.clipId, inFrame: 0, outFrame: 81 }],
      [{ ...last, ...photo, outFrame: 119 }],
    ],
  };
  p.finish = {
    title: "",
    credit: "",
    color: "natural",
    dissolve: false,
    duckDb: 18,
    quietEnding: true,
  };
  p.musicFrames = 300;
  p.grid = {
    musicHash: "piano",
    method: "none",
    beats: [],
    onsets: [],
    confidence: null,
  };
  await page.route("**/api/media/demo/proxy", (r) =>
    r.fulfill({
      path: join(IMPORT_ROOT, "Prueba", "B.mp4"),
      contentType: "video/mp4",
    }),
  );
  await page.route("**/api/media/demo/piano", (r) =>
    r.fulfill({
      path: "public/music/walzer-tender.m4a",
      contentType: "audio/mp4",
    }),
  );
  let measured = false;
  await page.route("**/api/media/demo/proxy?micIn=0&micOut=81", (r) => {
    measured = true;
    return r.fulfill({ json: { audible: true } });
  });
  await page.goto("/");
  await page.evaluate(async ({ entry, p }) => (await import(entry)).mount(p), {
    entry: "/tests/quiet-return-screen.tsx",
    p,
  });
  const bench = page.locator(".bench");
  await bench.getByText("Ajuste fino y sonido de la toma").click();
  const hold = bench.getByRole("button", {
    name: "Mantener la música baja al pasar a las fotos",
  });
  await expect(bench.getByLabel("Un final más tranquilo")).toBeChecked();
  await hold.click();
  await expect(hold).toHaveCount(0);
  await bench.getByLabel("Repetir toma").click();
  await bench
    .getByRole("button", { name: "Escuchar el paso a las fotos del cierre" })
    .click();
  // Use the monitor's frame clock to sample the first half second without
  // depending on how long it took the browser to open each proxy.
  const entrance = () =>
    bench.evaluate((root) => {
      const position = Number(
        root.querySelector<HTMLInputElement>(
          'input[aria-label="Posición del montaje"]',
        )!.value,
      );
      const score = root.querySelector("audio")!;
      return !score.paused && position >= 181 && position < 196
        ? score.volume
        : 0;
    });
  await expect
    .poll(
      async () => {
        const gain = await entrance();
        return gain > 0.09 && gain < 0.17;
      },
      { intervals: [35], timeout: 7000 },
    )
    .toBe(true);
  expect(measured).toBe(true);
  await expect(bench.getByLabel("Repetir toma")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await bench.getByLabel("Pausar montaje").click();
  await bench.getByRole("button", { name: "Deshacer", exact: true }).click();
  await expect(hold).toBeVisible();
  await bench.getByLabel("Posición del montaje").fill("181");
  await bench.getByLabel("Reproducir montaje").click();
  await expect
    .poll(entrance, { intervals: [35], timeout: 7000 })
    .toBeGreaterThan(0.35);
});
