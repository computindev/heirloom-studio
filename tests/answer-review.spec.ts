import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ownerDestination } from "../src/agent/owner-review";
import { clean } from "../src/arrange";
import { hash } from "../src/server/editorial/bounds";

test("una foto propuesta y una frase elegida en privado llegan juntas a una sola edición", async ({
  page,
}) => {
  const env = JSON.parse(process.env.HS_TEST_ENV!);
  Object.assign(process.env, env);
  const db = await import("../src/server/jobs/db");
  const name = "Escucha-" + randomUUID();
  const dir = join(env.IMPORT_ROOT, name);
  const sql = new DatabaseSync(join(env.WORKSPACE_ROOT, "jobs.sqlite"), {
    timeout: 5000,
  });
  const ff = (...args: string[]) =>
    execFileSync("ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-filter_threads",
      "1",
      ...args,
    ]);
  mkdirSync(dir);
  try {
    ff(
      "-f",
      "lavfi",
      "-i",
      "color=teal:s=320x180:r=30:d=7",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=455:d=7",
      "-c:a",
      "pcm_s16le",
      "-threads",
      "1",
      join(dir, "01.mov"),
    );
    for (const color of ["yellow", "blue"])
      ff(
        "-f",
        "lavfi",
        "-i",
        "color=c=" + color + ":s=320x180",
        "-frames:v",
        "1",
        "-threads",
        "1",
        join(dir, color + ".png"),
      );
    const { projectId } = db.command({
      action: "create",
      commandId: randomUUID(),
      name,
      folderId: hash(name),
      musicId: "walzer-tender",
      photos: true,
      mode: "manual",
      targetFrames: 180,
    });
    const read = () => db.get(projectId);
    async function ready(revision: number) {
      await expect
        .poll(
          () => {
            const p = read();
            if (p.run.status === "failed") throw Error(p.run.error);
            return p.run.status === "succeeded" && p.output?.revision;
          },
          { timeout: 60000 },
        )
        .toBe(revision);
      return read();
    }
    const first = await ready(1);
    const p = first.catalog!;
    const source = p.clips.find((c) => !c.photo)!;
    const photos = p.clips.filter((c) => c.photo);
    const words = [
      { inFrame: 17, outFrame: 42, text: "Vuelve." },
      { inFrame: 103, outFrame: 131, text: "Aquí estoy." },
    ];
    Object.assign(source, {
      voice: words.map(({ inFrame, outFrame }) => ({ inFrame, outFrame })),
      transcript: words,
    });
    first.edl = { ...first.edl!, catalogHash: hash(p) };
    sql
      .prepare("UPDATE projects SET data=? WHERE id=?")
      .run(JSON.stringify(first), projectId);
    const recording = {
      clipId: source.clipId,
      keepOriginalAudio: true,
      muteMusic: true,
    };
    const acts = [
      [{ ...recording, inFrame: 10, outFrame: 160 }],
      [{ ...recording, inFrame: 160, outFrame: 184 }],
      [
        {
          clipId: photos[0].clipId,
          inFrame: 0,
          outFrame: 60,
          keepOriginalAudio: false,
        },
      ],
    ];
    db.command({
      action: "save",
      projectId,
      expectedRevision: 1,
      commandId: randomUUID(),
      draft: { acts },
    });
    const saved = await ready(2);
    const prior = readFileSync(db.artifact(saved, saved.output!.id));
    const review = page.getByRole("region", { name: "Propuesta pendiente" });
    const accept = review.getByRole("button", { name: "Proteger y exportar" });
    const answers = review.getByRole("radio");
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/projects/" + projectId + "/director");
    await page.getByRole("button", { name: "Hablar con el director" }).click();
    const chat = page.getByRole("dialog", { name });
    const message = chat.getByLabel("Mensaje para el director");
    await message.fill(
      "Pon la foto c" + (p.clips.indexOf(photos[1]) + 1) + " en la toma 1",
    );
    await message.press("Enter");
    await chat
      .getByRole("button", { name: "Elegir la respuesta al revisar" })
      .click({ timeout: 12000 });
    await expect(
      review.getByRole("heading", { name: "Propuesta pendiente" }),
    ).toBeFocused();
    await expect(answers).toHaveCount(2);
    const photo = review.getByRole("img", {
      name: "Foto propuesta c" + (p.clips.indexOf(photos[1]) + 1),
    });
    await expect(photo).toBeVisible();
    await expect
      .poll(() => photo.evaluate((e) => (e as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    await expect(review.getByText(/Toma 1 · La foto cubre/)).toBeVisible();
    await expect(accept).toBeDisabled();
    await expect(
      review.getByRole("button", { name: "Aceptar y exportar" }),
    ).toHaveCount(0);
    expect(read().proposalReviewAnswerFor).toBe(saved.edl!.acts[0][0].cutId);
    const obsolete = ownerDestination(read(), "pending_proposal")!;
    await answers.first().check();
    await expect(accept).toBeEnabled();
    await review
      .getByRole("button", { name: "Descartar", exact: true })
      .click();
    await expect(review).toHaveCount(0);
    expect(read().edl).toEqual(saved.edl);
    const candidate = clean(saved.edl!).map((act, i) =>
      act.map((shot, j) =>
        i === 0 && j === 0
          ? { ...shot, cutawayPhotoId: photos[1].clipId }
          : shot,
      ),
    );
    const requestReview = () =>
      db.agentCommand({
        action: "propose",
        projectId,
        commandId: randomUUID(),
        expectedRevision: saved.revision,
        expectedCatalogHash: saved.edl!.catalogHash,
        reviewAnswerFor: saved.edl!.acts[0][0].cutId,
        draft: { acts: candidate },
      });
    const original = read();
    const changeIndex = (value: typeof original) =>
      sql
        .prepare("UPDATE projects SET data=? WHERE id=?")
        .run(JSON.stringify(value), projectId);
    changeIndex({
      ...original,
      indexErrors: { [source.clipId]: "Sin voces verificadas" },
    });
    requestReview();
    await page.goto(ownerDestination(read(), "pending_proposal")!.href);
    await expect(
      review.getByText(/No hay una respuesta completa/),
    ).toBeVisible();
    await expect(answers).toHaveCount(0);
    await expect(accept).toHaveCount(0);
    await review
      .getByRole("button", { name: "Descartar", exact: true })
      .click();
    await expect(review).toHaveCount(0);
    changeIndex(original);
    requestReview();
    const current = ownerDestination(read(), "pending_proposal")!;
    await page.goto(obsolete.href);
    await expect(
      page.getByText("Esta revisión ya no está disponible"),
    ).toBeVisible();
    await expect(review).toHaveCount(0);
    await page.goto(current.href);
    await expect(accept).toBeDisabled();
    await expect(review.locator(".answerPreview video")).toHaveCount(0);
    await answers.first().check();
    const context = review.getByLabel(
      "Incluir el contexto audible antes y después",
    );
    await context.check();
    await expect(accept).toBeDisabled();
    const requested = page.waitForResponse(
      (r) => new URL(r.url()).searchParams.get("moment") === source.clipId,
    );
    await review
      .getByRole("button", { name: /^Oír original/ })
      .nth(1)
      .click();
    const excerpt = review.locator(".answerPreview video");
    await expect(excerpt).toHaveJSProperty("paused", false);
    const range = new URL((await requested).url()).searchParams;
    expect([range.get("from"), range.get("to")]).toEqual(["73", "158"]);
    await expect(accept).toBeDisabled();
    await answers.nth(1).check();
    await expect(accept).toBeEnabled();
    await review.getByText("Comparar cortes y sonido").click();
    await expect(excerpt).toHaveCount(0);
    await review.getByRole("button", { name: "Versión guardada" }).click();
    await expect(accept).toBeDisabled();
    await review
      .getByRole("button", { name: "Propuesta", exact: true })
      .click();
    await expect(accept).toBeEnabled();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(375);
    await accept.click();
    await expect(page).toHaveURL(new RegExp("/projects/" + projectId + "$"));
    const final = await ready(3);
    expect(final.edl!.keptMoment).toMatchObject({
      clipId: source.clipId,
      inFrame: 73,
      outFrame: 158,
      answer: { inFrame: 103, outFrame: 131 },
    });
    expect(clean(final.edl!)).toEqual(candidate);
    expect(final.output?.receipt?.final.passed).toBe(true);
    expect(readFileSync(db.artifact(final, saved.output!.id))).toEqual(prior);
    expect(final.proposalReviewAnswerFor).toBeUndefined();
    expect(final.proposalId).toBeUndefined();
  } finally {
    sql.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
