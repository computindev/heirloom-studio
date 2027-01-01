import { expect, test, type Page } from "@playwright/test";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  rename,
  rm,
} from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Dashboard } from "../src/tv/contract";
import type { ViewingCopy } from "../src/tv/viewing-copy";

const base = Number(process.env.TV_HOUSEHOLD_TEST_PORT ?? "3250");
const origin = (port: number) => "http://127.0.0.1:" + port;
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function ready(child: ChildProcess, marker: string) {
  await new Promise<void>((resolve, reject) => {
    child.stdout!.on("data", (data) => {
      if (String(data).includes(marker)) resolve();
    });
    child.once("error", reject);
    child.once("exit", () => reject(Error("TV service exited before startup")));
  });
}
async function stop(child?: ChildProcess) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const stopped = once(child, "exit");
  child.kill("SIGTERM");
  await stopped;
}
function manager(page: Page): Promise<Dashboard> {
  return page.evaluate(async () =>
    (
      await fetch("/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "list" }),
      })
    ).json(),
  );
}
async function picture(page: Page) {
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate(
          (v: HTMLVideoElement) => v.getVideoPlaybackQuality().totalVideoFrames,
        ),
    )
    .toBeGreaterThan(0);
}
async function capture(page: Page, name: string) {
  if (process.env.TV_PROOF_DIR)
    await page.screenshot({
      path: join(process.env.TV_PROOF_DIR, "household-" + name + ".png"),
      fullPage: true,
    });
}
function streamHashes(path: string) {
  return execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      path,
      "-map",
      "0:v:0",
      "-map",
      "0:a:0",
      "-c",
      "copy",
      "-f",
      "streamhash",
      "-hash",
      "sha256",
      "-",
    ],
    { encoding: "utf8" },
  );
}

