import { expect, test, type Page } from "@playwright/test";
import type { ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  button,
  capture,
  launch,
  manager,
  origin,
  picture,
  ready,
  stop,
} from "./tv-host";

const base = Number(process.env.TV_RELAY_TEST_PORT ?? "3270");
const receiver = "http://localhost:" + (base + 3);
const time = (page: Page) =>
  page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime);

test("one retained edition, independent TV permissions and media-only recovery", async ({
  browser,
}) => {
  const dir = await mkdtemp(join(tmpdir(), "heirloom-relay-"));
  const home = join(dir, "Relay");
  const media = join(home, "media");
  const backup = join(dir, "Backup");
  const unused = join(dir, "No Studio");
  let source: ChildProcess | undefined, relay: ChildProcess | undefined;
  async function start(edition?: string) {
    relay = launch(
      [
        "scripts/relay.ts",
        "--home",
        home,
        ...(edition ? ["--edition", edition] : []),
      ],
      base + 2,
      {
        WORKSPACE_ROOT: unused,
        IMPORT_ROOT: unused,
      },
    );
    await ready(relay, "Ver en la TV");
  }
  try {
    source = launch(["tests/tv.fixture.ts"], base);
    await ready(source, "Ready");
    const sender = await browser.newPage();
    await sender.goto(origin(base));
    await button(sender, "Copia para otra casa").click();
    await sender
      .getByLabel("Exportación de Studio")
      .selectOption({ label: "Paseo al río · v3 · 0:15" });
    await sender.getByLabel(/Incluir los subtítulos/).check();
    await sender.getByLabel(/Quiero entregar/).check();
    await button(sender, "Preparar copia permanente").click();
    const incoming = (await sender
      .getByRole("region", { name: "Copia preparada" })
      .locator(".folder code")
      .textContent())!;
    await start(incoming);
    await sender.close();
    await stop(source);
    expect(existsSync(dirname(dirname(incoming)))).toBe(false);
    await cp(media, backup, { recursive: true });

    const owner = await browser.newPage(),
      a = await browser.newPage(),
      b = await browser.newPage();
    await owner.goto(origin(base + 2));
    await expect(
      owner.getByRole("heading", { name: "Pase temporal" }),
    ).toBeVisible();
    async function pair(tv: Page, name: string) {
      await tv.goto(receiver);
      const code = (await tv.locator(".code").innerText()).replace(/\D/g, "");
      await button(owner, "Vincular TV").click();
      await owner.getByLabel("Código de la TV").fill(code);
      expect(await owner.getByLabel("Sesión de invitados").count()).toBe(0);
      if (name === "Sala B") {
        await owner.getByLabel("Nombre de la pantalla").fill(" sala a ");
        await button(owner, "Autorizar pantalla").click();
        await expect(owner.getByRole("alert")).toContainText("nombre");
      }
      await owner.getByLabel("Nombre de la pantalla").fill(name);
      await button(owner, "Autorizar pantalla").click();
      await expect(tv.getByText(/Todo listo/)).toBeVisible();
    }
    await pair(a, "Sala A");
    await pair(b, "Sala B");
    await button(owner, "Dar permiso").click();
    const destination = owner.getByLabel("Pantalla para ver la película");
    const duration = owner.getByLabel("Permiso para esta versión");
    expect(await duration.inputValue()).toBe("");
    await duration.selectOption("30");
    await destination.selectOption({ label: "Sala A" });
    expect(await duration.inputValue()).toBe("");
    await button(owner, "Mostrar en Sala A").click();
    expect(
      (await manager(owner)).screens.every((s) => s.grants.length === 0),
    ).toBe(true);
    await capture(owner, "relay-duration");
    await duration.selectOption("1");
    await button(owner, "Mostrar en Sala A").click();
    await expect(button(a, "Ver juntos")).toBeFocused();
    await destination.selectOption({ label: "Sala B" });
    expect(await duration.inputValue()).toBe("");
    await duration.selectOption("7");
    await button(owner, "Mostrar en Sala B").click();
    await expect(button(b, "Ver juntos")).toBeFocused();
    await expect(
      owner.getByText(/Disponible en Sala B hasta el/),
    ).toBeVisible();
    await expect(owner.getByLabel("Permiso para esta versión")).toHaveCount(0);
    await capture(owner, "relay-manager");
    const data = await manager(owner);
    const film = (name: string) =>
      data.screens.find((s) => s.name === name)!.grants[0].film;
    const first = film("Sala A"),
      second = film("Sala B");
    expect(first.id).not.toBe(second.id);
    expect(first.expires).toBeLessThan(second.expires);
    await expect(owner.locator(".arrival time")).toHaveAttribute(
      "datetime",
      new Date(second.expires).toISOString(),
    );
    // Both grants use the same physical assets. Every request still belongs
    // to one screen, including cover and caption requests outside the player.
    async function checkAssets(tv: Page, film: typeof first, status: number) {
      for (const asset of ["film.mp4", film.cover + ".jpg", "captions.vtt"]) {
        const response = await tv.request.head(
          receiver + "/watch/" + film.id + "/" + asset,
        );
        expect(response.status(), asset).toBe(status);
      }
    }
    await checkAssets(a, first, 200);
    await checkAssets(b, second, 200);
    await checkAssets(a, second, 404);
    await checkAssets(b, first, 404);
    const paths = await readdir(home, { recursive: true });
    expect(
      paths.filter((path) => /\.(mp4|jpg|vtt)$/.test(path)).sort(),
    ).toEqual(
      ["captions.vtt", "film.mp4", first.cover + ".jpg"]
        .map((name) => join("media", name))
        .sort(),
    );
    const bytes = (
      await Promise.all(
        (await readdir(media)).map(
          async (name) => (await stat(join(media, name))).size,
        ),
      )
    ).reduce((a, b) => a + b, 0);
    expect(bytes).toBe(
      data.shelf!.editions[0].bytes +
        (await stat(join(media, "pelicula.json"))).size,
    );
    console.log("Stored edition including manifest (bytes)", bytes);

    for (const tv of [a, b]) {
      await tv.keyboard.press("Enter");
      await picture(tv);
      await tv.keyboard.press("Enter");
      await tv.keyboard.press("ArrowRight");
      await expect.poll(() => time(tv)).toBeGreaterThanOrEqual(10);
      if (tv === a) {
        await tv.keyboard.press("ArrowLeft");
        await expect.poll(() => time(tv)).toBeLessThan(5);
      }
    }
    const saved = async () =>
      (await manager(owner)).screens.find((s) => s.name === "Sala B")!.grants[0]
        .film.position;
    await expect.poll(saved).toBeGreaterThanOrEqual(300);
    expect(await time(a)).toBeLessThan(5);
    await b.keyboard.press("ArrowLeft");
    await expect.poll(() => time(b)).toBeLessThan(5);
    await button(owner, "Sala A").click();
    await capture(owner, "relay-withdraw");
    for (const tv of [a, b]) {
      const paused = await time(tv);
      await tv.keyboard.press("Enter");
      await expect.poll(() => time(tv)).toBeGreaterThan(paused + 0.2);
    }
    const position = await time(b);
    const withdrawing = Date.now();
    await button(owner, "Retirar").click();
    await expect(a.getByText(/Todo listo/)).toBeVisible();
    await expect(a.locator("video")).toHaveCount(0);
    console.log("Withdrawal to empty screen (ms)", Date.now() - withdrawing);
    await checkAssets(a, first, 404);
    await checkAssets(b, second, 200);
    await expect.poll(() => time(b)).toBeGreaterThan(position + 0.2);
    await b.keyboard.press("Enter");
    const paused = await time(b);
    await b.keyboard.press("Escape");
    await expect(button(b, "Continuar")).toBeFocused();
    await expect.poll(saved).toBeCloseTo(paused * 30, -1);
    const checkpoint = await saved();
    await stop(relay);
    await rm(media, { recursive: true });
    await start(backup);
    await rm(backup, { recursive: true });
    for (const restart of [false, true]) {
      if (restart) {
        await stop(relay);
        await start();
      }
      await a.reload();
      await b.reload();
      await expect(a.getByText(/Todo listo/)).toBeVisible();
      await checkAssets(a, first, 404);
      await checkAssets(b, second, 200);
      await expect(button(b, "Continuar")).toBeFocused();
      if (!restart) expect(await saved()).toBe(checkpoint);
      await b.keyboard.press("Enter");
      await picture(b);
      await b.keyboard.press("Enter");
      const resumed = await time(b);
      console.log("Checkpoint and resume (s)", checkpoint / 30, resumed);
      expect(resumed).toBeGreaterThanOrEqual(checkpoint / 30 - 0.1);
      expect(resumed).toBeLessThan(checkpoint / 30 + 2);
    }
    expect(existsSync(unused)).toBe(false);
  } finally {
    await stop(source);
    await stop(relay);
    await rm(dir, { recursive: true, force: true });
  }
});
