import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { cameraJpeg } from "./year-capture-fixture";

const event = "Taller de faroles";
const compare = "Comparar un evento entre álbumes";
const region = "Posible tradición entre álbumes";

async function openAlbum(
  page: Page,
  year: number,
  title: string,
  color: string,
) {
  const files = ["Mesa", "Farol"].map((label, i) => ({
    name: label + ".jpg",
    mimeType: "image/jpeg",
    buffer: cameraJpeg(
      `${year}:10:${i ? "14" : "13"} 09:30:00`,
      0x9003,
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        `color=c=${color}:s=320x180`,
        "-vf",
        `drawbox=x=75:y=26:w=170:h=84:c=white:t=3,drawtext=text='${label} ${year}':fontsize=23:fontcolor=white:x=(w-tw)/2:y=58,drawtext=text='ALBUM DE PRUEBA':fontsize=13:fontcolor=white:x=(w-tw)/2:y=137`,
        "-frames:v",
        "1",
        "-threads",
        "1",
        "-f",
        "mjpeg",
        "-",
      ]),
    ),
  }));
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill(title);
  await page.getByLabel("Seleccionar archivos").setInputFiles(files);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByLabel("Pista musical").selectOption("walzer-tender");
  await page.getByLabel(/Quiero elegir la historia/).check();
  await page.getByRole("button", { name: "Descubrir historias" }).click();
  await expect(
    page.getByRole("region", { name: "Historias del álbum" }),
  ).toBeVisible({ timeout: 90000 });
  await page.getByRole("link", { name: "Clips" }).click();
  await page.getByText("Recuerdos entre años").click();
  await page
    .getByRole("button", { name: "Buscar fechas en mis fotos" })
    .click();
  const review = page.getByRole("region", {
    name: "Revisión de fechas de cámara",
  });
  await review.getByRole("checkbox", { name: /14 de octubre/ }).check();
  await review.getByLabel("Evento de las fotos marcadas").fill(event);
  await review.getByRole("button", { name: "Guardar 1 nota" }).click();
  await expect(page.getByText(/1 nota privada/)).toBeVisible();
  await page.getByText(compare, { exact: true }).click();
  return page.getByRole("checkbox", { name: new RegExp(event) });
}

