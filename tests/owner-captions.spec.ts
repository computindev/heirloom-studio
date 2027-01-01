import { expect, test } from "@playwright/test";
import { Schema } from "effect";
import { Catalog } from "../src/schemas/contracts";
import { execFileSync } from "node:child_process";
import { captionProject } from "./caption-project";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Project } from "../src/schemas/commands";
import { hash } from "../src/server/editorial/bounds";

// The worker and both open tabs also use this database. Match Studio's
// writer wait without retrying any action or extending browser timeouts.
function captionDatabase(root: string) {
  return new DatabaseSync(join(root, "jobs.sqlite"), { timeout: 5000 });
}

test.beforeEach(async ({ context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await context.route(/^https?:/, (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
});

test("recover a compact film, write a private caption, correct it and download it", async ({
  page,
}) => {
  const { WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const sql = captionDatabase(WORKSPACE_ROOT);
  function current() {
    const id = new URL(page.url()).pathname.split("/")[2];
    const row = sql.prepare("SELECT data FROM projects WHERE id=?").get(id);
    return JSON.parse(String(row!.data)) as Project;
  }
  try {
    await page.goto("/");
    await page.getByText("Nuevo proyecto").click();
    await page.getByLabel("Nombre del proyecto").fill("La tarde");
    await page
      .getByLabel("Carpeta de vídeos")
      .selectOption({ label: "Prueba" });
    await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
    await page.getByLabel("Duración en segundos").fill("6");
    await page.getByText("Crear montaje").click();
    await page.getByRole("link", { name: "Vista previa", exact: true }).click();
    await page.getByText("Guardar una copia privada").click();
    const backup = page.getByRole("region", { name: "Copia privada" });
    await expect(
      backup.getByRole("button", { name: "Crear copia en este equipo" }),
    ).toBeEnabled();
    // Put a synthetic private line in the source library before exporting.
    const original = current();
    original.catalog = Schema.decodeUnknownSync(Catalog)({
      ...original.catalog!,
      clips: original.catalog!.clips.map((c) => ({
        ...c,
        transcript: c.hasAudio
          ? [{ inFrame: 0, outFrame: 10, text: "Original privado de prueba" }]
          : null,
      })),
    });
    original.edl = { ...original.edl!, catalogHash: hash(original.catalog) };
    sql
      .prepare("UPDATE projects SET data=? WHERE id=?")
      .run(JSON.stringify(original), original.id);
    await expect(backup.getByLabel(/Incluir subtítulos/)).not.toBeChecked();
    await backup
      .getByRole("button", { name: "Crear copia en este equipo" })
      .click();
    await expect(backup.getByText("Copia verificada")).toBeVisible();
    const folder = (await backup.locator("code").innerText())
      .split("/")
      .at(-1)!;
    await page.goto("/");
    await page.getByText("Recuperar una copia", { exact: true }).click();
    await page.getByLabel("Copia guardada").selectOption({ label: folder });
    const recovery = page.getByRole("region", { name: "Recuperación local" });
    await recovery
      .getByRole("button", { name: "Recuperar como proyecto nuevo" })
      .click();
    await recovery
      .getByRole("link", { name: "Ver película recuperada" })
      .click();
    await expect(
      page.getByRole("heading", { name: "La tarde · Recuperada" }),
    ).toBeVisible();
    const recovered = current();
    expect(recovered.id).not.toBe(original.id);
    const film = join(
      WORKSPACE_ROOT,
      recovered.id,
      "artifacts",
      recovered.output!.id,
    );
    const digest = () =>
      createHash("sha256").update(readFileSync(film)).digest("hex");
    const before = digest();
    await page.setViewportSize({ width: 360, height: 780 });
    await page.getByText("Subtítulos locales", { exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Copiar subtítulos de Studio" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Empezar en blanco" }).click();
    const editor = page.getByRole("region", { name: "Editor de subtítulos" });
    expect(
      await editor.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    const video = page.locator(".summary video").first();
    await video.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 0.5;
    });
    await page.getByRole("button", { name: "Marcar inicio" }).click();
    await video.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 1.5;
    });
    await page.getByRole("button", { name: "Marcar fin" }).click();
    await page.getByLabel("Sonido o diálogo").fill("[Hojas <al viento>]");
    await page.getByRole("button", { name: "Añadir frase" }).click();
    await page.getByLabel("Idioma de la pista").selectOption("es");
    await page.getByRole("button", { name: "Revisar pista" }).click();
    await page.getByRole("button", { name: "Guardar pista" }).click();
    await expect(
      page.getByRole("button", { name: "Editar pista local" }),
    ).toBeVisible();
    await page.reload();
    await page.getByText("Subtítulos locales", { exact: true }).click();
    await page.getByRole("button", { name: "Editar pista local" }).click();
    await page.getByRole("button", { name: /Editar frase 1/ }).click();
    await page.getByLabel("Sonido o diálogo").fill("[Viento & hojas]");
    await page.getByLabel("Fin (fotograma)").fill("46");
    await page.getByRole("button", { name: "Aplicar cambios" }).click();
    await page.getByRole("button", { name: "Revisar pista" }).click();
    await page.getByRole("button", { name: "Guardar pista" }).click();
    await page.getByRole("button", { name: /Diálogo · 1 frase/ }).click();
    const cc = page.getByRole("region", { name: "Subtítulos y diálogo" });
    for (const label of ["SRT", "WebVTT"]) {
      const pending = page.waitForEvent("download");
      await cc.getByRole("button", { name: "Descargar " + label }).click();
      const file = await pending;
      expect(file.suggestedFilename()).toContain(
        `-${before.slice(0, 12)}.local.es.`,
      );
      const text = readFileSync(await file.path(), "utf8");
      expect(text).toContain("Viento &amp; hojas");
      expect(text).toMatch(/00:00:00[.,]500 --> 00:00:01[.,]533/);
      expect(text).not.toContain("Original privado");
    }
    await cc.getByRole("button", { name: "Subtítulos", exact: true }).click();
    await expect
      .poll(() =>
        video.evaluate((v: HTMLVideoElement) => v.textTracks[0]?.cues?.length),
      )
      .toBe(1);
    const place = cc.getByRole("button", { name: "Subtítulos arriba" });
    const cueLine = () =>
      video.evaluate(
        (v: HTMLVideoElement) => (v.textTracks[0]?.cues?.[0] as VTTCue)?.line,
      );
    await expect(place).toHaveAttribute("aria-pressed", "false");
    await video.evaluate((v: HTMLVideoElement) => {
      v.pause();
      v.currentTime = 0.82;
    });
    await expect.poll(cueLine).toBe("auto");
    await place.click();
    await expect.poll(cueLine).toBe(1);
    await expect(place).toHaveAttribute("aria-pressed", "true");
    const pending = page.waitForEvent("download");
    await cc.getByRole("button", { name: "Descargar WebVTT" }).click();
    expect(readFileSync(await (await pending).path(), "utf8")).not.toContain(
      "line:",
    );
    await place.click();
    await expect.poll(cueLine).toBe("auto");
    const playerState = await video.evaluate((v: HTMLVideoElement) => [
      v.currentTime,
      v.paused,
    ]);
    expect(playerState).toEqual([0.82, true]);
    await page.setViewportSize({ width: 360, height: 780 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBe(360);
    expect(digest()).toBe(before);
    expect(current()).toEqual(recovered);
    expect(recovered.catalog!.clips.every((c) => c.transcript === null)).toBe(
      true,
    );
    expect(recovered.archive!.captionFilms).toEqual([]);
    await page.getByText("Guardar una copia privada").click();
    await backup.getByLabel(/Incluir subtítulos/).check();
    await backup
      .getByRole("button", { name: "Crear copia en este equipo" })
      .click();
    await expect(backup.getByText("Copia verificada")).toBeVisible();
    const again = join(
      dirname(WORKSPACE_ROOT),
      (await backup.locator("code").innerText()).split("/").at(-1)!,
    );
    expect(readFileSync(join(again, "project.json"), "utf8")).not.toContain(
      "Viento & hojas",
    );
    expect(
      readdirSync(join(again, "films")).filter((name) =>
        /\.(srt|vtt)$/.test(name),
      ),
    ).toEqual([]);
  } finally {
    sql.close();
  }
});

async function publishCaptionFilm(
  lines?: Parameters<typeof captionProject>[0],
) {
  const env = JSON.parse(process.env.HS_TEST_ENV!);
  Object.assign(process.env, {
    WORKSPACE_ROOT: env.WORKSPACE_ROOT,
    IMPORT_ROOT: env.IMPORT_ROOT,
  });
  const { verify } = await import("../src/server/render/ffmpeg");
  const p = captionProject(lines, {}, [
    { inFrame: 200, outFrame: 220, text: "Outside the film" },
  ]);
  p.id = randomUUID();
  p.speechLanguage = "es";
  p.catalog = { ...p.catalog!, projectId: p.id };
  const o = p.output!;
  o.id = hash(p.id) + ".mp4";
  o.receipt!.mixId = hash("test mix");
  const artifacts = join(env.WORKSPACE_ROOT, p.id, "artifacts");
  mkdirSync(artifacts, { recursive: true });
  const path = join(artifacts, o.id);
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=teal:s=320x180:r=30:d=4",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=1000:r=48000:d=4",
    "-c:v",
    "libx264",
    "-threads",
    "1",
    "-c:a",
    "aac",
    "-ac",
    "2",
    "-af",
    "volume=7dB",
    "-pix_fmt",
    "yuv420p",
    path,
  ]);
  o.receipt!.final = await verify(path, 120, undefined, {
    width: 320,
    height: 180,
  });
  expect(o.receipt!.final.passed).toBe(true);
  const sql = captionDatabase(env.WORKSPACE_ROOT);
  try {
    sql
      .prepare("INSERT INTO projects VALUES(?,?)")
      .run(p.id, JSON.stringify(p));
  } finally {
    sql.close();
  }
  return p;
}

test("copy visible phrases explicitly, switch sources and refuse an older tab's deletion", async ({
  page,
  context,
}) => {
  const p = await publishCaptionFilm();
  const o = p.output!;
  await page.goto("/projects/" + p.id + "/preview");
  const opened = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      !!r.request().postData()?.includes(o.receipt!.final.sha256),
  );
  await page.getByText("Subtítulos locales", { exact: true }).click();
  expect((await opened).headers()["cache-control"]).toContain("no-store");
  await page.getByRole("button", { name: "Empezar en blanco" }).click();
  await expect(
    page.getByRole("button", { name: "Revisar pista" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Cancelar edición" }).click();
  const copy = page.getByRole("button", {
    name: "Copiar subtítulos de Studio",
  });
  await expect(copy).toBeEnabled();
  await copy.press("Enter");
  const editor = page.getByRole("region", { name: "Editor de subtítulos" });
  await expect(editor.getByRole("listitem")).toHaveCount(2);
  await expect(editor).not.toContainText("Outside the film");
  await editor.getByRole("button", { name: "Quitar frase 2" }).click();
  await editor.getByRole("button", { name: "Editar frase 1" }).click();
  await editor.getByLabel("Sonido o diálogo").fill("Wind in the trees");
  await editor.getByRole("button", { name: "Aplicar cambios" }).click();
  await editor.getByLabel("Idioma de la pista").selectOption("en");
  await editor.getByRole("button", { name: "Revisar pista" }).click();
  await page.getByRole("button", { name: "Guardar pista" }).click();
  await expect(
    page.getByRole("button", { name: "Editar pista local" }),
  ).toBeVisible();
  const cc = page.getByRole("region", { name: "Subtítulos y diálogo" });
  await cc.getByRole("button", { name: /Diálogo · 1 frase/ }).click();
  await cc.getByRole("button", { name: "Subtítulos", exact: true }).click();
  const native = page.locator(".summary video track");
  await expect(native).toHaveAttribute("srclang", "en");
  await expect(cc.getByRole("list")).toContainText("Wind in the trees");
  await page.getByLabel("Pista de subtítulos").selectOption("studio");
  await expect(native).toHaveAttribute("srclang", "es");
  await expect(cc.getByRole("listitem")).toHaveCount(2);
  await expect(cc).not.toContainText("Wind in the trees");
  await page.getByRole("button", { name: "Eliminar pista local" }).click();

  const second = await context.newPage();
  await second.goto(page.url());
  await second.getByText("Subtítulos locales", { exact: true }).click();
  await second.getByRole("button", { name: "Editar pista local" }).click();
  await second.getByLabel("Idioma de la pista").selectOption("");
  await second.getByRole("button", { name: "Revisar pista" }).click();
  await second.getByRole("button", { name: "Guardar pista" }).click();
  await expect(
    second.getByRole("button", { name: "Editar pista local" }),
  ).toBeVisible();
  await second.getByRole("button", { name: "Subtítulos", exact: true }).click();
  await expect(second.locator(".summary video track")).toHaveCount(1);
  expect(
    await second.locator(".summary video track").getAttribute("srclang"),
  ).toBeNull();
  await second.close();

  await page.getByRole("button", { name: "Confirmar eliminación" }).click();
  await expect(page.getByRole("alert")).toContainText("otra pestaña");
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  await page.getByRole("button", { name: "Eliminar pista local" }).click();
  await page.getByRole("button", { name: "Confirmar eliminación" }).click();
  await expect(
    page.getByRole("button", { name: "Empezar en blanco" }),
  ).toBeVisible();
  await expect(page.getByLabel("Pista de subtítulos")).toHaveCount(0);
  await expect(cc.getByRole("listitem")).toHaveCount(2);
});

test("repair copied lines independently and retain corrections across failed reads, navigation and a save conflict", async ({
  page,
}) => {
  const first = "Primera ".repeat(48).trim(),
    last = "Última ".repeat(52).trim();
  const p = await publishCaptionFilm([
    { inFrame: 40, outFrame: 86, text: first },
    { inFrame: 80, outFrame: 105, text: last },
  ]);
  const o = p.output!;
  const edition = {
    projectId: p.id,
    revision: p.revision,
    artifactId: o.id,
    sha256: o.receipt!.final.sha256,
  };
  const { writeOwnerCaptionTrack, readOwnerCaptionTrack } =
    await import("../src/server/owner-captions");
  await page.goto("/projects/" + p.id + "/preview");
  const open = page.getByText("Subtítulos locales", { exact: true });
  const reading = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      !!r.request().postData()?.includes(edition.sha256),
  );
  await open.click();
  const readUrl = (await reading).url();
  await page
    .getByRole("button", { name: "Copiar subtítulos de Studio" })
    .click();
  const editor = page.getByRole("region", { name: "Editor de subtítulos" });
  const text = editor.getByLabel("Sonido o diálogo");
  await expect(text).toHaveValue(first);
  await text.fill("Mi primera corrección");
  await page.route(readUrl, (route) => route.abort());
  await open.click();
  await open.click();
  await expect(
    page.getByRole("alert").filter({ hasText: "borrador sigue abierto" }),
  ).toBeVisible();
  await expect(text).toHaveValue("Mi primera corrección");
  const staying = page
    .waitForEvent("dialog")
    .then((dialog) => dialog.dismiss());
  await page
    .getByRole("link", { name: "Clips", exact: true })
    .click({ noWaitAfter: true });
  await staying;
  await expect(text).toHaveValue("Mi primera corrección");
  await page.unroute(readUrl);
  await editor.getByRole("button", { name: "Aplicar cambios" }).click();
  await editor.getByRole("button", { name: "Revisar pista" }).click();
  await expect(text).toHaveValue(last);
  await text.fill("Mi última corrección");
  await editor.getByRole("button", { name: "Aplicar cambios" }).click();
  await editor.getByRole("button", { name: "Revisar pista" }).click();
  await expect(editor.getByRole("alert")).toContainText("solapen");
  await editor.getByLabel("Inicio (fotograma)").fill("96");
  await editor.getByRole("button", { name: "Aplicar cambios" }).click();
  await editor.getByRole("button", { name: "Revisar pista" }).click();
  await expect(
    page.getByText("Vista previa del borrador sin guardar"),
  ).toBeVisible();
  const cc = page.getByRole("region", { name: "Subtítulos y diálogo" });
  await cc.getByRole("button", { name: /Diálogo ·/ }).click();
  const draft = page.waitForEvent("download");
  await cc.getByRole("button", { name: "Descargar borrador WebVTT" }).click();
  expect((await draft).suggestedFilename()).toContain(
    `-${edition.sha256.slice(0, 12)}.local.borrador.`,
  );
  const winner = {
    cues: [{ inFrame: 10, outFrame: 30, text: "Desde otra pestaña" }],
  };
  await writeOwnerCaptionTrack({ edition, generation: 0, track: winner });
  await page.getByRole("button", { name: "Guardar pista" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "otra pestaña" }),
  ).toBeVisible();
  const salvage = page.waitForEvent("download");
  await page.getByRole("button", { name: "Conservar borrador en SRT" }).click();
  const file = await salvage;
  expect(file.suggestedFilename()).toContain(
    `-${edition.sha256.slice(0, 12)}.local.borrador.`,
  );
  expect(readFileSync(await file.path(), "utf8")).toContain(
    "Mi última corrección",
  );
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Abrir pista guardada" }).click();
  await expect(cc.getByRole("list")).toContainText("Desde otra pestaña");
  expect((await readOwnerCaptionTrack(edition)).track).toEqual(winner);
  await writeOwnerCaptionTrack({
    edition,
    generation: 1,
    track: {
      cues: [{ inFrame: 10, outFrame: 30, text: "Corrección al volver" }],
    },
  });
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(cc.getByRole("list")).toContainText("Corrección al volver");
  await writeOwnerCaptionTrack({ edition, generation: 2, track: null });
  await open.click();
  await open.click();
  await expect(
    page.getByRole("button", { name: "Empezar en blanco" }),
  ).toBeVisible();
  await expect(cc).not.toContainText("Desde otra pestaña");
});

test("explicitly load an older track from History and keep it on its exact publication", async ({
  page,
}) => {
  const p = await publishCaptionFilm();
  const old = p.output!;
  const edition = {
    projectId: p.id,
    revision: p.revision,
    artifactId: old.id,
    sha256: old.receipt!.final.sha256,
  };
  const { writeOwnerCaptionTrack } =
    await import("../src/server/owner-captions");
  await writeOwnerCaptionTrack({
    edition,
    generation: 0,
    track: { cues: [{ inFrame: 8, outFrame: 42, text: "Edición anterior" }] },
  });
  p.revision++;
  p.edl = { ...p.edl!, revision: p.revision };
  p.output = { ...old, revision: p.revision };
  p.history = [old, { ...old, revision: 1 }];
  const sql = captionDatabase(process.env.WORKSPACE_ROOT!);
  try {
    sql
      .prepare("UPDATE projects SET data=? WHERE id=?")
      .run(JSON.stringify(p), p.id);
  } finally {
    sql.close();
  }
  await page.goto("/projects/" + p.id + "/preview");
  const picker = page.getByLabel("Comparar con otra exportación");
  await picker.selectOption("r" + old.revision + "-" + old.id);
  const summary = page.getByText(
    "Subtítulos locales de la versión " + old.revision,
    { exact: true },
  );
  const group = summary.locator("..");
  await expect(group.getByRole("button")).toHaveCount(0);
  await summary.click();
  await group.getByRole("button", { name: /Diálogo ·/ }).click();
  await expect(group.getByRole("list")).toContainText("Edición anterior");
  await group.getByRole("button", { name: /Edición anterior/ }).click();
  await expect(page.locator("video").last()).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator("video")
        .last()
        .evaluate((v) => Math.floor((v as HTMLVideoElement).currentTime * 30)),
    )
    .toBe(8);
  await expect(page.locator("video").first()).toBeHidden();
  const pending = page.waitForEvent("download");
  await group.getByRole("button", { name: "Descargar SRT" }).click();
  expect((await pending).suggestedFilename()).toBe(
    "heirloom-v" +
      old.revision +
      "-" +
      edition.sha256.slice(0, 12) +
      ".local.srt",
  );
  await expect(
    group.getByRole("button", { name: "Editar pista local" }),
  ).toHaveCount(0);
  await picker.selectOption("r1-" + old.id);
  await page
    .getByText("Subtítulos locales de la versión 1", { exact: true })
    .click();
  await expect(
    page.getByText("Esta exportación no tiene pista local."),
  ).toBeVisible();
  await expect(page.getByText("Edición anterior", { exact: true })).toHaveCount(
    0,
  );
});

