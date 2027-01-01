import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Project } from "../src/schemas/commands";
import { cameraJpeg } from "./year-capture-fixture";

const event = "Taller de faroles de prueba";
function photo(name: string, date: string, color: string) {
  const bytes = execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    `color=c=${color}:s=320x180`,
    "-vf",
    `drawbox=x=45:y=35:w=230:h=110:c=white:t=2,drawtext=text='${name}':fontsize=25:fontcolor=white:x=(w-tw)/2:y=(h-th)/2`,
    "-frames:v",
    "1",
    "-threads",
    "1",
    "-f",
    "mjpeg",
    "-",
  ]);
  return {
    name: name + ".jpg",
    mimeType: "image/jpeg",
    buffer: cameraJpeg(date + " 11:10:00", 0x9003, bytes),
  };
}

async function create(
  page: Page,
  name: string,
  files: ReturnType<typeof photo>[],
  discover: boolean,
) {
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill(name);
  await page.getByLabel("Seleccionar archivos").setInputFiles(files);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByLabel("Pista musical").selectOption("walzer-tender");
  if (discover) await page.getByLabel(/Quiero elegir la historia/).check();
  await page
    .getByRole("button", {
      name: discover ? "Descubrir historias" : "Crear montaje",
    })
    .click();
  if (discover)
    await expect(
      page.getByRole("region", { name: "Historias del álbum" }),
    ).toBeVisible({ timeout: 90000 });
  else
    await expect(page.getByText("Editar montaje")).toBeVisible({
      timeout: 90000,
    });
  await page.getByRole("link", { name: "Clips", exact: true }).click();
  await page.getByText("Recuerdos entre años", { exact: true }).click();
  await page
    .getByRole("button", { name: "Buscar fechas en mis fotos" })
    .click();
  return new URL(page.url()).pathname.split("/")[2];
}

async function documentEvent(page: Page, days: number[]) {
  const dates = page.getByRole("region", {
    name: "Revisión de fechas de cámara",
  });
  for (const day of days)
    await dates
      .getByRole("checkbox", { name: new RegExp(day + " de octubre") })
      .check();
  await dates.getByLabel("Evento de las fotos marcadas").fill(event);
  await dates
    .getByRole("button", {
      name: days.length === 1 ? "Guardar 1 nota" : "Guardar 2 notas",
    })
    .click();
  await expect(
    page.getByText(new RegExp(days.length + " nota[s]? privada")),
  ).toBeVisible();
  const home = page.getByLabel("Sugerir en Inicio con fechas y miniaturas");
  await home.click();
  await expect(home).toBeChecked();
  await page
    .getByText("Comparar un evento entre álbumes", { exact: true })
    .click();
  for (const day of days) {
    const allow = page.getByRole("checkbox", {
      name: new RegExp(event + ".*" + day + " de octubre"),
    });
    await allow.click();
    await expect(allow).toBeChecked();
  }
}