test("tres años entre álbumes, con permiso, fuentes y descarte", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(180000);
  const externalRequests: string[] = [];
  await context.route("**/*", (route) => {
    const { hostname } = new URL(route.request().url());
    if (hostname === "127.0.0.1") return route.continue();
    externalRequests.push(hostname);
    return route.abort();
  });
  const a = await openAlbum(page, 1991, "Mesa verde", "0x284a42");
  await expect(a).not.toBeChecked();
  await a.click();
  await expect(a).toBeChecked();
  await expect(
    page.getByText(/No hay comparaciones disponibles/),
  ).toBeVisible();
  const other = await context.newPage();
  const b = await openAlbum(other, 2005, "Mesa azul", "0x294d6d");
  await expect(b).not.toBeChecked();
  await expect(other.getByRole("region", { name: region })).toHaveCount(0);
  const privateResponse = other.waitForResponse(
    async (r) =>
      r.request().method() === "POST" &&
      /_serverFn/.test(r.url()) &&
      (await r.text().catch(() => "")).includes("Mesa verde") &&
      (await r.text()).includes("Mesa azul"),
  );
  await b.click();
  await expect(b).toBeChecked();
  const idea = other.getByRole("region", { name: region });
  await expect(idea).toContainText("14 de octubre de 1991");
  await expect(idea).toContainText("14 de octubre de 2005");
  expect((await privateResponse).headers()["cache-control"]).toContain(
    "no-store",
  );
  await expect(idea.locator("figure")).toHaveCount(2);
  for (const fig of await idea.locator("figure").all()) {
    await expect(fig).toContainText("EXIF DateTimeOriginal");
    await expect
      .poll(() =>
        fig
          .locator("img")
          .evaluate((img) => (img as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);
  }
  for (const width of [1280, 375]) {
    await other.setViewportSize({ width, height: 800 });
    expect(
      await other.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    const path = testInfo.outputPath(`tradition-${width}.png`);
    await idea.screenshot({ path });
    await testInfo.attach(`tradition-${width}`, {
      path,
      contentType: "image/png",
    });
  }
  const peerLink = idea.getByRole("link", {
    name: /Revisar nota en Mesa verde/,
  });
  const [editor] = await Promise.all([
    other.waitForEvent("popup"),
    peerLink.click(),
  ]);
  await expect(editor.getByLabel("Año", { exact: true })).toHaveValue("1991");
  await editor.getByLabel("Día", { exact: true }).fill("15");
  await editor
    .getByLabel(/Fuente de la fecha/)
    .fill("Ficha sintética revisada: día 15.");
  await editor.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(idea).toHaveCount(0);
  await editor.getByText(compare, { exact: true }).click();
  const corrected = editor.getByRole("checkbox", { name: new RegExp(event) });
  await expect(corrected).not.toBeChecked();
  await corrected.click();
  await expect(corrected).toBeChecked();
  await expect(idea).toContainText("15 de octubre de 1991");
  await expect(idea).toContainText("Ficha sintética revisada");
  await idea
    .getByRole("button", { name: "Descartar esta comparación" })
    .click();
  await expect(idea).toHaveCount(0);
  await expect(editor.getByRole("region", { name: region })).toHaveCount(0);
  await other.reload();
  await other.getByText("Recuerdos entre años").click();
  await other.getByText(compare, { exact: true }).click();
  await expect(b).toBeChecked();
  await expect(
    other.getByText(/No hay comparaciones disponibles/),
  ).toBeVisible();
  await other
    .getByRole("button", { name: /Restaurar ideas descartadas/ })
    .click();
  await expect(idea).toContainText("15 de octubre de 1991");
  const thirdYear = idea.getByRole("button", { name: "Buscar un tercer año" });
  await thirdYear.focus();
  await other.keyboard.press("Enter");
  await expect(idea.getByRole("heading", { name: event })).toBeFocused();
  await expect(idea).toContainText("No se encontró otro año");
  const middle = await context.newPage();
  const c = await openAlbum(middle, 1998, "Mesa roja", "0x713a41");
  await expect(idea.locator("figure")).toHaveCount(2);
  await c.click();
  await expect(c).toBeChecked();
  const dates = idea.locator("figcaption strong");
  await expect(dates).toHaveText([
    "15 de octubre de 1991",
    "14 de octubre de 1998",
    "14 de octubre de 2005",
  ]);
  await expect(idea.locator("figure").nth(1)).toContainText(
    "EXIF DateTimeOriginal",
  );
  await expect(
    idea.getByRole("link", { name: /Revisar nota en Mesa roja/ }),
  ).toBeVisible();
  for (const width of [375, 1280]) {
    await other.setViewportSize({ width, height: 800 });
    expect(
      await other.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    const path = testInfo.outputPath(`another-year-${width}.png`);
    await idea.screenshot({ path });
    await testInfo.attach(`another-year-${width}`, {
      path,
      contentType: "image/png",
    });
  }
  await c.click();
  await expect(c).not.toBeChecked();
  await expect(dates).toHaveText([
    "15 de octubre de 1991",
    "14 de octubre de 2005",
  ]);
  await expect(idea).not.toContainText("Mesa roja");
  await expect(idea).toContainText("No se encontró otro año");
  await idea
    .getByRole("button", { name: "Volver a comparar dos álbumes" })
    .click();
  await expect(thirdYear).toBeVisible();
  await b.click();
  await expect(b).not.toBeChecked();
  await expect(idea).toHaveCount(0);
  await other.goto("/");
  await expect(
    other.getByRole("complementary", { name: "Recuerdo entre años" }),
  ).toHaveCount(0);
  expect(externalRequests).toEqual([]);
});
