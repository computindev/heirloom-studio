import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createScratch } from "../src/server/jobs/scratch";

const [action, root, project] = process.argv.slice(2);
if (action === "restore") {
  process.env.WORKSPACE_ROOT = root;
  process.env.IMPORT_ROOT = join(root, "imports");
  const { restore } = await import("../src/server/jobs/db");
  restore();
} else {
  const db = new DatabaseSync(join(root, "jobs.sqlite"));
  const job = createScratch(db, root, project);
  writeFileSync(join(job.path, "partial.mov"), "partial");
  process.send!(job.path);
  setInterval(() => {}, 1000);
}
