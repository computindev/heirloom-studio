import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Schema as S } from "effect";
import { Catalog, Edl } from "../src/schemas/contracts";
import { clean } from "../src/arrange";
import { writeDraftFile } from "../src/draft-file";
import { hash } from "../src/server/editorial/bounds";
import { captionProject } from "./caption-project";

const durableTitle = "Atardecer en el lago";
const withdrawnTitle = "Título privado retirado";
const panel = (page: Page) => page.locator("details.privateDraft");
const choose = (page: Page) =>
  panel(page).getByLabel("Abrir una copia para revisar");
const title = (page: Page) =>
  page.getByRole("textbox", { name: "Título", exact: true });
const showTitles = (page: Page) =>
  page.getByText("Color, fundidos y títulos", { exact: true }).click();
const showFile = (page: Page) =>
  page.getByText("Continuar otro día", { exact: true }).click();

function film(pendingProposal = false) {
  const { WORKSPACE_ROOT, IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const p = captionProject(null);
  p.id = randomUUID();
  const root = join(WORKSPACE_ROOT, p.id);
  const dir = join(root, "artifacts");
  mkdirSync(dir, { recursive: true });
  const still = "a".repeat(64) + ".jpg";
  const proxy = "a".repeat(64) + ".mp4";
  const picture = join(dir, still);
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=320x180:rate=1",
    "-frames:v",
    "1",
    "-threads",
    "1",
    picture,
  ]);
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-loop",
    "1",
    "-i",
    picture,
    "-vf",
    "scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2",
    "-t",
    "4",
    "-r",
    "30",
    "-pix_fmt",
    "yuv420p",
    "-threads",
    "1",
    join(dir, proxy),
  ]);
  p.catalog = S.decodeUnknownSync(Catalog)({
    ...p.catalog!,
    projectId: p.id,
    clips: p.catalog!.clips.map((c) => ({
      ...c,
      frames: 120,
      photo: true,
      hasAudio: false,
      proxyId: proxy,
      keyframeIds: [still, still, still],
    })),
  });
  p.edl = S.decodeUnknownSync(Edl)({
    ...p.edl!,
    catalogHash: hash(p.catalog),
    acts: p.edl!.acts.map((a) =>
      a.map((c) => ({ ...c, keepOriginalAudio: false })),
    ),
  });
  if (pendingProposal) {
    p.proposal = { ...p.edl!, revision: p.revision + 1 };
    p.proposalId = randomUUID();
    p.proposalSource = "agent";
  }
  const movie = "b".repeat(64) + ".mp4";
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-i",
    join(IMPORT_ROOT, "Prueba", "B.mp4"),
    "-vf",
    "fps=30",
    "-threads",
    "1",
    join(dir, movie),
  ]);
  const digest = () =>
    createHash("sha256")
      .update(readFileSync(join(dir, movie)))
      .digest("hex");
  p.output = {
    ...p.output!,
    id: movie,
    receipt: {
      ...p.output!.receipt!,
      final: {
        ...p.output!.receipt!.final,
        width: 320,
        height: 180,
        sha256: digest(),
      },
    },
  };
  const saved = JSON.stringify(p);
  const db = new DatabaseSync(join(WORKSPACE_ROOT, "jobs.sqlite"));
  db.exec(
    "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,data TEXT)",
  );
  db.prepare("INSERT INTO projects(id,data) VALUES(?,?)").run(p.id, saved);
  return {
    p,
    path: "/projects/" + p.id + "/director",
    db,
    saved,
    digest,
    close() {
      db.prepare("DELETE FROM projects WHERE id=?").run(p.id);
      db.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}

test("reopen the same browser profile on a phone, review a private copy and undo its last decision", async ({
  playwright,
  baseURL,
}, info) => {
  const f = film(true);
  const profile = mkdtempSync(join(tmpdir(), "heirloom-borrador-"));
  const launch = () =>
    playwright.chromium.launchPersistentContext(profile, {
      baseURL,
      viewport: { width: 390, height: 844 },
      executablePath:
        process.env.PLAYWRIGHT_CHROME_PATH ||
        (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
    });
  let browser: BrowserContext | undefined;
  const sent: string[] = [];
  const watch = (context: BrowserContext) =>
    context.on("request", (r) => sent.push(r.url() + (r.postData() ?? "")));
  try {
    browser = await launch();
    watch(browser);
    let page = await browser.newPage();
    await page.goto(f.path);
    await showTitles(page);
    await title(page).fill(withdrawnTitle);
    await page.locator(".filmstrip a").nth(1).click();
    await title(page).fill(durableTitle);
    await page.locator(".filmstrip a").nth(2).click();
    await showFile(page);
    const history = panel(page).getByRole("checkbox", {
      name: /Incluir el paso anterior/,
    });
    await expect(history).not.toBeChecked();
    const download = async (name: string) => {
      const event = page.waitForEvent("download");
      await panel(page)
        .getByRole("button", { name: "Descargar copia del borrador" })
        .click();
      const file = await event;
      expect(file.suggestedFilename()).not.toContain(f.p.name);
      const path = info.outputPath(name);
      await file.saveAs(path);
      return path;
    };
    const ordinary = await download("actual.json");
    expect(readFileSync(ordinary, "utf8")).not.toContain(withdrawnTitle);
    await history.check();
    const file = await download("con-deshacer.json");
    expect(readFileSync(file, "utf8")).toContain(withdrawnTitle);
    await expect(history).not.toBeChecked();
    await browser.close();
    browser = await launch();
    watch(browser);
    page = await browser.newPage();
    await page.goto(f.path);
    await showTitles(page);
    await expect(title(page)).toHaveValue("");
    await expect(
      page.getByRole("button", { name: "Recuperar borrador" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Deshacer", exact: true }),
    ).toBeDisabled();
    await showFile(page);
    await choose(page).focus();
    await choose(page).setInputFiles(file);
    const review = panel(page).getByRole("region", {
      name: "Revisión del borrador",
    });
    await expect(review).toContainText(durableTitle);
    await expect(
      review.getByRole("heading", { name: /^Revisar el borrador/ }),
    ).toBeFocused();
    await expect(
      page.getByRole("button", { name: "Aceptar y exportar" }),
    ).toBeDisabled();
    await expect(review).not.toContainText(withdrawnTitle);
    await expect(title(page)).toHaveValue("");
    await review.getByText("Comparar cortes y sonido").click();
    await expect(review).toContainText("Foto 1 de 3");
    await expect(
      review.getByRole("button", { name: "Borrador del archivo" }),
    ).toBeVisible();
    await review.getByRole("button", { name: "Montaje abierto" }).click();
    await review.getByRole("button", { name: "Borrador del archivo" }).click();
    await expect(review.locator("video")).toHaveJSProperty("videoWidth", 320);
    await review.getByRole("button", { name: "Reproducir montaje" }).click();
    await expect
      .poll(async () =>
        Number(await review.getByLabel("Posición del montaje").inputValue()),
      )
      .toBeGreaterThan(18);
    await review.getByRole("button", { name: "Pausar montaje" }).click();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(390);
    if (process.env.QA_CAPTURES)
      await review.screenshot({
        path: join(process.env.QA_CAPTURES, "private-draft-phone.png"),
      });
    await review.getByRole("button", { name: "Usar como borrador" }).click();
    await expect(title(page)).toHaveValue(durableTitle);
    await expect(page.locator(".filmstrip a").nth(2)).toHaveAttribute(
      "aria-current",
      "true",
    );
    const undo = page.getByRole("button", { name: "Deshacer", exact: true });
    await undo.click();
    await expect(title(page)).toHaveValue(withdrawnTitle);
    await expect(page.locator(".filmstrip a").nth(1)).toHaveAttribute(
      "aria-current",
      "true",
    );
    await page.getByRole("button", { name: "Rehacer", exact: true }).click();
    await expect(title(page)).toHaveValue(durableTitle);
    await page.getByRole("button", { name: "Volver al original" }).click();
    await expect(title(page)).toHaveValue("");
    await expect(undo).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Aceptar y exportar" }),
    ).toBeEnabled();
    expect(
      await page.evaluate(() => JSON.stringify([sessionStorage, localStorage])),
    ).not.toContain(durableTitle);
    expect(
      f.db.prepare("SELECT data FROM projects WHERE id=?").get(f.p.id)!.data,
    ).toBe(f.saved);
    expect(f.digest()).toBe(f.p.output!.receipt!.final.sha256);
    for (const words of [withdrawnTitle, durableTitle]) {
      expect(
        decodeURIComponent(sent.join("\n").replace(/%(?![a-f\d]{2})/gi, "%25")),
      ).not.toContain(words);
    }
  } finally {
    await browser?.close();
    rmSync(profile, { recursive: true, force: true });
    f.close();
  }
});

test("undo the only decision in a file and return to the original selected shot", async ({
  page,
}, info) => {
  const f = film();
  try {
    await page.goto(f.path);
    await showTitles(page);
    const shots = page.locator(".filmstrip a");
    await shots.nth(1).click();
    await title(page).fill(durableTitle);
    await shots.nth(2).click();
    await showFile(page);
    await panel(page)
      .getByRole("checkbox", { name: /Incluir el paso anterior/ })
      .check();
    const download = page.waitForEvent("download");
    await panel(page)
      .getByRole("button", { name: "Descargar copia del borrador" })
      .click();
    const path = info.outputPath("una-decision.json");
    await (await download).saveAs(path);
    await page.getByRole("button", { name: "Volver al original" }).click();
    await choose(page).setInputFiles(path);
    await panel(page)
      .getByRole("button", { name: "Usar como borrador" })
      .click();
    await expect(shots.nth(2)).toHaveAttribute("aria-current", "true");
    const undo = page.getByRole("button", { name: "Deshacer", exact: true });
    await undo.click();
    await expect(title(page)).toHaveValue("");
    await expect(shots.nth(1)).toHaveAttribute("aria-current", "true");
    await expect(undo).toBeDisabled();
    expect(
      await page.evaluate(() =>
        Object.keys(sessionStorage).some((key) =>
          key.startsWith("heirloom:edit:"),
        ),
      ),
    ).toBe(false);
  } finally {
    f.close();
  }
});

test("withdraw review, protect a later tab edit and reject unreadable, stale and misbound copies", async ({
  page,
}) => {
  const f = film();
  const raw = writeDraftFile(f.p, {
    selection: 0,
    edit: {
      acts: clean(f.p.edl!),
      name: "",
      missing: [],
      finish: {
        title: durableTitle,
        credit: "",
        color: "sun",
        dissolve: false,
      },
    },
  });
  const file = (value: string) => ({
    name: "copia.json",
    mimeType: "application/json",
    buffer: Buffer.from(value),
  });
  try {
    await page.goto(f.path);
    await showTitles(page);
    await title(page).fill("Un cambio de esta pestaña");
    await showFile(page);
    const inspect = async (value: string) =>
      choose(page).setInputFiles(file(value));
    const use = panel(page).getByRole("button", { name: "Usar como borrador" });
    const delayRead = () =>
      page.evaluate(() => {
        const read = File.prototype.text;
        File.prototype.text = async function () {
          File.prototype.text = read;
          const waiting = new Promise((resolve) =>
            window.addEventListener("release-local-read", resolve, {
              once: true,
            }),
          );
          const text = await read.call(this);
          await waiting;
          return text;
        };
      });
    const releaseRead = () =>
      page.evaluate(() =>
        window.dispatchEvent(new Event("release-local-read")),
      );
    // Closing the review while the browser is reading a local file withdraws it.
    await delayRead();
    await inspect(raw);
    await expect(panel(page).getByRole("status")).toContainText("Comprobando");
    await showFile(page);
    await releaseRead();
    await showFile(page);
    await expect(use).toHaveCount(0);
    await inspect(raw);
    await expect(use).toBeEnabled();
    await panel(page).getByRole("button", { name: "Cerrar sin usar" }).click();
    await expect(panel(page)).not.toContainText(durableTitle);
    await inspect(raw);
    await expect(use).toBeEnabled();
    await use.click();
    await expect(title(page)).toHaveValue(durableTitle);
    await page.getByRole("button", { name: "Deshacer", exact: true }).click();
    await expect(title(page)).toHaveValue("Un cambio de esta pestaña");
    // If the owner has already moved on, opening the review must not take
    // focus or the text selection away from the title.
    await delayRead();
    await choose(page).focus();
    await inspect(raw);
    await expect(panel(page).getByRole("status")).toContainText("Comprobando");
    await title(page).selectText();
    await releaseRead();
    await expect(use).toBeEnabled();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await expect(title(page)).toBeFocused({ timeout: 1500 });
    await page.keyboard.insertText("Una segunda decisión");
    await expect(title(page)).toHaveValue("Una segunda decisión");
    await expect(use).toHaveCount(0);
    // Keep the original immediate replace path too, including the 44-character limit.
    await title(page).fill("Un cambio de esta pestaña");
    await inspect(raw);
    await expect(use).toBeEnabled();
    await title(page).fill("Una decisión posterior");
    await expect(title(page)).toHaveValue("Una decisión posterior");
    await expect(use).toHaveCount(0);
    for (const bad of [
      "{",
      raw.replace(f.p.id, randomUUID()),
      JSON.stringify({ ...JSON.parse(raw), revision: f.p.revision - 1 }),
    ]) {
      await inspect(bad);
      await expect(panel(page).getByRole("alert")).toBeVisible();
      await expect(use).toHaveCount(0);
      await expect(panel(page)).not.toContainText(durableTitle);
    }
    // A project row can change between comparison and the owner's decision.
    // Exercise fields not present in the ordinary polling signal as well.
    for (const replacement of [
      { ...f.p, id: randomUUID() },
      { ...f.p, edl: { ...f.p.edl!, revision: f.p.revision + 1 } },
      { ...f.p, catalog: { ...f.p.catalog!, projectId: randomUUID() } },
      {
        ...f.p,
        catalog: {
          ...f.p.catalog!,
          clips: f.p.catalog!.clips.map((c) => ({
            ...c,
            sourceHash: "replaced",
          })),
        },
      },
    ]) {
      await inspect(raw);
      await expect(use).toBeEnabled();
      f.db
        .prepare("UPDATE projects SET data=? WHERE id=?")
        .run(JSON.stringify(replacement), f.p.id);
      await use.click();
      await expect(panel(page).getByRole("alert")).toContainText(
        "han cambiado",
        { timeout: 2500 },
      );
      await expect(use).toHaveCount(0);
      await expect(title(page)).toHaveValue("Una decisión posterior");
      f.db
        .prepare("UPDATE projects SET data=? WHERE id=?")
        .run(f.saved, f.p.id);
    }
    await page.reload();
    await showFile(page);
    await expect(panel(page)).toContainText("Recupera o descarta primero");
    await expect(choose(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Recuperar borrador" }).click();
    await showTitles(page);
    await expect(title(page)).toHaveValue("Una decisión posterior");
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("Unavailable", "QuotaExceededError");
      };
    });
    await title(page).fill("Guardado solo en memoria");
    await expect(
      page.getByText(/El navegador no pudo conservar el borrador/),
    ).toBeVisible();
    const fallbackDownload = page.waitForEvent("download");
    await panel(page)
      .getByRole("button", { name: "Descargar copia del borrador" })
      .click();
    expect(
      readFileSync(await (await fallbackDownload).path(), "utf8"),
    ).toContain("Guardado solo en memoria");
    expect(
      f.db.prepare("SELECT data FROM projects WHERE id=?").get(f.p.id)!.data,
    ).toBe(f.saved);
    f.db.prepare("UPDATE projects SET data=? WHERE id=?").run(
      JSON.stringify({
        ...f.p,
        revision: f.p.revision + 1,
        edl: { ...f.p.edl!, revision: f.p.revision + 1 },
      }),
      f.p.id,
    );
    await page.reload();
    await expect(
      page.getByText("El proyecto cambió en otra sesión"),
    ).toBeVisible();
    await page.getByRole("button", { name: "Descartar borrador" }).click();
    await showFile(page);
    await inspect(raw);
    await expect(panel(page).getByRole("alert")).toContainText("han cambiado");
    await expect(use).toHaveCount(0);
  } finally {
    f.close();
  }
});
