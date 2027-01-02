import { test, expect, type Locator, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve, basename } from "node:path";
import { pathToFileURL } from "node:url";
import { homedir } from "node:os";
import { familyFormat } from "../src/family-contribution";

test("dos familiares cuentan lo que recuerdan y retiran su relato por separado", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(240000);
  const proof = process.env.HEIRLOOM_ACCOUNT_PROOF;
  if (proof) mkdirSync(proof, { recursive: true });
  const photo = resolve("public/demo/1516483638261-f4dbaf036963.jpg");
  const source = readFileSync(photo);
  const sourceHash = createHash("sha256").update(source).digest("hex");
  const slip = info.outputPath("ficha-original.json");
  writeFileSync(
    slip,
    JSON.stringify({
      ...familyFormat,
      entries: [
        {
          sourceHash,
          name: basename(photo),
          size: source.length,
          credit: "Álbum de prueba",
          context: "",
        },
      ],
    }),
  );
  const screenshot = async (target: Page | Locator, name: string) => {
    await target.screenshot({
      path: proof ? join(proof, name) : info.outputPath(name),
    });
  };
  await page.goto("/");
  await page.getByText("Nuevo proyecto", { exact: true }).click();
  await page.getByText("Aportes familiares", { exact: true }).click();
  await page
    .getByLabel("Fichas y originales familiares")
    .setInputFiles([slip, photo]);
  await page
    .getByRole("region", { name: "Revisar aportes familiares" })
    .getByRole("checkbox")
    .check();
  await page.getByRole("button", { name: "Añadir seleccionados (1)" }).click();
  await expect(
    page.getByText("Carpeta elegida para este proyecto.", { exact: false }),
  ).toBeVisible();
  await page.getByLabel("Nombre del proyecto").fill("La barca del puerto");
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await page.getByRole("button", { name: "Crear montaje" }).click();
  await expect(page.getByText("Editar montaje", { exact: true })).toBeVisible({
    timeout: 90000,
  });
  await expect(page).toHaveURL(/\/projects\/[a-f0-9-]+/);
  const originalId = page.url().match(/projects\/([a-f0-9-]+)/)![1];

  async function showAccounts() {
    await page.getByRole("link", { name: "Clips", exact: true }).click();
    await page.getByText("Aportes familiares", { exact: true }).click();
    return page.getByRole("region", { name: "Relatos privados de la foto 1" });
  }
  const accounts = await showAccounts();
  const inviteDownload = page.waitForEvent("download");
  await accounts
    .getByRole("button", { name: "Descargar invitación para esta foto" })
    .click();
  const invite = info.outputPath("contar-un-recuerdo.html");
  await (await inviteDownload).saveAs(invite);
  const invitation = readFileSync(invite, "utf8");
  expect(invitation).not.toContain("Álbum de prueba");
  expect(invitation).not.toContain("La barca del puerto");
  expect(invitation).not.toContain(basename(photo));
  const storytellers = [
    { author: "Inés", text: "Ya habíamos comido cuando llegó la barca." },
    { author: "Mateo", text: "La barca trajo el pan para el almuerzo." },
  ];
  const returns: { story: string; withdrawal: string }[] = [];
  const earlyStory = info.outputPath("relato-pendiente.json");
  const earlySlip = info.outputPath("retirada-pendiente.json");
  for (const [index, { author, text }] of storytellers.entries()) {
    const context = await browser.newContext({
      offline: true,
      viewport: { width: 375, height: 812 },
    });
    try {
      const relative = await context.newPage();
      const external: string[] = [];
      relative.on("request", (r) => {
        if (/^https?:/.test(r.url())) external.push(r.url());
      });
      await relative.goto(pathToFileURL(invite).href);
      await relative
        .getByLabel("Elegir la foto de la invitación")
        .setInputFiles(resolve("public/demo/1500530855697-b586d89ba3ee.jpg"));
      await expect(
        relative.getByText("La foto no coincide.", { exact: false }),
      ).toBeVisible();
      await expect(relative.getByLabel("Tu recuerdo")).toBeHidden();
      await relative
        .getByLabel("Elegir la foto de la invitación")
        .setInputFiles(photo);
      await expect(
        relative.getByAltText("Foto elegida para tu relato"),
      ).toBeVisible();
      await relative.getByLabel("Tu nombre o apodo").fill(author);
      await relative.getByLabel("Tu recuerdo").fill(text);
      const agree = relative.getByRole("checkbox");
      await expect(agree).not.toBeChecked();
      await relative
        .getByRole("button", { name: "Guardar mi relato para enviar" })
        .click();
      await expect(
        relative.getByText(
          "Escribe tu nombre y tu recuerdo y confirma el permiso.",
        ),
      ).toBeVisible();
      await agree.check();
      if (index === 0) {
        expect(
          await relative.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(375);
        await screenshot(relative.locator("main"), "01-invitacion.png");
      }
      const story = info.outputPath("relato-" + index + ".json");
      const withdrawal = info.outputPath("retirada-" + index + ".json");
      const returned = relative.waitForEvent("download");
      await relative
        .getByRole("button", { name: "Guardar mi relato para enviar" })
        .click();
      await (await returned).saveAs(story);
      const id = JSON.parse(readFileSync(story, "utf8")).id.slice(0, 8);
      const words = relative.getByLabel("Tu recuerdo");
      const withdraw = relative.getByRole("button", {
        name: "Guardar mi ficha de retirada",
      });
      if (index === 0) {
        await words.fill(text + " ");
        await expect(withdraw).toBeVisible({ timeout: 3000 });
        await expect(agree).not.toBeChecked();
        await agree.check();
        const same = relative.waitForEvent("download");
        await relative
          .getByRole("button", { name: "Guardar mi relato para enviar" })
          .click();
        expect(readFileSync((await (await same).path())!, "utf8")).toBe(
          readFileSync(story, "utf8"),
        );
        await words.fill("Otra tarde en el puerto.");
        await expect(withdraw).toBeVisible();
        await agree.check();
        const different = relative.waitForEvent("download");
        await relative
          .getByRole("button", { name: "Guardar mi relato para enviar" })
          .click();
        await (await different).saveAs(earlyStory);
        const nextId = JSON.parse(readFileSync(earlyStory, "utf8")).id.slice(
          0,
          8,
        );
        expect(nextId).not.toEqual(id);
        const second = relative.waitForEvent("download");
        await relative
          .getByRole("button", {
            name: "Guardar mi ficha de retirada · " + nextId,
          })
          .click();
        await (await second).saveAs(earlySlip);
        await screenshot(relative.locator("main"), "05-dos-fichas.png");
      }
      const receipt = relative.waitForEvent("download");
      await relative
        .getByRole("button", { name: "Guardar mi ficha de retirada · " + id })
        .click();
      await (await receipt).saveAs(withdrawal);
      const storyText = readFileSync(story, "utf8");
      const key = JSON.parse(readFileSync(withdrawal, "utf8")).key;
      expect(JSON.parse(storyText)).toMatchObject({
        sourceHash,
        projectId: originalId,
        author,
        text,
        id: createHash("sha256").update(key).digest("hex"),
      });
      expect(storyText).not.toContain(key);
      expect(external).toEqual([]);
      returns.push({ story, withdrawal });
    } finally {
      await context.close();
    }
  }
  const received = accounts.getByLabel("Ficha de relato o retirada");
  const acceptFile = async (file: string, action: "story" | "withdrawal") => {
    await received.setInputFiles(file);
    const check = accounts.getByRole("checkbox");
    const save = accounts.getByRole("button", {
      name: action === "story" ? "Aceptar el relato" : "Confirmar la retirada",
    });
    await expect(check).not.toBeChecked();
    await expect(save).toBeDisabled();
    await check.check();
    await save.click();
    await expect(save).toHaveCount(0);
  };
  await received.setInputFiles(returns[0].story);
  await accounts.getByRole("button", { name: "Cancelar revisión" }).click();
  await expect(accounts.locator("blockquote")).toHaveCount(0);
  for (const { story } of returns) await acceptFile(story, "story");
  await received.setInputFiles(returns[0].story);
  await expect(accounts.getByRole("status")).toContainText("ya está guardado");
  await expect(accounts.locator("blockquote")).toHaveCount(2);
  await expect(
    page
      .getByRole("region", { name: "Créditos y relatos familiares" })
      .locator("img"),
  ).toHaveCount(1);
  await expect(accounts.locator("blockquote").first()).toContainText(
    storytellers[0].text,
  );
  await expect(accounts.locator("blockquote").last()).toContainText(
    storytellers[1].text,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await accounts.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await screenshot(accounts.locator(".."), "02-dos-relatos.png");
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.getByRole("link", { name: "Vista previa", exact: true }).click();
  await page.getByText("Guardar una copia privada").click();
  const backup = page.getByRole("region", { name: "Copia privada" });
  const consent = backup.getByLabel(
    "Incluir los relatos privados de las fotos y sus retiradas",
  );
  await expect(consent).not.toBeChecked();
  await expect(backup).not.toContainText("Inés");
  await screenshot(backup, "03-consentimiento-copia.png");
  const save = backup.getByRole("button", {
    name: "Crear copia en este equipo",
  });
  const makeBackup = async () => {
    await save.click();
    await expect(backup.getByText("Copia verificada")).toBeVisible();
    const path = (await backup.locator("code").innerText()).replace(
      /^~(?=\/)/,
      homedir(),
    );
    return { path, json: readFileSync(join(path, "project.json"), "utf8") };
  };
  const ordinary = await makeBackup();
  expect(ordinary.json).not.toMatch(/photoAccounts|Inés|Mateo|trajo el pan/);
  await consent.check();
  await backup.getByLabel("Incluir los archivos importados").check();
  const selected = await makeBackup();
  const manifest = JSON.parse(selected.json);
  expect(manifest.contributions).toBeUndefined();
  expect(manifest.photoAccounts).toHaveLength(2);
  expect(manifest.originals).toEqual([sourceHash + ".jpg"]);
  expect(readdirSync(join(selected.path, "originals"))).toHaveLength(1);
  expect(
    readFileSync(join(selected.path, "originals", manifest.originals[0])),
  ).toEqual(source);
  await page.goto("/");
  await page.getByText("Recuperar una copia", { exact: true }).click();
  await page
    .getByLabel("Copia guardada")
    .selectOption({ label: basename(selected.path) });
  const recovery = page.getByRole("region", { name: "Recuperación local" });
  await expect(recovery).toContainText("2 relatos privados de fotos");
  await recovery
    .getByRole("button", { name: "Recuperar como proyecto nuevo" })
    .click();
  await recovery.getByRole("link", { name: "Ver película recuperada" }).click();
  await expect(page).toHaveURL(/\/projects\/[a-f0-9-]+/);
  const restoredId = page.url().match(/projects\/([a-f0-9-]+)/)![1];
  expect(restoredId).not.toBe(originalId);
  await showAccounts();
  await expect(accounts.locator("blockquote")).toHaveCount(2);
  await received.setInputFiles(earlyStory);
  await expect(accounts.getByRole("alert")).toContainText("nueva invitación");
  await expect(accounts).not.toContainText("Otra tarde");
  // A second owner tab has this withdrawal open for review. Its copy of
  // the words and author must disappear when the first tab accepts it.
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.getByText("Aportes familiares", { exact: true }).click();
  const otherAccounts = other.getByRole("region", {
    name: "Relatos privados de la foto 1",
  });
  await otherAccounts
    .getByLabel("Ficha de relato o retirada")
    .setInputFiles(returns[0].withdrawal);
  await expect(otherAccounts.getByRole("group")).toContainText(
    storytellers[0].text,
  );
  await expect(otherAccounts.getByRole("group")).toContainText(
    "Las copias guardadas anteriormente",
  );
  await acceptFile(returns[0].withdrawal, "withdrawal");
  await expect(otherAccounts.locator("blockquote")).toHaveCount(1);
  await expect(otherAccounts).not.toContainText(storytellers[0].author);
  await expect(otherAccounts).not.toContainText(storytellers[0].text);
  await expect(otherAccounts).toContainText(storytellers[1].text);
  await other.close();
  await expect(accounts.locator("blockquote")).toHaveCount(1);
  await expect(accounts).not.toContainText("Inés");
  await expect(accounts.locator("blockquote")).toContainText(
    storytellers[1].text,
  );
  await screenshot(accounts.locator(".."), "04-relato-recuperado.png");
  await accounts
    .getByRole("button", { name: "Retirar el relato de Mateo" })
    .click();
  await expect(accounts).toContainText("Las copias guardadas anteriormente");
  await accounts.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(accounts.locator("blockquote")).toHaveCount(1);
  await page.goto("/projects/" + originalId + "/preview");
  await showAccounts();
  await expect(accounts.locator("blockquote")).toHaveCount(2);
  await accounts
    .getByRole("button", { name: "Retirar el relato de Mateo" })
    .click();
  await accounts.getByRole("button", { name: "Confirmar la retirada" }).click();
  await expect(accounts.locator("blockquote")).toHaveCount(1);
  await expect(accounts.locator("blockquote")).toContainText(
    storytellers[0].text,
  );
  await received.setInputFiles(returns[1].story);
  await expect(accounts.getByRole("status")).toContainText("ya se retiró");
  if (proof)
    writeFileSync(
      join(proof, "verificacion.json"),
      JSON.stringify(
        {
          originalProjectId: originalId,
          restoredProjectId: restoredId,
          sourceHash,
          originalCount: manifest.originals.length,
          ordinaryAccountCount:
            JSON.parse(ordinary.json).photoAccounts?.length ?? 0,
          optedInAccountCount: manifest.photoAccounts.length,
          originalRemaining: "Inés",
          restoredRemaining: "Mateo",
          movieSha256: manifest.revisions.at(-1).output.receipt.final.sha256,
          movieFrames: manifest.revisions.at(-1).output.frames,
        },
        null,
        2,
      ) + "\n",
    );

  // A withdrawal can arrive first. The organizer must check it and agree.
  await received.setInputFiles(earlySlip);
  await expect(accounts.getByRole("group")).toContainText(
    "aún no está guardado",
  );
  await expect(
    accounts.getByRole("button", { name: "Confirmar la retirada" }),
  ).toBeDisabled();
  await screenshot(accounts.locator(".."), "06-retirada-primero.png");
  await accounts.getByRole("button", { name: "Cancelar revisión" }).click();
  await received.setInputFiles(earlyStory);
  await expect(accounts.getByRole("group")).toContainText("Otra tarde");
  await accounts.getByRole("button", { name: "Cancelar revisión" }).click();
  await acceptFile(earlySlip, "withdrawal");
  await received.setInputFiles(earlyStory);
  await expect(accounts.getByRole("status")).toContainText("ya se retiró");
  await expect(accounts).not.toContainText("Otra tarde");
  await expect(accounts.locator("blockquote")).toHaveCount(1);
  await page.goto("/projects/" + originalId);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Reimportar", exact: true }).click();
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(
    page.getByText("Trabajo cancelado", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Clips", exact: true }).click();
  await page.getByText("Aportes familiares", { exact: true }).click();
  const previous = page.getByRole("region", {
    name: "Relatos de la foto anterior 1",
  });
  await expect(previous.locator("blockquote")).toContainText(
    storytellers[0].text,
  );
  await expect(
    previous.getByRole("button", {
      name: "Descargar invitación para esta foto",
    }),
  ).toHaveCount(0);
  await screenshot(previous, "05-catalogo-cancelado.png");
  await previous
    .getByLabel("Ficha de relato o retirada")
    .setInputFiles(returns[0].withdrawal);
  await previous.getByRole("checkbox").check();
  await previous.getByRole("button", { name: "Confirmar la retirada" }).click();
  await expect(previous.locator("blockquote")).toHaveCount(0);
  await page.reload();
  await page.getByText("Aportes familiares", { exact: true }).click();
  await expect(
    previous.getByText(
      "Los relatos de esta foto se retiraron de este proyecto.",
    ),
  ).toBeVisible();
});
