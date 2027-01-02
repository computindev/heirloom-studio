import { test, expect } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { clean } from "../src/arrange";
import { compile } from "../src/server/editorial/bounds";
import { captionProject } from "./caption-project";

test("follow an agent handoff, then revisit it after a separate owner decision", async ({
  page,
  baseURL,
}) => {
  const env = JSON.parse(process.env.HS_TEST_ENV!);
  const p = captionProject([
    { inFrame: 40, outFrame: 94, text: "Palabras de prueba" },
  ]);
  p.id = randomUUID();
  p.catalog = { ...p.catalog!, projectId: p.id };
  p.musicFrames = 240;
  const acts = clean(p.edl!).map((act) =>
    act.map((shot) => ({ ...shot, keepOriginalAudio: false })),
  );
  p.edl = compile({ acts }, p.catalog, p.revision);
  const root = join(env.WORKSPACE_ROOT, p.id);
  mkdirSync(root, { recursive: true });
  const db = new DatabaseSync(join(env.WORKSPACE_ROOT, "jobs.sqlite"));
  db.exec("PRAGMA busy_timeout=5000");
  db.prepare("INSERT INTO projects(id,data) VALUES(?,?)").run(
    p.id,
    JSON.stringify(p),
  );
  const saved = () =>
    db.prepare("SELECT data FROM projects WHERE id=?").get(p.id)!.data;
  const propose = (draft: typeof acts) => {
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", "scripts/agent.ts", "command", "--propose-only"],
      {
        env: {
          ...env,
          PATH: process.env.PATH,
          HOME: dirname(env.WORKSPACE_ROOT),
          DOTENV_CONFIG_PATH: join(env.WORKSPACE_ROOT, "empty.env"),
        },
        input: JSON.stringify({
          action: "propose",
          commandId: randomUUID(),
          projectId: p.id,
          expectedRevision: p.revision,
          expectedCatalogHash: p.edl!.catalogHash,
          draft: { acts: draft },
        }),
        encoding: "utf8",
      },
    );
    return JSON.parse(result.stdout);
  };
  const remote: string[] = [];
  await page.route("**/*", (route) => {
    const origin = new URL(route.request().url()).origin;
    if (origin === new URL(baseURL!).origin || origin === "null")
      return route.continue();
    remote.push(origin);
    return route.abort();
  });
  await page.addInitScript(() => {
    document.addEventListener(
      "play",
      () => (document.documentElement.dataset.played = "true"),
      true,
    );
  });
  try {
    const before = saved();
    const blocked = structuredClone(acts);
    blocked[1][0].keepOriginalAudio = true;
    const failure = propose(blocked);
    expect(failure.error.code).toBe("rejected");
    const edit = failure.recovery.ownerReview.href;
    await page.goto(edit);
    await expect(
      page.getByRole("heading", { name: "Revisar el montaje guardado" }),
    ).toBeFocused();
    await expect(
      page.getByRole("button", { name: "Reproducir montaje" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Aceptar y exportar" }),
    ).toHaveCount(0);
    await expect(page.locator("html")).not.toHaveAttribute(
      "data-played",
      "true",
    );
    expect(saved()).toBe(before);

    const shortened = structuredClone(acts);
    shortened[0][0].outFrame -= 3;
    expect(propose(shortened).ok).toBe(true);
    const pending = saved();
    const conflict = propose(shortened);
    expect(conflict.error.code).toBe("pending_proposal");
    const proposal = conflict.recovery.ownerReview.href;
    await page.goto(proposal);
    await expect(
      page.getByRole("heading", { name: "Propuesta pendiente" }),
    ).toBeFocused();
    await expect(
      page.getByRole("table", { name: "Comparación de versiones" }),
    ).toBeVisible();
    await expect(page.locator("html")).not.toHaveAttribute(
      "data-played",
      "true",
    );
    expect(saved()).toBe(pending);

    const expired = page.getByRole("heading", {
      name: "Esta revisión ya no está disponible",
    });
    await page.goto(edit);
    await expect(expired).toBeVisible({ timeout: 6000 });
    await expect(page.getByRole("button")).toHaveCount(0);
    expect(saved()).toBe(pending);
    await page.goto(proposal);
    await page.getByRole("button", { name: "Descartar", exact: true }).click();
    await expect(expired).toBeVisible({ timeout: 6000 });
    const discarded = saved();
    expect(JSON.parse(String(discarded))).toMatchObject({
      revision: p.revision,
      edl: p.edl,
      output: p.output,
    });
    await page.reload();
    await expect(expired).toBeVisible({ timeout: 6000 });
    expect(saved()).toBe(discarded);

    expect(propose(shortened).ok).toBe(true);
    const replaced = saved();
    await page.goto(proposal);
    await expect(expired).toBeVisible({ timeout: 6000 });
    await expect(page.getByRole("button")).toHaveCount(0);
    const fresh = propose(shortened).recovery.ownerReview.href;
    expect(fresh).not.toBe(proposal);
    await page.goto(
      fresh.replace(`revision=${p.revision}`, `revision=${p.revision - 1}`),
    );
    await expect(expired).toBeVisible({ timeout: 6000 });
    await page.goto(proposal.replace(/&proposal=.*/, ""));
    await expect(expired).toBeVisible({ timeout: 6000 });
    await page.goto(fresh);
    await expect(
      page.getByRole("heading", { name: "Propuesta pendiente" }),
    ).toBeFocused();
    expect(saved()).toBe(replaced);
    expect(remote).toEqual([]);
  } finally {
    db.prepare("DELETE FROM projects WHERE id=?").run(p.id);
    db.close();
    rmSync(root, { recursive: true, force: true });
  }
});
