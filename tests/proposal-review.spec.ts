import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { captionProject } from "./caption-project";

test("a family can audit a long pending edit on a phone without changing the saved version", async ({
  page,
}) => {
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const p = captionProject(null, {
    clipId: "voice",
    sourceHash: "a".repeat(64),
    frames: 180,
    description: "Grabación del jardín",
    proxyId: "a".repeat(64) + ".mp4",
  });
  p.id = randomUUID();
  p.name = "El jardín de casa";
  p.output = undefined;
  const source = p.catalog!.clips[0];
  p.catalog = { ...p.catalog!, projectId: p.id, clips: [source] };
  function acts(proposed: boolean) {
    return [0, 1, 2].map((i) => {
      const cut = (j: number) => ({
        clipId: "voice",
        inFrame: proposed ? 12 : 6,
        outFrame: 96,
        keepOriginalAudio: !proposed || j === 1,
        muteMusic: proposed && j === 1,
        locked: true,
        cutId: i + "-" + j,
      });
      return [
        cut(0),
        ...Array.from({ length: 12 }, (_, j) => cut(j + 1)),
      ] as const;
    });
  }
  p.edl = { ...p.edl!, acts: acts(false), durationFrames: 3510 };
  p.proposal = {
    ...p.edl,
    revision: p.revision + 1,
    acts: acts(true),
    durationFrames: 3276,
  };
  p.proposalId = randomUUID();
  p.proposalSource = "agent";
  p.proposalFinish = {
    color: "natural",
    dissolve: false,
    title: "Las tardes en casa",
    credit: "",
  };
  const dir = join(root, p.id, "artifacts");
  mkdirSync(dir, { recursive: true });
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=160x90:r=30:d=6",
    "-f",
    "lavfi",
    "-i",
    "sine=f=300:d=6",
    "-threads",
    "1",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    join(dir, source.proxyId),
  ]);
  const db = new DatabaseSync(join(root, "jobs.sqlite"));
  db.exec(
    "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,data TEXT)",
  );
  db.prepare("INSERT INTO projects (id,data) VALUES (?,?)").run(
    p.id,
    JSON.stringify(p),
  );
  const saved = () =>
    db.prepare("SELECT data FROM projects WHERE id=?").get(p.id)!.data;
  const initial = saved();
  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/projects/" + p.id + "/director");
    const review = page.getByRole("region", { name: "Propuesta pendiente" });
    await expect(review).toBeVisible({ timeout: 8000 });
    const totals = review.getByRole("table", {
      name: "Comparación de versiones",
    });
    await expect(
      totals.getByRole("row", { name: /Sonido original/ }),
    ).toContainText("39 tomas");
    await expect(
      totals.getByRole("row", { name: /Sonido original/ }),
    ).toContainText("3 tomas");
    await expect(review.getByText(/una sola grabación/)).toBeVisible();
    await expect(
      review.getByText("Las tardes en casa", { exact: true }),
    ).toBeVisible();
    await expect(review).not.toContainText("1 tramo distinto");
    await expect(
      review.getByText(/1\. Grabación del jardín/).first(),
    ).toBeHidden();
    expect(
      await review.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    const chooser = review.getByLabel("Momento para comparar");
    await chooser.selectOption("removedAudio");
    const jump = review.getByRole("button", { name: "Ir al momento" });
    await jump.focus();
    await page.keyboard.press("Enter");
    const compare = review.getByRole("region", {
      name: "Comparación de montaje",
    });
    await expect(compare.getByLabel("Posición del montaje")).toHaveValue("0");
    await expect(
      compare.getByRole("button", { name: "Versión guardada" }),
    ).toHaveAttribute("aria-pressed", "true");
    const accept = review.getByRole("button", { name: "Aceptar y exportar" });
    await expect(accept).toBeDisabled();
    await chooser.selectOption("pause");
    await jump.click();
    await expect(compare.getByLabel("Posición del montaje")).toHaveValue("84");
    await expect(accept).toBeEnabled();
    await expect(compare.locator("video")).toHaveJSProperty("muted", false);
    await review.getByText("Detalle de las tomas por acto").click();
    const act = review.getByText(/Acto 2 · 13 tomas/);
    await act.focus();
    await page.keyboard.press("Enter");
    const shot = review.getByRole("button", { name: "Comparar toma 14" });
    await expect(shot).toBeVisible();
    await expect(shot.locator("..")).toContainText(
      "Entrada 12 f · Salida 96 f",
    );
    await shot.click();
    await expect(compare.getByLabel("Posición del montaje")).toHaveValue(
      "1092",
    );
    await compare.getByRole("button", { name: "Versión guardada" }).click();
    await expect(accept).toBeDisabled();
    await expect(
      review.getByText("Detalle de la versión guardada", { exact: true }),
    ).toBeVisible();
    await review.getByText(/Acto 2 · 13 tomas/).click();
    await expect(shot.locator("..")).toContainText("Entrada 6 f · Salida 96 f");
    await compare
      .getByRole("button", { name: "Propuesta", exact: true })
      .click();
    await expect(accept).toBeEnabled();
    expect(saved()).toBe(initial);
  } finally {
    db.close();
  }
});
