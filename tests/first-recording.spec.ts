import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { compile, hash } from "../src/server/editorial/bounds";
import { editingDigest, editingFiles } from "../src/server/media/editing-files";
import { mixIdentity } from "../src/server/render/identity";
import { captionProject } from "./caption-project";
import { recoveryKey } from "../src/draft";

test("escuchar la parte que quedaba fuera y probar tres tomas sin reemplazar la película", async ({
  page,
}) => {
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const p = captionProject(null);
  p.id = randomUUID();
  p.run.id = randomUUID();
  p.protectVoices = true;
  p.musicId = "walzer-tender";
  p.targetFrames = p.musicFrames = 90;
  p.grid = {
    musicHash: hash(p.id),
    method: "none",
    confidence: null,
    beats: [],
    onsets: [],
  };
  const clipId = hash(p.id + "clip");
  const c = {
    ...p.catalog!.clips[0],
    clipId,
    sourceHash: hash(clipId),
    frames: 120,
    voice: [{ inFrame: 45, outFrame: 108 }],
    proxyId: clipId + "-2.mp4",
    keyframeIds: [1, 2, 3].map((k) => clipId + "-2-" + k + ".jpg"),
  };
  p.catalog = { ...p.catalog!, clips: [c], projectId: p.id, targetFrames: 90 };
  p.edl = compile(
    {
      acts: [0, 30, 60].map((inFrame) => [
        { clipId, inFrame, outFrame: inFrame + 30, keepOriginalAudio: false },
      ]),
    },
    p.catalog,
    p.revision,
    false,
  );
  const folder = join(root, p.id, "artifacts");
  const path = (name: string) => join(folder, name);
  mkdirSync(folder, { recursive: true });
  const file = (id: string) => readFileSync(path(id));
  const sha = (id: string) =>
    createHash("sha256").update(file(id)).digest("hex");
  const ff = (...args: string[]) =>
    execFileSync("ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-filter_threads",
      "1",
      ...args,
    ]);
  ff(
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=160x90:r=30:d=4",
    "-threads",
    "1",
    path(c.proxyId),
  );
  ff(
    "-f",
    "lavfi",
    "-i",
    "sine=f=410:d=4:r=48000",
    "-ac",
    "2",
    path(clipId + ".wav"),
  );
  copyFileSync(path(c.proxyId), path(clipId + ".mov"));
  for (const id of c.keyframeIds)
    copyFileSync("public/demo/1470071459604-3b5ec3a7fe05.jpg", path(id));
  p.editingDigests = { [clipId]: editingDigest(c, sha) };
  const before = editingFiles(c).map(sha);
  const movie = hash(p.run.id) + ".mp4";
  ff(
    "-i",
    path(c.proxyId),
    "-f",
    "lavfi",
    "-i",
    "sine=f=680:d=3:r=48000",
    "-t",
    "3",
    "-c:v",
    "copy",
    "-ac",
    "2",
    path(movie),
  );
  const final = sha(movie);
  const out = p.output!;
  out.id = movie;
  out.frames = 90;
  out.receipt!.mixId = mixIdentity(p.musicId, p.grid.musicHash, p.edl.acts);
  out.receipt!.final = {
    ...out.receipt!.final,
    frames: 90,
    width: 160,
    height: 90,
    sha256: final,
  };
  const db = new DatabaseSync(join(root, "jobs.sqlite"), { timeout: 5000 });
  const saved = JSON.stringify(p);
  db.prepare("INSERT INTO projects VALUES(?,?)").run(p.id, saved);
  db.prepare("INSERT INTO revisions VALUES(?,?,?)").run(
    p.id,
    p.revision,
    saved,
  );
  db.prepare("INSERT INTO published_films VALUES(?,?,?,?)").run(
    p.id,
    p.revision,
    movie,
    JSON.stringify(out),
  );
  try {
    const draft = () =>
      page.evaluate(
        (k) => JSON.parse(sessionStorage.getItem(k) ?? "null"),
        recoveryKey(p),
      );
    await page.setViewportSize({ width: 320, height: 790 });
    await page.goto("/projects/" + p.id);
    await page
      .getByRole("link", { name: "Revisar el original en Clips" })
      .click();
    const link = page.getByRole("link", {
      name: "Probar el sonido en Montaje",
    });
    await expect(link).toBeVisible({ timeout: 4000 });
    const catalogAddress = page.url();
    await link.press("Enter");
    const panel = page.getByRole("region", {
      name: "Recuperar el sonido original",
    });
    const listen = panel.getByRole("button", { name: "Escuchar la prueba" });
    const tryIt = panel.getByRole("button", { name: "Usar en el borrador" });
    const player = panel.locator("video");
    const undo = page.getByRole("button", { name: "Deshacer", exact: true });
    await expect(listen).toBeFocused();
    await expect(panel).toContainText("3,60 s");
    await expect(panel).toContainText("0,60 s al final");
    await expect(player).toHaveCount(0);
    await expect(tryIt).toHaveCount(0);
    await expect(undo).toBeDisabled();
    expect(await draft()).toBeNull();
    const firstResponse = page.waitForResponse(
      (r) => !!r.headers()["x-heirloom-listen"],
    );
    await listen.press("Enter");
    await expect(tryIt).toBeEnabled({ timeout: 10000 });
    await expect(player).toHaveJSProperty("muted", false);
    expect(
      await player.evaluate((v) => (v as HTMLVideoElement).duration),
    ).toBeCloseTo(3.6, 1);
    await panel.getByRole("button", { name: "Cerrar prueba" }).click();
    await expect(player).toHaveCount(0);
    await expect(undo).toBeDisabled();
    await expect(listen).toBeFocused();
    // Hold the real, verified reply through a cancel and through a newer
    // playback gesture. Neither may start the microphone or move focus.
    const endpoint = (await firstResponse).url();
    for (const cancel of [true, false]) {
      let release!: () => void, prepared!: () => void, finished!: () => void;
      const waiting = new Promise<void>((r) => (release = r));
      const sent = new Promise<void>((r) => (prepared = r));
      const settled = new Promise<void>((r) => (finished = r));
      await page.route(
        endpoint,
        async (route) => {
          const reply = await route.fetch();
          expect(reply.ok()).toBe(true);
          prepared();
          await waiting;
          try {
            await route.fulfill({ response: reply });
          } finally {
            finished();
          }
        },
        { times: 1 },
      );
      await listen.press("Enter");
      await sent;
      const cancelBtn = panel.getByRole("button", { name: "Cancelar" });
      if (cancel) await cancelBtn.press("Enter");
      else
        await page
          .getByRole("button", { name: "Reproducir montaje", exact: true })
          .click();
      release();
      await settled;
      await expect(listen).toBeEnabled({ timeout: 2500 });
      await expect(player).toHaveCount(0);
      if (cancel) await expect(listen).toBeFocused({ timeout: 1500 });
      else {
        const pause = page.getByRole("button", {
          name: "Pausar montaje",
          exact: true,
        });
        await expect(pause).toBeFocused({ timeout: 1500 });
        await pause.click();
      }
    }
    await listen.click();
    await expect(tryIt).toBeEnabled();
    // Reject an altered recording even if the project and file name stayed put.
    const mic = clipId + ".wav",
      wav = file(mic);
    writeFileSync(path(mic), Buffer.concat([wav, Buffer.of(0)]));
    await tryIt.click();
    await expect(panel.getByRole("alert")).toBeVisible();
    await expect(player).toHaveCount(0);
    await expect(undo).toBeDisabled();
    expect(await draft()).toBeNull();
    writeFileSync(path(mic), wav);
    await listen.click();
    await expect(tryIt).toBeEnabled();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
    await tryIt.click();
    await expect(undo).toBeEnabled();
    await expect(player).toHaveCount(0);
    await expect.poll(async () => (await draft())?.durationFrames).toBe(108);
    const after = await draft();
    expect(after.acts.flat()).toEqual(
      [0, 30, 60].map((inFrame, i) => ({
        clipId,
        inFrame,
        outFrame: i === 2 ? 108 : inFrame + 30,
        keepOriginalAudio: true,
        muteMusic: true,
      })),
    );
    await undo.click();
    await expect.poll(draft).toBe(null);
    await page.getByRole("button", { name: "Rehacer", exact: true }).click();
    await expect.poll(draft).toEqual(after);
    await page.reload();
    await expect(page.getByText("Quedó un montaje sin exportar")).toBeVisible();
    await expect(listen).toHaveCount(0);
    expect(await draft()).toEqual(after);
    await page.goto(catalogAddress);
    await expect(
      page.getByRole("link", { name: "Volver a mi borrador" }),
    ).toBeVisible({ timeout: 3000 });
    await expect(link).toHaveCount(0);
    expect(await draft()).toEqual(after);
    expect(sha(movie)).toBe(final);
    expect(editingFiles(c).map(sha)).toEqual(before);
    expect(
      db.prepare("SELECT data FROM projects WHERE id=?").get(p.id)!.data,
    ).toBe(saved);
  } finally {
    for (const table of ["revisions", "published_films"])
      db.prepare("DELETE FROM " + table + " WHERE project=?").run(p.id);
    db.prepare("DELETE FROM projects WHERE id=?").run(p.id);
    db.close();
    rmSync(join(root, p.id), { force: true, recursive: true });
  }
});
