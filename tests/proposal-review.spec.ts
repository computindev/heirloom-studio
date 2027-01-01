import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { compile } from "../src/server/editorial/bounds";
import { captionProject } from "./caption-project";

function seedReview(root: string, p: ReturnType<typeof captionProject>) {
  const dir = join(root, p.id, "artifacts");
  mkdirSync(dir, { recursive: true });
  const duration = p.catalog!.clips[0].frames / 30;
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=160x90:r=30:d=" + duration,
    "-f",
    "lavfi",
    "-i",
    "sine=f=300:d=" + duration,
    "-threads",
    "1",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    join(dir, p.catalog!.clips[0].proxyId),
  ]);
  const db = new DatabaseSync(join(root, "jobs.sqlite"));
  db.exec(
    "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,data TEXT)",
  );
  db.prepare("INSERT INTO projects (id,data) VALUES (?,?)").run(
    p.id,
    JSON.stringify(p),
  );
  const saved = () =>
    db.prepare("SELECT data FROM projects WHERE id=?").get(p.id)!.data;
  return { db, saved, dir };
}

test("a family can audit a long pending edit on a phone without changing the saved version", async ({
  page,
}) => {
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const p = captionProject(null, {
    clipId: "voice",
    sourceHash: "a".repeat(64),
    frames: 39 * 96,
    description: "Grabación del jardín",
    proxyId: "a".repeat(64) + ".mp4",
  });
  p.id = randomUUID();
  p.name = "El jardín de casa";
  p.output = undefined;
  const source = p.catalog!.clips[0];
  p.catalog = { ...p.catalog!, projectId: p.id, clips: [source] };
  function acts(proposed: boolean) {
    return [0, 1, 2].map((i) => {
      const cut = (j: number) => ({
        clipId: "voice",
        inFrame: (13 * i + j) * 96 + (proposed ? 12 : 6),
        outFrame: (13 * i + j + 1) * 96,
        keepOriginalAudio: !proposed || j === 1,
        muteMusic: proposed && j === 1,
        locked: true,
        cutId: i + "-" + j,
      });
      return [
        cut(0),
        ...Array.from({ length: 12 }, (_, j) => cut(j + 1)),
      ] as const;
    });
  }
  p.edl = compile({ acts: acts(false) }, p.catalog, p.revision);
  p.proposal = compile({ acts: acts(true) }, p.catalog, p.revision + 1);
  p.proposalId = randomUUID();
  p.proposalSource = "agent";
  p.proposalFinish = {
    color: "natural",
    dissolve: false,
    title: "Las tardes en casa",
    credit: "",
  };
  const { db, saved } = seedReview(root, p);
  const initial = saved();
  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/projects/" + p.id + "/director");
    const review = page.getByRole("region", { name: "Propuesta pendiente" });
    await expect(review).toBeVisible({ timeout: 8000 });
    const totals = review.getByRole("table", {
      name: "Comparación de versiones",
    });
    await expect(
      totals.getByRole("row", { name: /Sonido original/ }),
    ).toContainText("39 tomas");
    await expect(
      totals.getByRole("row", { name: /Sonido original/ }),
    ).toContainText("3 tomas");
    await expect(review.getByText(/una sola grabación/)).toBeVisible();
    await expect(
      review.getByText("Las tardes en casa", { exact: true }),
    ).toBeVisible();
    await expect(review).not.toContainText("1 tramo distinto");
    await expect(
      review.getByText(/1\. Grabación del jardín/).first(),
    ).toBeHidden();
    expect(
      await review.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    const chooser = review.getByLabel("Momento para comparar");
    await chooser.selectOption("removedAudio");
    const jump = review.getByRole("button", { name: "Ir al momento" });
    await jump.focus();
    await page.keyboard.press("Enter");
    const compare = review.getByRole("region", {
      name: "Comparación de montaje",
    });
    await expect(compare.getByLabel("Posición del montaje")).toHaveValue("0");
    await expect(
      compare.getByRole("button", { name: "Versión guardada" }),
    ).toHaveAttribute("aria-pressed", "true");
    const accept = review.getByRole("button", { name: "Aceptar y exportar" });
    await expect(accept).toBeDisabled();
    await chooser.selectOption("pause");
    await jump.click();
    await expect(compare.getByLabel("Posición del montaje")).toHaveValue("84");
    await expect(accept).toBeEnabled();
    await expect(compare.locator("video")).toHaveJSProperty("muted", false);
    await review.getByText("Detalle de las tomas por acto").click();
    const act = review.getByText(/Acto 2 · 13 tomas/);
    await act.focus();
    await page.keyboard.press("Enter");
    const shot = review.getByRole("button", { name: "Comparar toma 14" });
    await expect(shot).toHaveAccessibleName("Comparar toma 14 · 00:36:12");
    await expect(shot.locator("..")).toContainText(
      "Entrada 1260 f · Salida 1344 f",
    );
    await shot.click();
    await expect(compare.getByLabel("Posición del montaje")).toHaveValue(
      "1092",
    );
    await compare.getByRole("button", { name: "Versión guardada" }).click();
    await expect(accept).toBeDisabled();
    await expect(
      review.getByText("Detalle de la versión guardada", { exact: true }),
    ).toBeVisible();
    await review.getByText(/Acto 2 · 13 tomas/).click();
    await expect(shot.locator("..")).toContainText(
      "Entrada 1254 f · Salida 1344 f",
    );
    await compare
      .getByRole("button", { name: "Propuesta", exact: true })
      .click();
    await expect(accept).toBeEnabled();
    expect(saved()).toBe(initial);
  } finally {
    db.close();
  }
});

