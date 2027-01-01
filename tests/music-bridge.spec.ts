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