test("desde Inicio se revisan solo las fotos documentadas y se aprueba el capítulo por separado", async ({
  page,
  context,
  request,
}, info) => {
  test.setTimeout(240000);
  await context.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "127.0.0.1"
      ? route.continue()
      : route.abort(),
  );
  const work = JSON.parse(process.env.HS_TEST_ENV!).WORKSPACE_ROOT;
  const firstId = await create(
    page,
    "Mesa de 1991",
    [
      photo("Mesa", "1991:10:13", "0x456d62"),
      photo("Farol", "1991:10:14", "0x316353"),
    ],
    false,
  );
  const sql = new DatabaseSync(join(work, "jobs.sqlite"), { readOnly: true });
  const project = (id: string) =>
    JSON.parse(
      String(sql.prepare("SELECT data FROM projects WHERE id=?").get(id)!.data),
    ) as Project;
  try {
    await expect
      .poll(
        () => {
          const opening = project(firstId);
          return (
            opening.run.status === "succeeded" &&
            opening.output?.receipt?.final.passed
          );
        },
        { timeout: 90000 },
      )
      .toBe(true);
    const first = project(firstId);
    const original = readFileSync(
      join(work, first.id, "artifacts", first.output!.id),
    );
    // Document a source the published cut actually uses.
    const used = first.catalog!.clips.find(
      (c) => c.clipId === first.edl!.acts[0][0].clipId,
    )!;
    const date =
      used.sourceHash ===
      createHash("sha256")
        .update(photo("Mesa", "1991:10:13", "0x456d62").buffer)
        .digest("hex")
        ? 13
        : 14;
    await documentEvent(page, [date]);
    const home = await context.newPage();
    await home.setViewportSize({ width: 375, height: 800 });
    await home.goto("/");
    await expect(
      home.getByRole("heading", { name: "Mis proyectos" }),
    ).toBeVisible();
    const other = await context.newPage();
    const nextId = await create(
      other,
      "El taller en 2005",
      [
        photo("Papel", "2005:10:15", "0xaa3030"),
        photo("Faroles", "2005:10:16", "0x30954c"),
        photo("Paraguas", "2005:10:19", "0x343b9e"),
      ],
      true,
    );
    await documentEvent(other, [15, 16]);
    const card = home.getByRole("complementary", {
      name: "Posible continuación",
    });
    await expect(card).toContainText("1991");
    await expect(card).toContainText("2 fotos de 2005");
    await expect(card).not.toContainText(event);
    await expect(card).not.toContainText("EXIF");
    await expect(card.locator("img")).toHaveCount(2);
    await card.scrollIntoViewIfNeeded();
    const homeImage = info.outputPath("followup-home.png");
    await card.screenshot({ path: homeImage });
    await info.attach("followup-home", {
      path: homeImage,
      contentType: "image/png",
    });
    await card.getByRole("button", { name: "Descartar idea" }).click();
    await expect(card).toHaveCount(0);
    await home.reload();
    await expect(
      home.getByRole("heading", { name: "Mis proyectos" }),
    ).toBeVisible();
    await expect(card).toHaveCount(0);
    // Reload the acting notebook and restore the durable dismissal.
    await other.reload();
    await other.getByText("Recuerdos entre años", { exact: true }).click();
    await other
      .getByRole("button", { name: /Restaurar ideas descartadas/ })
      .click();
    await expect(card).toContainText("2 fotos de 2005");
    await card.getByRole("button", { name: "Revisar las 2 fotos" }).click();
    const review = home.getByRole("region", {
      name: "Revisión de la continuación",
    });
    await expect(review).toContainText(event);
    await home.goto("/");
    await expect(
      home.getByRole("heading", { name: "Mis proyectos" }),
    ).toBeVisible();
    await expect(card).toHaveCount(0);
    await home.goto(`/projects/${nextId}/catalog`);
    await home.getByText("Recuerdos entre años", { exact: true }).click();
    await home
      .getByRole("link", { name: /Revisar la continuación de Mesa de 1991/ })
      .click();
    await expect(review.locator("figure")).toHaveCount(3);
    await expect(review).toContainText("15 de octubre de 2005");
    await expect(review).toContainText("16 de octubre de 2005");
    await expect(review).not.toContainText("19 de octubre");
    await expect(review.getByText(/EXIF DateTimeOriginal/)).toHaveCount(3);
    expect(
      await home.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(375);
    const reviewImage = info.outputPath("followup-photos.png");
    await review.screenshot({ path: reviewImage });
    await info.attach("followup-photos", {
      path: reviewImage,
      contentType: "image/png",
    });
    await review.getByText("Probar con música").click();
    await expect(
      review.getByRole("button", { name: "Aprobar y exportar" }),
    ).toBeVisible();
    await other
      .getByText("Comparar un evento entre álbumes", { exact: true })
      .click();
    const permit = other.getByRole("checkbox", {
      name: new RegExp(event + ".*16 de octubre"),
    });
    await permit.click();
    await expect(permit).not.toBeChecked();
    await expect(review).toContainText("ya no está disponible");
    await expect(review.locator("figure")).toHaveCount(0);
    expect(project(nextId).output).toBeUndefined();
    await permit.click();
    await expect(permit).toBeChecked();
    await expect(review.locator("figure")).toHaveCount(3);
    await expect(
      review.getByRole("button", { name: "Aprobar y exportar" }),
    ).toHaveCount(0);
    await review.getByText("Probar con música").click();
    await review.getByRole("button", { name: "Aprobar y exportar" }).click();
    await expect(
      review.getByRole("button", {
        name: "Preparar vista previa del capítulo",
      }),
    ).toBeVisible({ timeout: 120000 });
    const reviewUrl = home.url();
    await home.reload();
    await review
      .getByRole("button", { name: "Preparar vista previa del capítulo" })
      .click();
    const room = home.getByRole("region", { name: "Capítulos de la historia" });
    await expect(
      room.getByRole("heading", { name: "Vista previa del capítulo" }),
    ).toBeVisible();
    await expect(
      room.getByRole("heading", { name: "Historia aprobada" }),
    ).toHaveCount(0);
    const movie = project(nextId);
    const path = join(work, nextId, "artifacts", movie.output!.id);
    const preview = await room.locator("video").getAttribute("src");
    expect((await request.get(preview!)).ok()).toBe(true);
    expect(await (await request.get(preview!)).body()).toEqual(
      readFileSync(path),
    );
    for (const [seconds, channel] of [
      [1, 0],
      [5, 1],
    ]) {
      const rgb = execFileSync("ffmpeg", [
        "-v",
        "error",
        "-ss",
        String(seconds),
        "-i",
        path,
        "-frames:v",
        "1",
        "-vf",
        "scale=1:1:flags=area",
        "-pix_fmt",
        "rgb24",
        "-f",
        "rawvideo",
        "-",
      ]);
      expect(rgb[channel] - rgb[1 - channel]).toBeGreaterThan(35);
      expect(rgb[channel] - rgb[2]).toBeGreaterThan(30);
    }
    await permit.click();
    await expect(permit).not.toBeChecked();
    await expect(room.getByRole("alert")).toContainText(
      "permisos de los cuadernos",
    );
    await expect(room.locator("video")).toHaveCount(0);
    await expect(
      room.getByRole("button", { name: "Aprobar capítulo" }),
    ).toHaveCount(0);
    expect((await request.get(preview!)).status()).toBe(404);
    await room.getByRole("button", { name: "Descartar propuesta" }).click();
    await room
      .getByRole("link", { name: "Volver al cuaderno de fotos" })
      .click();
    await expect(home).toHaveURL(new RegExp(nextId + "/catalog#recuerdos$"));
    await expect(home.getByText(/2 notas privadas/)).toBeVisible();
    const saved = home.getByRole("link", {
      name: /Revisar la continuación de Mesa de 1991/,
    });
    await expect(saved).toHaveCount(0);
    await permit.click();
    await expect(permit).toBeChecked();
    await expect(saved).toBeVisible();
    await home.goto(reviewUrl);
    await expect(review.locator("figure")).toHaveCount(3);
    await review
      .getByRole("button", { name: "Preparar vista previa del capítulo" })
      .click();
    await expect(room.locator("video")).toHaveCount(1);
    const freshPreview = await room.locator("video").getAttribute("src");
    expect(freshPreview).not.toBe(preview);
    expect((await request.get(preview!)).status()).toBe(404);
    expect(await (await request.get(freshPreview!)).body()).toEqual(
      readFileSync(path),
    );
    await permit.click();
    await expect(permit).not.toBeChecked();
    await expect(room.getByRole("alert")).toContainText(
      "permisos de los cuadernos",
    );
    await room.getByRole("button", { name: "Descartar propuesta" }).click();
    await room.getByLabel("Película de otro proyecto").selectOption(nextId);
    await room
      .getByRole("button", { name: "Preparar vista previa", exact: true })
      .click();
    await expect(room.locator("video")).toHaveCount(1);
    await room.getByRole("button", { name: "Aprobar capítulo" }).click();
    await expect(
      room.getByRole("heading", { name: "Historia aprobada" }),
    ).toBeVisible();
    expect(
      await (await request.get(`/api/chapters/${firstId}/0`)).body(),
    ).toEqual(original);
    expect(
      await (await request.get(`/api/chapters/${firstId}/1`)).body(),
    ).toEqual(readFileSync(path));
    expect(project(firstId).output).toEqual(first.output);
    await info.attach("followup-film.mp4", { path, contentType: "video/mp4" });
  } finally {
    sql.close();
  }
});
