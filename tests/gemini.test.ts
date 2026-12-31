import { geminiSetting } from "../src/server/google/credentials";
import { test, expect, vi } from "vitest";
import { fixture, tenClips } from "./fixtures";
import { dirname } from "node:path";
import { rmSync } from "node:fs";

// Explicit, billable opt-in. Use only generated material, never the library.
test.skipIf(process.env.HS_ALLOW_LIVE_GEMINI !== "true")(
  "Gemini en vivo con diez vídeos sintéticos",
  async () => {
    if (!geminiSetting().value)
      throw Error("Configura Gemini en Conexiones o en el entorno.");
    const env = fixture();
    vi.stubEnv("IMPORT_ROOT", env.IMPORT_ROOT);
    vi.stubEnv("WORKSPACE_ROOT", env.WORKSPACE_ROOT);
    vi.stubEnv("RENDER_ENGINE", "ffmpeg");
    try {
      tenClips(env);
      const { claim, command, sources, get } =
        await import("../src/server/jobs/db");
      const { processJob } = await import("../src/server/effect/pipeline/run");
      const { folders, music } = sources();
      const { projectId } = command({
        action: "create",
        commandId: "live",
        mode: "automatic",
        consent: true,
        name: "Sintético",
        folderId: folders.find((x) => x.label === "Viaje")!.id,
        musicId: music[0].id,
        targetFrames: 300,
      });
      await processJob(claim()!);
      const p = get(projectId);
      expect(p.run.status, p.run.error).toBe("succeeded");
      expect(p.catalog?.clips).toHaveLength(10);
      expect(p.qa?.final?.passed).toBe(true);
      expect(p.usage?.filter((x) => x.stage === "director")).toHaveLength(1);
      const cut = p.edl!.acts.flat().find((x) => x.outFrame - x.inFrame > 15)!;
      command({
        action: "edit",
        commandId: "live-edit",
        projectId,
        expectedRevision: 1,
        cutId: cut.cutId,
        change: { op: "shorten", frames: 1 },
      });
      await processJob(claim()!);
      const next = get(projectId);
      expect(next.usage).toEqual(p.usage);
      expect(next.output).toMatchObject({ revision: 2, frames: 299 });
      expect(next.qa?.final?.passed).toBe(true);
    } finally {
      vi.unstubAllEnvs();
      rmSync(dirname(env.WORKSPACE_ROOT), { recursive: true, force: true });
    }
  },
  1200000,
);