test("entrust one edition, shut Studio down, restart the receiving house and add a second film", async ({
  browser,
  request,
}) => {
  test.setTimeout(180000);
  const dir = await mkdtemp(join(tmpdir(), "heirloom-two-houses-"));
  const usb = join(dir, "USB"),
    home = join(dir, "Casa");
  const trap = join(dir, "Unused Studio");
  const receiver = "http://localhost:" + (base + 3);
  await mkdir(usb);
  const launch = (args: string[], port: number, env: NodeJS.ProcessEnv = {}) =>
    spawn(process.execPath, ["--import", "tsx", ...args], {
      env: {
        ...process.env,
        ...env,
        TV_OWNER_PORT: String(port),
        TV_PORT: String(port + 1),
        TV_LAN_IPV4: "",
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
  const startHouse = () =>
    launch(["scripts/tv.ts", "--household", home, "--shelf", usb], base + 2, {
      WORKSPACE_ROOT: trap,
      IMPORT_ROOT: trap,
      FFMPEG_PATH: join(dir, "Absent FFmpeg"),
      FFPROBE_PATH: join(dir, "Absent FFprobe"),
    });
  let source: ChildProcess | undefined, destination: ChildProcess | undefined;
  try {
    source = launch(["tests/tv.fixture.ts"], base);
    await ready(source, "Ready");
    const sender = await browser.newPage();
    await sender.goto(origin(base));
    await button(sender, "Copia para otra casa").click();
    const before = await manager(sender);
    expect(before.screens).toHaveLength(0);
    const exact = before.candidates.find((c) => c.title === "Paseo al río")!;
    const exportChoice = sender.getByLabel("Exportación de Studio");
    await exportChoice.selectOption({ label: "Al caer la tarde · v3 · 0:15" });
    await sender.getByLabel("Título en la TV").fill("Selección anterior");
    await sender.getByLabel("Incluir capítulos").check();
    await sender.getByLabel(/Quiero entregar/).check();
    await sender
      .getByLabel("Exportación de Studio")
      .selectOption({ label: "Paseo al río · v3 · 0:15" });
    await expect(sender.getByLabel("Título en la TV")).toHaveCount(1);
    await expect(sender.getByLabel("Título en la TV")).toHaveValue(
      "Paseo al río",
    );
    await expect(sender.getByLabel(/Quiero entregar/)).not.toBeChecked();
    await expect(sender.getByLabel("Incluir capítulos")).not.toBeChecked();
    await button(sender, "Preparar copia permanente").click();
    await expect(sender.getByLabel(/Quiero entregar/)).not.toBeChecked();
    await expect(
      sender.getByRole("region", { name: "Copia preparada" }),
    ).toHaveCount(0);
    await sender.getByLabel("Título en la TV").fill("De paseo");
    await sender.getByLabel("Incluir capítulos").check();
    await sender.getByLabel("Capítulo 2").fill("Orilla");
    await sender.getByLabel("Portada 3").check();
    await sender.getByLabel(/Incluir los subtítulos/).check();
    await expect(sender.locator(".chapter img")).toHaveCount(3);
    await sender.getByLabel(/Quiero entregar/).check();
    const consentBox = await sender.getByLabel(/Quiero entregar/).boundingBox();
    expect(consentBox!.width).toBeGreaterThanOrEqual(16);
    await capture(sender, "prepare");
    await button(sender, "Preparar copia permanente").click();
    const result = sender.getByRole("region", { name: "Copia preparada" });
    await expect(result).toBeVisible();
    const from = (await result.locator(".folder code").textContent())!;
    const first = join(usb, "Una carpeta con otro nombre");
    await cp(from, first, { recursive: true });
    const manifest = JSON.parse(
      await readFile(join(first, "pelicula.json"), "utf8"),
    ) as ViewingCopy;
    expect((await readdir(first)).sort()).toEqual([
      "0.jpg",
      "1.jpg",
      "2.jpg",
      "captions.vtt",
      "film.mp4",
      "pelicula.json",
    ]);
    expect(Object.keys(manifest).sort()).toEqual([
      "captionLanguage",
      "chapters",
      "cover",
      "files",
      "format",
      "frames",
      "id",
      "quality",
      "revision",
      "subtitles",
      "title",
      "version",
    ]);
    expect(manifest).toMatchObject({
      title: "De paseo",
      captionLanguage: "en",
      revision: 3,
      cover: 2,
      chapters: [{ start: 0 }, { start: 150, title: "Orilla" }, { start: 300 }],
    });
    expect(JSON.stringify(manifest)).not.toContain(exact.project);
    expect(JSON.stringify(manifest)).not.toContain(exact.artifactId);
    for (const f of manifest.files) {
      const bytes = await readFile(join(first, f.name));
      expect(bytes.length).toBe(f.bytes);
      expect(bytes.includes(Buffer.from("Private fixture"))).toBe(false);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(f.sha256);
    }
    const sourceRoot = dirname(dirname(from));
    const sourceMP4 = join(
      sourceRoot,
      exact.project,
      "artifacts",
      exact.artifactId,
    );
    const tags = (path: string) =>
      execFileSync(
        "ffprobe",
        [
          "-v",
          "error",
          "-show_entries",
          "format_tags:stream_tags",
          "-of",
          "json",
          path,
        ],
        { encoding: "utf8" },
      );
    expect(tags(sourceMP4)).toContain("Private fixture");
    expect(tags(join(first, "film.mp4"))).not.toContain("Private fixture");
    expect(streamHashes(join(first, "film.mp4"))).toBe(streamHashes(sourceMP4));
    await button(sender, "Listo").click();
    await sender
      .getByLabel("Exportación de Studio")
      .selectOption({ label: "Al caer la tarde · v3 · 0:15" });
    await expect(sender.getByLabel("Título en la TV")).toHaveCount(1);
    await expect(sender.getByLabel("Título en la TV")).toHaveValue(
      "Al caer la tarde",
    );
    await expect(sender.getByLabel(/Quiero entregar/)).not.toBeChecked();
    await expect(sender.getByLabel(/Incluir los subtítulos/)).not.toBeChecked();
    await expect(sender.getByLabel("Portada 2")).toBeChecked();
    await sender.getByLabel("Título en la TV").fill("Atardecer");
    await sender.getByLabel("Calidad de la copia").selectOption("light");
    await expect(sender.locator(".chapter img")).toHaveCount(3);
    await sender.getByLabel(/Quiero entregar/).check();
    await button(sender, "Preparar copia permanente").click();
    await expect(result).toBeVisible();
    const second = join(dir, "Segunda entrega");
    await cp((await result.locator(".folder code").textContent())!, second, {
      recursive: true,
    });
    expect((await readdir(second)).sort()).toEqual([
      "1.jpg",
      "film.mp4",
      "pelicula.json",
    ]);
    await sender.close();
    for (const f of await readdir(first)) await chmod(join(first, f), 0o400);
    await chmod(first, 0o500);
    await stop(source);
    expect(existsSync(sourceRoot)).toBe(false);
    destination = startHouse();
    await ready(destination, "Ver en la TV");
    const owner = await browser.newPage(),
      tv = await browser.newPage();
    const errors: string[] = [];
    for (const p of [owner, tv])
      p.on("pageerror", (error) => errors.push(error.message));
    await owner.goto(origin(base + 2));
    await expect(
      owner.getByRole("heading", { name: "Películas recibidas" }),
    ).toBeVisible();
    await expect(owner.getByText("De paseo", { exact: true })).toBeVisible();
    expect((await manager(owner)).candidates).toEqual([]);
    await capture(owner, "arrival");
    await tv.goto(receiver);
    const challenge = tv.locator(".code");
    await expect(challenge).toBeVisible();
    await button(owner, "Vincular una TV").click();
    await owner
      .getByLabel("Código de la TV")
      .fill((await challenge.innerText()).replace(/\D/g, ""));
    await owner.getByLabel("Nombre de la pantalla").fill("Salón familiar");
    await button(owner, "Autorizar pantalla").click();
    await expect(tv.getByText(/Todo listo/)).toBeVisible();
    await button(owner, "Añadir una película recibida").click();
    await button(owner, "Mostrar en Salón familiar").click();
    await expect(button(tv, "Ver juntos")).toBeFocused();
    const firstGrant = (await manager(owner)).screens[0].grants[0].film;
    const firstId = firstGrant.id;
    const available = owner
      .locator(".arrival")
      .filter({ hasText: "De paseo" })
      .locator("time");
    await expect(available).toHaveAttribute(
      "datetime",
      new Date(firstGrant.expires).toISOString(),
    );
    await expect(available).toHaveText(/\d\d:\d\d/);
    const media = receiver + "/watch/" + firstId + "/film.mp4";
    expect((await request.get(media)).status()).toBe(404);
    await tv.keyboard.press("Enter");
    await picture(tv);
    await tv.keyboard.press("Enter");
    await tv.locator("video").evaluate((v: HTMLVideoElement) => {
      v.currentTime = 6;
    });
    await tv.keyboard.press("ArrowUp");
    await expect(tv.locator(".subtitles")).toHaveText("See you by the river.");
    await expect
      .poll(
        async () => (await manager(owner)).screens[0].grants[0].film.position,
      )
      .toBe(180);
    await stop(destination);
    await rename(usb, join(dir, "Unplugged"));
    destination = startHouse();
    await ready(destination, "Ver en la TV");
    await owner.reload();
    await expect(owner.getByRole("alert")).toContainText("desconectada");
    await tv.reload();
    await expect(button(tv, "Continuar")).toBeFocused();
    await tv.keyboard.press("Enter");
    await picture(tv);
    await tv.keyboard.press("Enter");
    expect(
      await tv
        .locator("video")
        .evaluate((v: HTMLVideoElement) => v.currentTime),
    ).toBeCloseTo(6, 0);
    await tv.keyboard.press("Escape");
    await rename(join(dir, "Unplugged"), usb);
    const arrived = join(usb, "Otra carpeta");
    await cp(second, arrived, { recursive: true });
    const arrival = owner.locator(".arrival").filter({ hasText: "Atardecer" });
    const duration = owner.getByLabel("Duración al añadir una película");
    await duration.selectOption("1");
    await expect(available).toHaveAttribute(
      "datetime",
      new Date(firstGrant.expires).toISOString(),
    );
    await arrival
      .getByRole("button", { name: "Mostrar en Salón familiar" })
      .click();
    await expect(button(tv, "Películas (2)")).toBeVisible();
    const grants = (await manager(owner)).screens[0].grants;
    expect(
      grants.find((g) => g.film.id === firstId)!.film.position,
    ).toBeGreaterThanOrEqual(180);
    const other = grants.find((g) => g.film.id !== firstId)!.film;
    await expect(arrival.locator("time")).toHaveAttribute(
      "datetime",
      new Date(other.expires).toISOString(),
    );
    await expect(available).toHaveAttribute(
      "datetime",
      new Date(firstGrant.expires).toISOString(),
    );
    expect(firstGrant.expires - other.expires).toBeGreaterThan(5 * 86400_000);
    expect(
      (
        await tv.request.get(receiver + "/watch/" + other.id + "/captions.vtt")
      ).status(),
    ).toBe(404);
    await capture(owner, "collection");
    await button(tv, "Películas (2)").click();
    await tv.getByRole("button", { name: /Atardecer/ }).click();
    await button(tv, "Ver juntos").click();
    await picture(tv);
    await button(owner, "Salón familiar").click();
    await owner
      .locator(".grant")
      .filter({ hasText: "Atardecer" })
      .getByRole("button", { name: "Retirar" })
      .click();
    await expect(tv.locator("video")).toHaveCount(0);
    await expect(tv.getByRole("heading", { name: "De paseo" })).toBeVisible();
    expect(
      (
        await tv.request.get(receiver + "/watch/" + other.id + "/film.mp4")
      ).status(),
    ).toBe(404);
    expect((await tv.request.head(media)).status()).toBe(200);
    // Same-length content corruption can pass a quick inventory. A grant hashes
    // every delivered byte against the manifest pinned in the manager.
    const bad = await open(join(arrived, "film.mp4"), "r+");
    await bad.write(Buffer.from("changed"), 0, 7, 33);
    await bad.close();
    await button(owner, "Añadir una película recibida").click();
    await arrival
      .getByRole("button", { name: "Mostrar en Salón familiar" })
      .click();
    await expect(owner.getByRole("alert")).toContainText(
      "No se pudo verificar",
    );
    expect((await manager(owner)).screens[0].grants).toHaveLength(1);
    // Another local manager can change access while the shelf is open.
    // Removing the chosen room must never retarget a user's next click.
    const secondTV = await browser.newPage();
    await secondTV.goto(receiver);
    const nextCode = (await secondTV.locator(".code").innerText()).replace(
      /\D/g,
      "",
    );
    const action = (data: unknown) =>
      request.post(origin(base + 2) + "/manage", {
        headers: { Origin: origin(base + 2) },
        data,
      });
    expect(
      (
        await action({
          action: "approve",
          code: nextCode,
          name: "Otra sala",
          guest: false,
        })
      ).ok(),
    ).toBe(true);
    const selectedScreen = (await manager(owner)).screens.find(
      (s) => s.name === "Salón familiar",
    )!;
    expect(
      (await action({ action: "revoke", screen: selectedScreen.id })).ok(),
    ).toBe(true);
    await expect(owner.getByLabel("Pantalla para ver la película")).toHaveValue(
      "",
    );
    await expect(button(owner, "Mostrar en Otra sala")).toHaveCount(0);
    await expect(secondTV.getByText(/Todo listo/)).toBeVisible();
    expect(existsSync(trap)).toBe(false);
    expect(await readdir(home)).toEqual([".pantallas"]);
    expect(errors).toEqual([]);
  } finally {
    await stop(source);
    await stop(destination);
    for (const media of [usb, join(dir, "Unplugged")])
      await chmod(join(media, "Una carpeta con otro nombre"), 0o700).catch(
        () => {},
      );
    await rm(dir, { recursive: true, force: true });
  }
});