test("keyboard audition skips the shared cake photo and pause to inspect the added pause and removed portrait", async ({
  page,
}) => {
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const p = captionProject(null, {
    frames: 450,
    proxyId: "a".repeat(64) + ".mp4",
  });
  p.id = randomUUID();
  p.name = "El cumpleaños";
  p.output = undefined;
  const source = p.catalog!.clips[0];
  const photos = ["La torta", "Retrato de la abuela"].map((description, i) => {
    const clipId = (i ? "b" : "c").repeat(64),
      still = clipId + ".jpg";
    return {
      ...source,
      clipId,
      sourceHash: clipId,
      description,
      photo: true,
      frames: 120,
      hasAudio: false,
      keyframeIds: [still, still, still],
    };
  });
  p.catalog = { ...p.catalog!, projectId: p.id, clips: [source, ...photos] };
  function acts(proposed: boolean) {
    const cut = (i: number, photo?: string) => ({
      clipId: source.clipId,
      cutId: String(i),
      locked: true,
      inFrame: i * 90,
      outFrame: (i + 1) * 90,
      keepOriginalAudio: true,
      muteMusic: i === 0 || (proposed && i === 2),
      ...(photo ? { cutawayPhotoId: photo } : {}),
    });
    return [
      [cut(0, photos[0].clipId)],
      [cut(1), cut(2)],
      [cut(3, proposed ? undefined : photos[1].clipId), cut(4)],
    ] as const;
  }
  p.edl = compile({ acts: acts(false) }, p.catalog, p.revision);
  p.proposal = compile({ acts: acts(true) }, p.catalog, p.revision + 1);
  p.proposalId = randomUUID();
  p.proposalSource = "agent";
  p.proposalFinish = {
    color: "natural",
    dissolve: false,
    title: "",
    credit: "",
    quietEnding: true,
  };
  const { db, saved, dir } = seedReview(root, p);
  try {
    for (const [i, c] of photos.entries())
      copyFileSync(
        join(
          "public/demo",
          i
            ? "1470770841072-f978cf4d019e.jpg"
            : "1470071459604-3b5ec3a7fe05.jpg",
        ),
        join(dir, c.keyframeIds[0]),
      );
    const initial = saved();
    await page.setViewportSize({ width: 320, height: 750 });
    await page.goto("/projects/" + p.id + "/director");
    const r = page.getByRole("region", { name: "Propuesta pendiente" });
    const c = r.getByRole("region", { name: "Comparación de montaje" });
    const accept = r.getByRole("button", { name: "Aceptar y exportar" });
    for (const [kind, frame, side] of [
      ["pause", 180, "Propuesta"],
      ["overlay", 292, "Versión guardada"],
      ["ending", 270, "Propuesta"],
    ] as const) {
      await r.getByLabel("Momento para comparar").selectOption(kind);
      await r.getByRole("button", { name: "Ir al momento" }).focus();
      await page.keyboard.press("Enter");
      await expect(
        r.getByText("Comparar cortes y sonido", { exact: true }),
      ).toBeFocused();
      await expect(c.getByLabel("Posición del montaje")).toHaveValue(
        String(frame),
      );
      await expect(
        c.getByRole("button", { name: side, exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      if (side === "Versión guardada") {
        await expect(accept).toBeDisabled();
        await expect(
          c.getByRole("img", { name: /Retrato de la abuela/ }),
        ).toBeVisible();
      } else await expect(accept).toBeEnabled();
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
    expect(saved()).toBe(initial);
  } finally {
    db.close();
  }
});

test("a keyboard listener compares both local levels after an inserted photo and leaves the saved edit intact", async ({
  page,
}) => {
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const p = captionProject(null, {
    frames: 300,
    description: "Grabación del patio",
    proxyId: "a".repeat(64) + ".mp4",
  });
  p.id = randomUUID();
  p.output = undefined;
  const source = p.catalog!.clips[0];
  const photo = {
    ...source,
    clipId: "photo",
    sourceHash: "still",
    description: "El patio",
    photo: true,
    hasAudio: false,
    frames: 120,
  };
  p.catalog = { ...p.catalog!, projectId: p.id, clips: [source, photo] };
  const cut = (
    inFrame: number,
    outFrame: number,
    originalReduction?: 6 | 9,
  ) => ({
    clipId: source.clipId,
    inFrame,
    outFrame,
    keepOriginalAudio: true,
    ...(originalReduction ? { originalReduction } : {}),
  });
  const intro = cut(0, 60, 6);
  const shifted = cut(255, 285, 6);
  p.edl = compile(
    { acts: [[intro], [cut(60, 150)], [cut(150, 240, 9), cut(240, 255)]] },
    p.catalog,
    p.revision,
  );
  p.proposal = compile(
    {
      acts: [
        [
          { ...cut(0, 45), clipId: photo.clipId, keepOriginalAudio: false },
          intro,
        ],
        [cut(70, 150, 9)],
        [cut(150, 240), shifted],
      ],
    },
    p.catalog,
    p.revision + 1,
  );
  p.proposalSource = "history";
  p.proposalId = randomUUID();
  const { db, saved } = seedReview(root, p);
  try {
    const initial = saved();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/projects/" + p.id + "/director");
    const review = page.getByRole("region", { name: "Propuesta pendiente" });
    const groups = review.getByRole("group", {
      name: /^Toma .*Grabación del patio/,
    });
    await expect(groups).toHaveCount(2, { timeout: 8000 });
    const first = groups.first();
    await expect(first).toHaveAccessibleName(
      "Toma 3 · Grabación del patio · 00:03:15",
    );
    const savedCue = first.getByRole("button", {
      name: /Escuchar guardada.*toma 2.*0 dB/i,
    });
    const proposalCue = first.getByRole("button", {
      name: /Escuchar propuesta.*−9 dB/i,
    });
    const compare = review.getByRole("region", {
      name: "Comparación de montaje",
    });
    const accept = review.getByRole("button", { name: "Aceptar y exportar" });
    await review
      .getByLabel("Momento para comparar")
      .selectOption({ label: "Toma 3 · Original de 0 dB a −9 dB · propuesta" });
    await review.getByRole("button", { name: /Ir al momento/ }).click();
    await expect(compare.getByLabel("Posición del montaje")).toHaveValue("105");
    await expect(
      compare.getByRole("button", { name: "Reproducir montaje" }),
    ).toBeVisible();
    const player = compare.locator("video");
    await page.evaluate(() => {
      document.addEventListener(
        "seeking",
        (event) => {
          const v = event.target;
          if (v instanceof HTMLVideoElement && v.closest(".compareEdits"))
            v.dataset.firstSeek ??= String(v.currentTime);
        },
        true,
      );
    });
    for (const [button, frame, volume, side] of [
      [savedCue, 70, 1, "Versión guardada"],
      [proposalCue, 105, 10 ** (-9 / 20), "Propuesta"],
    ] as const) {
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(
        compare.getByRole("button", { name: side, exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(player).toHaveJSProperty("muted", false);
      await expect
        .poll(async () => Number(await player.getAttribute("data-first-seek")))
        .toBeCloseTo(70 / 30, 1);
      expect(
        await player.evaluate((v: HTMLVideoElement) => v.volume),
      ).toBeCloseTo(volume);
      await expect
        .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
        .toBeGreaterThan(70 / 30 + 0.05);
      await expect
        .poll(async () =>
          Number(await compare.getByLabel("Posición del montaje").inputValue()),
        )
        .toBeGreaterThan(frame);
      if (side === "Versión guardada") {
        await expect(accept).toBeDisabled();
        await expect(compare).not.toContainText(
          "La imagen cambia en la propuesta",
        );
      } else await expect(accept).toBeEnabled();
    }
    const position = compare.getByLabel("Posición del montaje");
    // Allow the short preview to finish, then move back inside the changed interval.
    await expect(
      compare.getByRole("button", { name: "Reproducir montaje" }),
    ).toBeVisible({ timeout: 5000 });
    await expect(position).toHaveValue("184");
    await position.fill("112");
    await compare.getByRole("button", { name: "Versión guardada" }).click();
    await expect(position).toHaveValue("77");
    expect(
      await player.evaluate((v: HTMLVideoElement) => v.currentTime),
    ).toBeCloseTo(77 / 30, 1);
    await compare
      .getByRole("button", { name: "Propuesta", exact: true })
      .click();
    await expect(position).toHaveValue("112");
    const restore = groups.last();
    await expect(restore).toHaveAccessibleName(
      "Toma 4 · Grabación del patio · 00:06:05",
    );
    await expect(
      restore.getByRole("button", {
        name: /Escuchar guardada.*toma 3.*−9 dB/i,
      }),
    ).toBeVisible();
    await restore
      .getByRole("button", { name: /Escuchar propuesta.*0 dB/i })
      .click();
    await expect(player).toHaveJSProperty("volume", 1);
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(5.05);
    // Simulate a background tab even if headless Chromium keeps it visible.
    const pausedOnHide = await player.evaluate((el: HTMLVideoElement) => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
      const stopped = el.paused;
      Reflect.deleteProperty(document, "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      return stopped;
    });
    expect(pausedOnHide).toBe(true);
    await expect(
      compare.getByRole("button", { name: "Reproducir montaje" }),
    ).toBeVisible();
    await expect(player).toHaveJSProperty("paused", true);
    for (const [legend, label, frame, side] of [
      [/Guardada · Toma 4/, "Ver fragmento · 0 dB", "240", "Versión guardada"],
      [/Propuesta · Toma 5/, "Ver fragmento · −6 dB", "275", "Propuesta"],
    ] as const) {
      await review
        .getByRole("group", { name: legend })
        .getByRole("button", { name: label })
        .click();
      await expect(
        compare.getByRole("button", { name: side, exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(compare.getByLabel("Posición del montaje")).toHaveValue(
        frame,
      );
      await expect(player).toHaveJSProperty("paused", true);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(390);
    expect(saved()).toBe(initial);
  } finally {
    db.close();
  }
});