test("a render in another tab keeps the unfinished line bound to its own publication", async ({
  page,
  context,
}) => {
  const p = await publishCaptionFilm(),
    old = p.output!;
  const path = "/projects/" + p.id + "/preview";
  const other = await context.newPage();
  await other.goto(path);
  await page.goto(path);
  await page.getByText("Subtítulos locales", { exact: true }).click();
  await page.getByRole("button", { name: "Empezar en blanco" }).click();
  const field = page.getByLabel("Sonido o diálogo");
  const text = "¿Me guardas este momento?";
  await field.fill(text);
  const sql = captionDatabase(process.env.WORKSPACE_ROOT!);
  try {
    const update = sql.prepare("UPDATE projects SET data=? WHERE id=?");
    update.run(
      JSON.stringify({
        ...p,
        run: {
          ...p.run,
          id: "rerender",
          lease: Date.now() + 180000,
          status: "running",
          operation: "render",
          stage: "Exportando",
          progress: 8,
        },
      }),
      p.id,
    );
    const focus = (tab: typeof page) =>
      tab.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await focus(page);
    await expect(page.getByLabel("Motor de exportación")).toBeDisabled({
      timeout: 14000,
    });
    await expect(field).toHaveValue(text, { timeout: 2000 });
    await expect(
      page.getByText(/Tu borrador sigue en esta pestaña/),
    ).toBeVisible();
    update.run(JSON.stringify(p), p.id);
    await focus(page);
    await expect(page.getByLabel("Motor de exportación")).toBeEnabled({
      timeout: 10000,
    });
    await expect(field).toHaveValue(text);
    await expect(
      page.getByRole("button", { name: "Marcar inicio" }),
    ).toBeEnabled();
    await page.getByLabel("Inicio (fotograma)").fill("0");
    await page.getByLabel("Fin (fotograma)").fill("45");
    await page.getByRole("button", { name: "Añadir frase" }).click();
    await page.getByRole("button", { name: "Revisar pista" }).click();
    const save = page.getByRole("button", { name: "Guardar pista" });
    await expect(save).toBeEnabled();
    await page.getByRole("button", { name: "Subtítulos", exact: true }).click();
    await expect(page.locator(".summary video track")).toHaveCount(1);
    // A second publication may have the same bytes but a different decision history.
    const revision = p.revision + 1;
    update.run(
      JSON.stringify({
        ...p,
        revision,
        edl: { ...p.edl!, revision },
        output: { ...old, revision },
        history: [old],
      }),
      p.id,
    );
    await focus(page);
    await focus(other);
    await expect(
      other.getByRole("heading", { name: "Versión " + revision, exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      page.getByText(/Tu borrador sigue en esta pestaña/),
    ).toBeVisible({ timeout: 15000 });
    await expect(page.locator(".summary video track")).toHaveCount(0);
    await expect(save).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Ir a la frase 1" }),
    ).toBeDisabled();
    const saved = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Conservar borrador en SRT" })
      .click();
    const dl = await saved;
    expect(dl.suggestedFilename()).toContain(
      "v" +
        old.revision +
        "-" +
        old.receipt!.final.sha256.slice(0, 12) +
        ".local.borrador",
    );
    expect(readFileSync(await dl.path(), "utf8")).toContain(text);
    await page.getByRole("button", { name: "Volver a editar" }).click();
    await expect(
      page.getByRole("button", { name: "Marcar inicio" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Editar frase 1" }).click();
    await expect(field).toHaveValue(text);
    await page.getByRole("button", { name: "Cancelar edición" }).click();
    await expect(
      page.getByText(/Tu borrador sigue en esta pestaña/),
    ).toHaveCount(0);
    await page.getByText("Subtítulos locales", { exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Empezar en blanco" }),
    ).toBeVisible();
  } finally {
    sql.close();
    await other.close();
  }
});
