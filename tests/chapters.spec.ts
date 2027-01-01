import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { BackupProgress } from "../src/backup-progress";
import { movieId } from "../src/server/render/identity";

test("revisa, descarta y aprueba capítulos privados sin perder la película de apertura", async ({
  page,
  request,
}) => {
  const duplicateKeys: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && message.text().includes("same key"))
      duplicateKeys.push(message.text());
  });
  const work: string = JSON.parse(process.env.HS_TEST_ENV!).WORKSPACE_ROOT;
  mkdirSync(work, { recursive: true });
  const db = new DatabaseSync(join(work, "jobs.sqlite"));
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,data TEXT);
    CREATE TABLE IF NOT EXISTS published_films(project TEXT, rev INTEGER, movie TEXT, data TEXT, PRIMARY KEY(project,rev,movie));`);
  const ids = Array.from({ length: 4 }, () => randomUUID());
  const hash = (bytes: string | Buffer) =>
    createHash("sha256").update(bytes).digest("hex");
  function publish(
    projectId: string,
    name: string,
    color: string,
    revision = 1,
    verified = true,
  ) {
    const dir = join(work, projectId, "artifacts");
    mkdirSync(dir, { recursive: true });
    const temp = join(dir, "test.mp4");
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=" + color + ":s=320x180:r=30:d=2",
      "-f",
      "lavfi",
      "-i",
      "sine=f=320:d=2",
      "-c:v",
      "libx264",
      "-threads",
      "1",
      "-c:a",
      "aac",
      "-movflags",
      "+faststart",
      temp,
    ]);
    const bytes = readFileSync(temp);
    const sha256 = hash(bytes);
    const renderKey = hash(name + revision);
    const id = movieId(renderKey, "libx264", sha256);
    const file = join(dir, id);
    renameSync(temp, file);
    const output = {
      id,
      revision,
      frames: 60,
      receipt: {
        requested: "ffmpeg",
        effective: "ffmpeg",
        backend: "libx264",
        version: "1",
        renderKey,
        mixId: hash("mix"),
        elapsed: 1,
        final: {
          frames: 60,
          width: 320,
          height: 180,
          fps: 30,
          codec: "h264",
          hasAudio: true,
          decoded: verified,
          lufs: null,
          peakDbtp: null,
          passed: verified,
          sha256,
        },
      },
    };
    db.prepare("INSERT OR REPLACE INTO projects VALUES(?,?)").run(
      projectId,
      JSON.stringify({
        id: projectId,
        name,
        excluded: [],
        updated: Date.now(),
        targetFrames: 60,
        revision,
        output,
        mode: "fixture",
        run: { id: randomUUID(), status: "succeeded" },
        edl: { revision },
      }),
    );
    db.prepare("INSERT INTO published_films VALUES(?,?,?,?)").run(
      projectId,
      revision,
      id,
      JSON.stringify(output),
    );
    return { id, bytes, file };
  }
  try {
    const [projectId, second, third, unverified] = ids;
    const first = publish(projectId, "Primer verano", "royalblue");
    // Restoring an earlier cut may reuse its exact movie in a new revision.
    const repeated = JSON.parse(
      String(
        db
          .prepare("SELECT data FROM published_films WHERE project=? AND rev=1")
          .get(projectId)!.data,
      ),
    );
    db.prepare("INSERT INTO published_films VALUES(?,?,?,?)").run(
      projectId,
      2,
      first.id,
      JSON.stringify({ ...repeated, revision: 2 }),
    );
    const current = publish(projectId, "Primer verano", "orange", 3);
    const next = publish(second, "Segundo verano", "darkgreen");
    const last = publish(third, "Tercer verano", "maroon");
    publish(unverified, "Sin verificar", "black", 1, false);
    const chapterUrl = "/api/chapters/" + projectId;
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/projects/" + projectId + "/preview");
    const master = page.getByRole("link", {
      name: "Descargar MP4 del proyecto · Versión 3",
    });
    await expect(master).toHaveAttribute(
      "href",
      "/api/media/" + projectId + "/" + current.id,
    );
    const box = page.getByRole("region", { name: "Capítulos de la historia" });
    await box.getByRole("button", { name: "Abrir capítulos" }).click();
    const firstChoice = box.getByLabel("Exportación de apertura");
    const nextChoice = box.getByLabel("Película de otro proyecto");
    await expect(
      nextChoice.getByRole("option", { name: /Segundo verano/ }),
    ).toHaveCount(1);
    await expect(
      nextChoice.getByRole("option", { name: /Tercer verano/ }),
    ).toHaveCount(1);
    await expect(
      nextChoice.getByRole("option", { name: /Sin verificar|Primer verano/ }),
    ).toHaveCount(0);
    await expect(
      box.getByRole("button", { name: "Aprobar capítulo" }),
    ).toHaveCount(0);
    const enterSecond = async (credit: string) => {
      await firstChoice.selectOption({ label: "Versión 1 · Exportación 3" });
      await box.getByLabel("Título de apertura").fill("El primer viaje");
      await nextChoice.selectOption({ label: "Segundo verano · Versión 1" });
      await box.getByLabel("Título del capítulo").fill("Volvimos al lago");
      await box
        .getByRole("group", { name: "Nuevo capítulo" })
        .getByLabel("Atribución (opcional)")
        .fill(credit);
      await box.getByRole("button", { name: "Preparar vista previa" }).click();
    };
    await enterSecond("Crédito descartado");
    const approve = box.getByRole("button", { name: "Aprobar capítulo" });
    await expect(approve).toBeEnabled();
    await expect(
      box.getByRole("heading", { name: "Vista previa del capítulo" }),
    ).toBeFocused();
    expect(duplicateKeys).toEqual([]);
    const video = box.locator("video");
    const abandoned = (await video.getAttribute("src"))!;
    expect(abandoned).toMatch(/\/1\?propuesta=[a-f0-9]{64}$/);
    expect((await request.get(chapterUrl + "/1")).status()).toBe(404);
    const pendingRange = await request.get(abandoned, {
      headers: { Range: "bytes=0-15" },
    });
    expect(pendingRange.status()).toBe(206);
    expect(pendingRange.headers()["cache-control"]).toBe("private, no-store");
    expect(pendingRange.headers()["cross-origin-resource-policy"]).toBe(
      "same-origin",
    );
    expect(pendingRange.headers()["content-range"]).toBe(
      "bytes 0-15/" + next.bytes.length,
    );
    expect(await pendingRange.body()).toEqual(next.bytes.subarray(0, 16));
    const nonlocal = await request.get(abandoned, {
      headers: { Origin: "https://example.test" },
    });
    expect(nonlocal.status()).toBe(404);
    expect(nonlocal.headers()["cache-control"]).toBe("private, no-store");
    expect((await request.get(abandoned + "&propuesta=")).status()).toBe(404);
    expect(
      (
        await request.get(abandoned, { headers: { Range: "bytes=-" } })
      ).status(),
    ).toBe(416);
    expect(
      (await request.get("/api/media/" + projectId + "/" + first.id)).status(),
    ).toBe(404);
    await expect(box.getByRole("button", { name: "Ver en TV" })).toHaveCount(0);
    await expect(video).toHaveAttribute("disableremoteplayback", "");
    await expect(
      box.getByRole("link", { name: /Descargar capítulo/ }),
    ).toHaveCount(0);
    await expect(box.getByText("Guardar historia aprobada")).toHaveCount(0);
    rmSync(next.file);
    await approve.click();
    await expect(box.getByRole("alert")).toContainText(
      "Falta una película verificada",
    );
    await box.getByRole("button", { name: "Descartar propuesta" }).click();
    await expect(box.getByText("Propuesta descartada.")).toBeVisible();
    await expect(box).not.toContainText("Crédito descartado");
    writeFileSync(next.file, next.bytes);
    await enterSecond("Ana de prueba");
    await expect(approve).toBeEnabled();
    await approve.click();
    await expect(
      box.getByRole("heading", { name: "Historia aprobada" }),
    ).toBeVisible();
    await expect(box).toContainText("Aporte de Ana de prueba");
    await expect(
      box.getByRole("link", {
        name: /Descargar capítulo 1 · MP4 · El primer viaje · Versión 1/,
      }),
    ).toHaveAttribute("href", chapterUrl + "/0");
    await expect(
      box.getByRole("link", {
        name: /Descargar capítulo 2 · MP4 · Volvimos al lago · Versión 1/,
      }),
    ).toHaveAttribute("href", chapterUrl + "/1");
    // Learn the real local status URL on the first explicit panel opening.
    // Replay large-library counters without making this browser fixture decode 230 masters.
    const backupPanel = box.getByText("Guardar historia aprobada", {
      exact: true,
    });
    const statusRequest = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().includes("_serverFn") &&
        r.request().postData()?.includes(projectId) === true,
    );
    await backupPanel.click();
    const statusResponse = await statusRequest;
    expect(statusResponse.headers()["cache-control"]).toContain("no-store");
    await expect(
      box.getByRole("button", { name: "Guardar los 2 capítulos" }),
    ).toBeEnabled();
    await backupPanel.click();
    let reading: BackupProgress | null = {
      kind: "story",
      chapter: { stage: "Copiando", position: 2, total: 2 },
      items: { stage: "Comprobando tomas", completed: 44, total: 230 },
    };
    await page.route(statusResponse.url(), (route) =>
      route.fulfill({ json: { result: reading } }),
    );
    await backupPanel.click();
    const bar = box.getByRole("progressbar", {
      name: "Copiando capítulo 2 de 2 · Comprobando tomas",
    });
    await expect(
      box.getByRole("button", { name: "Copia de la historia en curso" }),
    ).toBeDisabled();
    await expect(bar).toHaveAttribute("value", "44");
    await expect(bar).toHaveAttribute("max", "230");
    await expect(bar).toHaveAttribute(
      "aria-valuetext",
      "44 de 230 tomas comprobadas",
    );
    reading = {
      kind: "project",
      items: { stage: "Verificando la copia", completed: 3, total: 15 },
    };
    await expect(
      box.getByRole("button", { name: "Copia de un proyecto en curso" }),
    ).toBeDisabled();
    await expect(box.getByText("3 de 15 archivos verificados")).toBeVisible();
    reading = null;
    await expect(
      box.getByRole("button", { name: "Guardar los 2 capítulos" }),
    ).toBeEnabled();
    await expect(box.getByText(/Historia verificada/)).toHaveCount(0);
    await backupPanel.click();
    await page.unroute(statusResponse.url());
    // A recovered pair starts at version two after preview and approval.
    // Its chapter count and story version coincide.
    const stored = JSON.parse(
      String(
        db
          .prepare("SELECT data FROM chapter_stories WHERE project=?")
          .get(projectId)!.data,
      ),
    );
    const record = { format: 1, story: { ...stored.story, version: 2 } };
    db.prepare("UPDATE chapter_stories SET data=? WHERE project=?").run(
      JSON.stringify(record),
      projectId,
    );
    await page.goto("/projects/" + projectId + "/preview#historia-aprobada");
    await page.reload();
    await expect(
      box.getByRole("list", { name: "Orden de reproducción" }),
    ).toBeVisible();
    expect(duplicateKeys).toEqual([]);
    await expect(box.locator("video")).toBeInViewport({ ratio: 0.8 });
    const opening = await request.get(chapterUrl + "/0");
    expect(await opening.body()).toEqual(first.bytes);
    const metadata = await request.head(chapterUrl + "/1");
    expect(metadata.status()).toBe(200);
    expect(Number(metadata.headers()["content-length"])).toBe(
      next.bytes.length,
    );
    expect((await metadata.body()).length).toBe(0);
    await expect(
      nextChoice.getByRole("option", { name: /Segundo verano/ }),
    ).toHaveCount(0);
    await nextChoice.selectOption({ label: "Tercer verano · Versión 1" });
    await box.getByLabel("Título del capítulo").fill("Otro encuentro");
    await box.getByRole("button", { name: "Preparar vista previa" }).click();
    await expect(approve).toBeEnabled();
    await expect(box.getByText("2 capítulos", { exact: true })).toBeVisible();
    expect((await request.get(chapterUrl + "/2")).status()).toBe(404);
    await approve.click();
    await expect(box.getByText("3 capítulos", { exact: true })).toBeVisible();
    const version = box.getByLabel("Versión de la historia");
    await version.selectOption({ label: "Historia con 2 capítulos" });
    const playlist = box.getByRole("list", { name: "Orden de reproducción" });
    await expect(playlist.getByRole("listitem")).toHaveCount(2);
    await box
      .getByRole("button", { name: "Reproducir desde el inicio" })
      .click();
    await expect(
      playlist.getByRole("button", { name: /Volvimos al lago/ }),
    ).toHaveAttribute("aria-current", "true");
    const secondVideo = box.getByLabel("Capítulo 2 · Volvimos al lago");
    await expect
      .poll(() => secondVideo.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0.15);
    await version.selectOption({ label: "Película de apertura" });
    await expect(playlist.getByRole("listitem")).toHaveCount(1);
    await expect(
      box.getByRole("link", { name: /Descargar capítulo/ }),
    ).toHaveCount(1);
    await expect(
      box.getByRole("link", { name: /Descargar capítulo/ }),
    ).toHaveAttribute("href", chapterUrl + "/0");
    await expect(master).toHaveAttribute(
      "href",
      "/api/media/" + projectId + "/" + current.id,
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(375);
    await page.goto("/projects/" + projectId + "/preview");
    await page.reload();
    await box.getByRole("button", { name: "Abrir capítulos" }).click();
    await box.getByRole("button", { name: "Ver historia aprobada" }).click();
    await expect(playlist.getByRole("listitem")).toHaveCount(3);
    expect(await (await request.get(chapterUrl + "/2")).body()).toEqual(
      last.bytes,
    );
    writeFileSync(last.file, "sustituido");
    expect((await request.get(chapterUrl + "/2")).status()).toBe(404);
    expect((await request.get(chapterUrl + "/0")).status()).toBe(200);
  } finally {
    if (
      db
        .prepare("SELECT 1 FROM sqlite_schema WHERE name='chapter_stories'")
        .get()
    )
      db.prepare("DELETE FROM chapter_stories WHERE project=?").run(ids[0]);
    for (const id of ids) {
      db.prepare("DELETE FROM projects WHERE id=?").run(id);
      db.prepare("DELETE FROM published_films WHERE project=?").run(id);
      rmSync(join(work, id), { recursive: true, force: true });
    }
    db.close();
  }
});
