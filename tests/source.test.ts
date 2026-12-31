import { test, expect, vi } from "vitest";
import { fixture } from "./fixtures";
import { dirname, join } from "node:path";
import { rmSync, renameSync, writeFileSync } from "node:fs";

test("la revisión conserva su música y se exporta aunque se retire la carpeta original", async () => {
  const env = fixture();
  vi.stubEnv("WORKSPACE_ROOT", env.WORKSPACE_ROOT);
  vi.stubEnv("IMPORT_ROOT", env.IMPORT_ROOT);
  try {
    const { command, claim, sources, get, artifact } =
      await import("../src/server/jobs/db");
    const { processJob } = await import("../src/server/effect/pipeline/run");
    const { folders, music } = sources();
    const { projectId } = command({
      action: "create",
      commandId: "first",
      name: "El parque",
      folderId: folders[0].id,
      musicId: music[0].id,
      targetFrames: 90,
    });
    async function run() {
      await processJob(claim(projectId)!);
      return get(projectId);
    }
    const first = await run();
    expect(first.run.status, first.run.error).toBe("succeeded");
    const base = { projectId, expectedRevision: 1 };
    const path = join(env.IMPORT_ROOT, music[0].label);
    writeFileSync(path, "otra pista distinta");
    renameSync(
      join(env.IMPORT_ROOT, "Prueba"),
      join(env.IMPORT_ROOT, "Archivado"),
    );
    command({ ...base, action: "qa", commandId: "check" });
    const checked = await run();
    expect(checked.run.status, checked.run.error).toBe("succeeded");
    expect(checked.grid).toEqual(first.grid);
    expect(checked.edl).toEqual(first.edl);
    expect(checked.output).toEqual(first.output);
    command({ ...base, action: "render", commandId: "export" });
    const rendered = await run();
    expect(rendered.run.status, rendered.run.error).toBe("succeeded");
    expect(rendered.output?.id).toBe(first.output!.id);
    expect(rendered.output?.receipt?.final.sha256).toBe(
      first.output!.receipt!.final.sha256,
    );
    rmSync(artifact(first, first.grid!.musicHash));
    command({ ...base, action: "render", commandId: "broken" });
    const failed = await run();
    expect(failed.run.error).toMatch(/pista guardada cambió/);
    expect(failed.output).toEqual(rendered.output);
  } finally {
    vi.unstubAllEnvs();
    rmSync(dirname(env.WORKSPACE_ROOT), { recursive: true, force: true });
  }
}, 120000);
