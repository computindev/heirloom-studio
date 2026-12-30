import { test, expect, vi } from "vitest";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
test("una reserva recuperada rechaza al worker anterior y bloquea enlaces externos", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hs-resume-"));
  const source = join(dir, "source");
  vi.stubEnv("WORKSPACE_ROOT", join(dir, "work"));
  vi.stubEnv("IMPORT_ROOT", source);
  mkdirSync(join(source, "folder"), { recursive: true });
  writeFileSync(join(source, "audio.wav"), "fixture");
  const { claim, command, update, inside, sources } =
    await import("../src/server/jobs/db");
  const { folders, music } = sources();
  command({
    action: "create",
    commandId: "create",
    folderId: folders[0].id,
    musicId: music[0].id,
    name: "test",
    targetFrames: 90,
  });
  const first = claim()!;
  const clock = vi.spyOn(Date, "now").mockReturnValue(first.run.lease! + 10);
  try {
    const recovered = claim()!;
    expect(recovered.run.id).toBe(first.run.id);
    expect(recovered.run.attempt).not.toBe(first.run.attempt);
    expect(update(first, "succeeded")).toBe(false);
    expect(update(recovered)).toBe(true);
    const link = join(source, "folder", "linked.mp4");
    symlinkSync(join(source, "audio.wav"), link);
    expect(() => inside(join(source, "folder"), link)).toThrow();
  } finally {
    clock.mockRestore();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
});
