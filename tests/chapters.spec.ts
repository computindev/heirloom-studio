import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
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
    const otherExport = publish(second, "Segundo verano", "indigo");
    const later = publish(second, "Segundo verano", "pink", 2);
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
      "/api/media/" + projectId + "/" + current.id + "?view=1",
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
    // A second render of the same revision arrives while the owner is filling
    // out the form. Its new copy code must be marked current in this open menu.
    await box.getByLabel("Título de apertura").fill("Título en preparación");
    const rerender = publish(projectId, "Primer verano", "slateblue", 3);
    await expect(master).toHaveAttribute(
      "href",
      "/api/media/" + projectId + "/" + rerender.id + "?view=1",
      { timeout: 15000 },
    );
    await expect(firstChoice.locator("option:checked")).toHaveText(
      "Versión 3 · Copia " + rerender.id.slice(0, 10) + " · Actual",
      { timeout: 6000 },
    );
    await expect(
      firstChoice.getByRole("option", { name: /Actual/ }),
    ).toHaveCount(1);
    await expect(box.getByLabel("Título de apertura")).toHaveValue(
      "Título en preparación",
    );
    // Another project can finish exporting in a different window while the
    // opening remains idle. Keep an explicitly selected earlier continuation.
    await nextChoice.selectOption({ label: "Segundo verano" });
    const selectedEdition = box.getByLabel("Exportación del capítulo");
    await selectedEdition.selectOption({
      label: "Versión 1 · Copia " + next.id.slice(0, 10),
    });
    const newContinuation = publish(second, "Segundo verano", "gold", 2);
    await expect(
      selectedEdition.getByRole("option", {
        name:
          "Versión 2 · Copia " + newContinuation.id.slice(0, 10) + " · Actual",
      }),
    ).toHaveCount(1, { timeout: 12000 });
    await expect(selectedEdition).toHaveValue("1-" + next.id);
    // Selecting a project with a single film did not explicitly select an
    // edition. Ask the owner once a second version becomes available.
    await nextChoice.selectOption({ label: "Tercer verano" });
    await expect(selectedEdition).toHaveValue("1-" + last.id);
    const thirdExport = publish(third, "Tercer verano", "peru", 2);
    await expect(
      selectedEdition.getByRole("option", {
        name: "Versión 2 · Copia " + thirdExport.id.slice(0, 10) + " · Actual",
      }),
    ).toHaveCount(1, { timeout: 12000 });
    await expect(selectedEdition).toHaveValue("", { timeout: 2000 });
    await nextChoice.selectOption("");
    const enterSecond = async (credit: string) => {
      await firstChoice.selectOption({
        label: "Versión 1 · Copia " + first.id.slice(0, 10),
      });
      await box.getByLabel("Título de apertura").fill("El primer viaje");
      await nextChoice.selectOption({ label: "Segundo verano" });
      const edition = box.getByLabel("Exportación del capítulo");
      await expect(edition).toHaveValue("");
      await expect(
        edition.getByRole("option", { name: /Versión 1/ }),
      ).toHaveCount(2);
      await expect(
        edition.getByRole("option", { name: /Versión 2 .* Actual/ }),
      ).toHaveCount(1);
      await edition.selectOption({
        label: "Versión 1 · Copia " + next.id.slice(0, 10),
      });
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
    await expect(
      box.getByRole("list", { name: "Orden de la propuesta" }),
    ).toContainText("Versión 1 · Copia " + next.id.slice(0, 10));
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
    expect(await (await request.get(abandoned)).body()).toEqual(next.bytes);
    expect(next.bytes.equals(otherExport.bytes)).toBe(false);
    expect(next.bytes.equals(later.bytes)).toBe(false);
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
    await expect(
      box.getByText("Crear una copia para ver en familia"),
    ).toHaveCount(0);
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
    const reviewedPlayer = await video.elementHandle();
    const reviewedSrc = await video.getAttribute("src");
    publish(second, "Segundo verano", "crimson", 3);
    const newestOpening = publish(projectId, "Primer verano", "plum", 4);
    await expect(
      page.getByRole("link", {
        name: "Descargar MP4 del proyecto · Versión 4",
      }),
    ).toBeVisible();
    await expect(approve).toBeEnabled();
    expect(
      await (await request.get((await video.getAttribute("src"))!)).body(),
    ).toEqual(next.bytes);
    expect(await reviewedPlayer!.evaluate((v) => v.isConnected)).toBe(true);
    await expect(video).toHaveAttribute("src", reviewedSrc!);
    expect((await request.get(abandoned)).status()).toBe(404);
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
    expect(await (await request.get(chapterUrl + "/1")).body()).toEqual(
      next.bytes,
    );
    const metadata = await request.head(chapterUrl + "/1");
    expect(metadata.status()).toBe(200);
    expect(Number(metadata.headers()["content-length"])).toBe(
      next.bytes.length,
    );
    expect((await metadata.body()).length).toBe(0);
    await expect(
      nextChoice.getByRole("option", { name: /Segundo verano/ }),
    ).toHaveCount(0);
    await nextChoice.selectOption({ label: "Tercer verano" });
    await box.getByLabel("Exportación del capítulo").selectOption({
      label: "Versión 1 · Copia " + last.id.slice(0, 10),
    });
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
    // A library upgraded from the pre-ledger release can retain an approved
    // opening only through a completed revision. TV's short menu omits it.
    db.prepare("INSERT INTO revisions(project,rev,data) VALUES(?,?,?)").run(
      projectId,
      1,
      JSON.stringify({
        id: projectId,
        revision: 1,
        output: repeated,
        edl: { revision: 1 },
        run: { status: "succeeded" },
      }),
    );
    db.prepare("DELETE FROM published_films WHERE project=? AND rev=1").run(
      projectId,
    );
    expect((await request.get(chapterUrl + "/0")).status()).toBe(200);
    // The receiving household gets only the selected approved edition.
    // An older opening, an omitted third chapter and a local translation.
    const copyPanel = box.getByText("Crear una copia para ver en familia");
    await copyPanel.click();
    const gift = box.getByRole("region", { name: "Copia para ver en familia" });
    await expect(gift).toContainText("El primer viaje");
    await expect(gift).toContainText("Ana de prueba");
    await expect(gift).not.toContainText("Otro encuentro");
    const send = gift.getByRole("button", { name: "Preparar 2 capítulos" });
    await expect(send).toBeDisabled();
    const insert = (generation: number, text: string) =>
      db
        .prepare(
          "INSERT OR REPLACE INTO owner_captions(project,revision,artifact,sha256,generation,frames,track) VALUES(?,?,?,?,?,?,?)",
        )
        .run(
          second,
          1,
          next.id,
          hash(next.bytes),
          generation,
          60,
          JSON.stringify({
            language: "es",
            cues: [{ inFrame: 2, outFrame: 48, text }],
          }),
        );
    insert(1, "Versión sin corregir");
    await gift.getByRole("button", { name: "Revisar subtítulos" }).click();
    const caption = gift.getByLabel("Incluir subtítulos del capítulo 2");
    await expect(caption).not.toBeChecked();
    await expect(gift).toContainText("Versión sin corregir");
    await caption.check();
    const consent = gift.getByLabel(/Entiendo que esta copia/);
    await consent.check();
    insert(2, "Ven al lago </script> & vuelve");
    await send.click();
    await expect(gift.getByRole("alert")).toContainText("cambi");
    await expect(send).toBeDisabled();
    await gift.getByRole("button", { name: "Revisar subtítulos" }).click();
    await expect(gift).toContainText("Ven al lago");
    await expect(caption).not.toBeChecked();
    await caption.check();
    await consent.check();
    await send.click();
    const delivered = gift.getByRole("status");
    await expect(delivered).toContainText("Ver.html", { timeout: 25000 });
    const dir = (await delivered.locator("code").innerText()).trim();
    const batch = dir.match(/Historia-([0-9a-f]{8})$/)?.[1];
    expect(batch).toBeDefined();
    const one = "01-" + batch,
      two = "02-" + batch;
    expect(readdirSync(dir).sort()).toEqual([
      one,
      two,
      "LEEME.txt",
      "SHA256SUMS",
      "Ver.html",
    ]);
    expect(readdirSync(join(dir, one)).sort()).toEqual([
      "0.jpg",
      "film.mp4",
      "pelicula.json",
    ]);
    expect(readdirSync(join(dir, two)).sort()).toEqual([
      "0.jpg",
      "captions.vtt",
      "film.mp4",
      "pelicula.json",
    ]);
    const doc = readFileSync(join(dir, "Ver.html"), "utf8");
    for (const omitted of [
      projectId,
      second,
      third,
      "Primer verano",
      "Otro encuentro",
      "Versión sin corregir",
      "Crédito descartado",
      work,
      "Ven al lago </script>",
    ])
      expect(doc).not.toContain(omitted);
    const offline = await page
      .context()
      .browser()!
      .newContext({ offline: true, viewport: { width: 375, height: 812 } });
    try {
      const viewer = await offline.newPage();
      const http: string[] = [];
      viewer.on("request", (request) => {
        if (request.url().startsWith("http")) http.push(request.url());
      });
      await viewer.goto(pathToFileURL(join(dir, "Ver.html")).href);
      await expect(
        viewer.getByRole("heading", { name: "El primer viaje" }),
      ).toBeVisible();
      await expect(viewer.locator("video")).toHaveAttribute(
        "src",
        one + "/film.mp4",
      );
      await viewer.getByRole("button", { name: "Reproducir historia" }).click();
      await expect(
        viewer.getByRole("heading", { name: "Volvimos al lago" }),
      ).toBeVisible();
      const film = viewer.locator("video");
      await expect(film).toHaveAttribute("src", two + "/film.mp4");
      await expect
        .poll(() =>
          film.evaluate((v: HTMLVideoElement) => v.textTracks[0]?.mode),
        )
        .toBe("showing");
      await expect
        .poll(() => film.evaluate((v: HTMLVideoElement) => v.currentTime))
        .toBeGreaterThan(0.1);
      await viewer.getByRole("button", { name: "Pausar" }).click();
      await expect
        .poll(() =>
          film.evaluate((v: HTMLVideoElement) => v.textTracks[0]?.cues?.length),
        )
        .toBe(1);
      const above = viewer.getByRole("button", { name: "Subtítulos arriba" });
      const cueLine = () =>
        film.evaluate(
          (v: HTMLVideoElement) => (v.textTracks[0]?.cues?.[0] as VTTCue)?.line,
        );
      await expect(above).toHaveAttribute("aria-pressed", "false");
      const before = await film.evaluate(
        (v: HTMLVideoElement) => v.currentTime,
      );
      await viewer.locator("#cc").focus();
      await viewer.keyboard.press("ArrowRight");
      await expect(above).toBeFocused();
      await viewer.keyboard.press("Enter");
      await expect.poll(cueLine).toBe(1);
      await expect(above).toHaveAttribute("aria-pressed", "true");
      await viewer.locator("#cc").click();
      await expect(above).toBeHidden();
      await viewer.locator("#cc").click();
      await expect.poll(cueLine).toBe(1);
      await above.click();
      await expect.poll(cueLine).toBe("auto");
      expect(await film.evaluate((v: HTMLVideoElement) => v.currentTime)).toBe(
        before,
      );
      await above.click();
      await viewer.getByText("Leer en español").click();
      await expect(viewer.getByText(/Ven al lago <\/script>/)).toBeVisible();
      // A listener can pause as soon as they select a line. Chrome cancels
      // the pending play() in that case, even though playback is permitted.
      const jump = viewer.locator("#words button");
      await jump.evaluate((button: HTMLButtonElement) => {
        button.click();
        document.querySelector("video")!.pause();
      });
      await expect
        .poll(() => film.evaluate((v: HTMLVideoElement) => v.seeking))
        .toBe(false);
      await expect(viewer.locator("#state")).toHaveText("", { timeout: 1500 });
      await expect
        .poll(() =>
          film.evaluate(
            (v: HTMLVideoElement) => v.textTracks[0]?.activeCues?.length,
          ),
        )
        .toBe(1);
      await expect(jump).toHaveAttribute("aria-current", "true");
      await viewer.getByRole("button", { name: "Continuar" }).focus();
      await viewer.keyboard.press("ArrowDown");
      await expect(
        viewer.getByRole("button", { name: /Volvimos al lago/ }),
      ).toBeFocused();
      await viewer.keyboard.press("ArrowUp");
      await viewer.keyboard.press("Enter");
      await expect(film).toHaveAttribute("src", one + "/film.mp4");
      await expect
        .poll(() => film.evaluate((v: HTMLVideoElement) => v.textTracks.length))
        .toBe(0);
      await expect(above).toBeHidden();
      expect(http).toEqual([]);
      expect(
        await viewer.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(375);
    } finally {
      await offline.close();
    }
    await version.selectOption({ label: "Película de apertura" });
    await expect(gift).not.toBeVisible();
    await copyPanel.click();
    await expect(gift).not.toContainText("Volvimos al lago");
    await expect(
      gift.getByRole("button", { name: "Preparar 1 capítulo" }),
    ).toBeDisabled();
    await consent.check();
    await gift.getByRole("button", { name: "Preparar 1 capítulo" }).click();
    await expect(delivered).toContainText("Ver.html", { timeout: 25000 });
    const other = (await delivered.locator("code").innerText()).trim();
    expect(readdirSync(other)).not.toContain(one);
    expect(
      readdirSync(other).filter((name) => /^\d\d-/.test(name)),
    ).toHaveLength(1);
    expect(readFileSync(join(other, "Ver.html"), "utf8")).not.toContain(
      "Volvimos al lago",
    );
    await expect(playlist.getByRole("listitem")).toHaveCount(1);
    await expect(
      box.getByRole("link", { name: /Descargar capítulo/ }),
    ).toHaveCount(1);
    await expect(
      box.getByRole("link", { name: /Descargar capítulo/ }),
    ).toHaveAttribute("href", chapterUrl + "/0");
    await expect(
      page.getByRole("link", {
        name: "Descargar MP4 del proyecto · Versión 4",
      }),
    ).toHaveAttribute(
      "href",
      "/api/media/" + projectId + "/" + newestOpening.id + "?view=1",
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
      db.prepare("DELETE FROM revisions WHERE project=?").run(id);
      db.prepare("DELETE FROM owner_captions WHERE project=?").run(id);
      db.prepare("DELETE FROM published_films WHERE project=?").run(id);
      rmSync(join(work, id), { recursive: true, force: true });
    }
    db.close();
  }
});
