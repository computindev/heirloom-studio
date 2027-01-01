import { afterAll } from "vitest";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Static imports (including the picture cache) can open Studio before
// a test gets to choose a library. Each Vitest file owns its defaults.
const dir = mkdtempSync(join(tmpdir(), "heirloom-test-library-"));
process.env.WORKSPACE_ROOT = join(dir, "workspace");
process.env.IMPORT_ROOT = join(dir, "imports");
process.env.HEIRLOOM_BACKUP_ROOT = join(dir, "backups");
mkdirSync(process.env.HEIRLOOM_BACKUP_ROOT);

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});
