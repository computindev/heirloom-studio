import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { discoverStories } from "../src/server/editorial/discovery";
import { captionProject } from "./caption-project";

test("revisar en Clips el salto de una historia sin micrófono, sin autorizarlo ni editar", async ({
  page,
}) => {
  const { WORKSPACE_ROOT, IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const p = captionProject(
    [
      {
        inFrame: 120,
        outFrame: 145,
        text: "Palabras de prueba",
        omissionBefore: true,
      },
    ],
    {
      frames: 240,
      proxyId: "b.mp4",
      keyframeIds: ["c.jpg", "c.jpg", "c.jpg"],
      voice: [
        { inFrame: 8, outFrame: 28 },
        { inFrame: 112, outFrame: 145 },
      ],
      reservedVoice: [{ inFrame: 100, outFrame: 111, bounded: true }],
    },
  );
  p.id = randomUUID();
  p.discover = p.protectVoices = true;
  p.musicId = "walzer-tender";
  p.grid = {
    method: "none",
    beats: [],
    onsets: [],
    confidence: null,
    musicHash: "song",
  };
  p.catalog = { ...p.catalog!, projectId: p.id, clips: [p.catalog!.clips[0]] };
  p.stories = discoverStories(p.catalog, p.grid, p.revision, true);
  expect(p.stories).toHaveLength(1);
  expect(p.stories[0].edl.acts.flat().every((c) => !c.keepOriginalAudio)).toBe(
    true,
  );
  const story = p.stories[0];
  const published = p.output;
  delete p.edl;
  delete p.output;
  const artifacts = join(WORKSPACE_ROOT, p.id, "artifacts");
  mkdirSync(artifacts, { recursive: true });
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-stream_loop",
    "1",
    "-i",
    join(IMPORT_ROOT, "Prueba", "B.mp4"),
    "-t",
    "8",
    "-vf",
    "fps=30",
    "-threads",
    "1",
    // Repeating an AAC file also repeats encoder padding. Rebuild the
    // sample clock at the join as a real Studio import does, or FFmpeg 6
    // refuses to mux an excerpt straddling the four-second boundary.
    "-af",
    "aresample=48000,asetpts=N/SR/TB",
    "-c:a",
    "aac",
    join(artifacts, "b.mp4"),
  ]);
  copyFileSync(
    "public/demo/1470071459604-3b5ec3a7fe05.jpg",
    join(artifacts, "c.jpg"),
  );
  const db = new DatabaseSync(join(WORKSPACE_ROOT, "jobs.sqlite"));
  db.exec(
    "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,data TEXT)",
  );
  const saved = JSON.stringify(p);
  db.prepare("INSERT INTO projects(id,data) VALUES(?,?)").run(p.id, saved);
  try {
    const moments: URL[] = [];
    const outside: string[] = [];
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.has("moment")) moments.push(url);
      if (
        url.protocol.startsWith("http") &&
        !["127.0.0.1", "localhost"].includes(url.hostname)
      ) {
        outside.push(url.origin);
        return route.abort();
      }
      return route.continue();
    });
    await page.setViewportSize({ width: 320, height: 760 });
    await page.goto("/projects/" + p.id);
    const picker = page.getByRole("region", { name: "Historias del álbum" });
    await expect(picker).toContainText("La transcripción tiene un salto", {
      timeout: 4000,
    });
    const review = picker.getByRole("link", {
      name: "Revisar el original en Clips",
    });
    await expect(review).toBeVisible();
    await expect(picker).toContainText("1 tramo continuo de vídeo");
    await expect(picker).toContainText("Prueba local · 1/1", { timeout: 1500 });
    await expect(picker).not.toContainText("Palabras de prueba");
    await test.info().attach("historia", {
      body: await picker.screenshot(),
      contentType: "image/png",
    });
    await review.focus();
    await page.keyboard.press("Enter");
    const section = page.getByRole("region", { name: "Revisar el original" });
    const play = section.getByRole("button", { name: /Escuchar el clip 1/ });
    await expect(play).toBeFocused();
    const fromStory = page.url();
    expect(new URL(fromStory).searchParams.get("origen")).toContain(story.id);
    await test.info().attach("escucha-en-clips", {
      body: await section.screenshot(),
      contentType: "image/png",
    });
    await expect(section).toContainText("4,00 s");
    await expect(section).not.toContainText("Palabras de prueba");
    expect(moments).toHaveLength(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("audio reservado o delicado");
    const approve = dialog.getByRole("button", {
      name: "Reproducir con audio",
    });
    await expect(approve).toBeEnabled();
    expect(moments.every((url) => url.searchParams.get("still") === "1")).toBe(
      true,
    );
    await approve.click();
    const player = dialog.locator("video");
    await expect(player).toHaveAttribute("src", /^blob:/, { timeout: 10000 });
    await expect(player).toHaveJSProperty("muted", false);
    await expect(dialog).not.toContainText("Palabras de prueba");
    await expect(dialog.getByRole("status")).toContainText(
      "Fin del momento · 2,00 s – 6,00 s",
    );
    expect(
      await player.evaluate((v: HTMLVideoElement) => v.duration),
    ).toBeCloseTo(4, 1);
    await page.keyboard.press("Escape");
    await expect(play).toBeFocused();
    const playback = moments.filter((url) => url.searchParams.has("reviewed"));
    expect(playback).toHaveLength(1);
    expect(playback[0].searchParams.get("from")).toBe("60");
    expect(playback[0].searchParams.get("to")).toBe("180");
    await play.press("Enter");
    await expect(approve).toBeEnabled();
    await page.keyboard.press("Escape");
    const other = section.getByRole("button", {
      name: "Escuchar antes del salto",
    });
    await expect(other).toBeVisible({ timeout: 3000 });
    const count = moments.length;
    await other.focus();
    expect(moments).toHaveLength(count);
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("status")).toContainText("Fin del momento", {
      timeout: 10000,
    });
    await expect(approve).toHaveCount(0);
    expect(moments.at(-1)?.searchParams.get("from")).toBe("0");
    expect(moments.at(-1)?.searchParams.get("to")).toBe("55");
    await page.keyboard.press("Escape");
    await expect(other).toBeFocused();
    expect(outside).toEqual([]);
    const row = () =>
      db.prepare("SELECT data FROM projects WHERE id=?").get(p.id)?.data;
    expect(row()).toBe(saved);

    // A first published edition has no remaining story options.
    p.edl = story.edl;
    p.output = published;
    p.chosenStory = story.kind;
    delete p.stories;
    const publishedRow = JSON.stringify(p);
    db.prepare("UPDATE projects SET data=? WHERE id=?").run(publishedRow, p.id);
    await page.goto("/projects/" + p.id);
    await expect(
      page.getByRole("heading", { name: "Listo", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("link", { name: "Revisar el original en Clips" })
      .click();
    await expect(play).toBeFocused();
    await expect(
      page.getByRole("link", { name: "Volver al resumen" }),
    ).toBeVisible();
    const fromPublication = page.url();
    // A proposal hides this review. Discarding it in the other tab must
    // never bring a playing excerpt back without another deliberate press.
    await other.click();
    await expect(dialog.locator("video")).toHaveAttribute("src", /^blob:/, {
      timeout: 10000,
    });
    const replace = db.prepare("UPDATE projects SET data=? WHERE id=?");
    const refresh = () =>
      page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    replace.run(
      JSON.stringify({
        ...p,
        proposal: p.edl,
        proposalId: randomUUID(),
        updated: 1,
      }),
      p.id,
    );
    await refresh();
    await expect(section).toContainText(
      "Este fragmento ya no está disponible",
      { timeout: 10000 },
    );
    await expect(dialog).toHaveCount(0);
    replace.run(publishedRow, p.id);
    await refresh();
    await expect(play).toBeVisible({ timeout: 10000 });
    await expect(dialog).toHaveCount(0);
    expect(fromPublication).not.toBe(fromStory);
    await page.goto(fromStory);
    await expect(section).toContainText("Este fragmento ya no está disponible");
    await expect(play).toHaveCount(0);
    db.prepare("UPDATE projects SET data=? WHERE id=?").run(
      JSON.stringify({ ...p, run: { ...p.run, id: "new" } }),
      p.id,
    );
    await page.goto(fromPublication);
    await expect(section).toContainText("Este fragmento ya no está disponible");
    await expect(play).toHaveCount(0);
    db.prepare("UPDATE projects SET data=? WHERE id=?").run(publishedRow, p.id);
    await page.goto("/projects/" + p.id + "/catalog?voz=99");
    await expect(section).toContainText("Este fragmento ya no está disponible");
    await expect(play).toHaveCount(0);
    await page.getByRole("link", { name: "Ver todos los clips" }).click();
    await expect(
      page.getByRole("search", { name: "Buscar momentos en los clips" }),
    ).toBeVisible();
    expect(
      moments.filter((url) => !url.searchParams.has("still")),
    ).toHaveLength(3);
    expect(row()).toBe(publishedRow);
  } finally {
    db.prepare("DELETE FROM projects WHERE id=?").run(p.id);
    db.close();
  }
});
