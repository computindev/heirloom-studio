// An owner can restart Studio after a completed chapter was copied but before
// its story became visible. Reclaim only the staged files we can still identify.
// The database is private to the source computer. No filesystem path is read
// from a portable project or supplied by the caller.
import {
  lstatSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  type BigIntStats,
} from "node:fs";
import { join, relative, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Schema as S } from "effect";
import { projectId, sourceFolder } from "./format";

type Roots = { root: string; imports: string };
const Entry = S.Struct({
  area: S.Literals(["work", "imports"]),
  name: S.String,
  signature: S.String,
  folder: S.Boolean,
});
const RecordV1 = S.Struct({
  version: S.Literal(1),
  imports: S.String,
  entries: S.Array(Entry),
});
type Item = typeof Entry.Type;
function identity(file: BigIntStats) {
  const base = [file.dev, file.ino, file.birthtimeNs];
  // Unlinking one name of a hard link updates ctime for the other name.
  if (!file.isDirectory()) base.push(file.size, file.mtimeNs);
  return base.join("/");
}

function destination(roots: Roots, id: string, item: Item) {
  const { area, name } = item;
  const parts = name.split(sep);
  if (parts.some((p) => !p || p === "." || p === "..")) return;
  if (area === "work") {
    if (parts[0] !== id) return;
    return join(roots.root, name);
  }
  if (
    parts[0] !== sourceFolder + " " + id &&
    !(
      parts.length === 1 &&
      name.startsWith(id + "-") &&
      /^[a-f0-9]{64}\.(mp3|wav)$/.test(name.slice(id.length + 1))
    )
  )
    return;
  return join(roots.imports, name);
}
function access<T>(roots: Roots, work: (db: DatabaseSync) => T) {
  const db = new DatabaseSync(join(roots.root, "jobs.sqlite"));
  try {
    db.exec("PRAGMA busy_timeout=5000");
    return work(db);
  } finally {
    db.close();
  }
}
export function rememberRecovery(
  roots: Roots,
  id: string,
  owned: readonly { path: string; file: BigIntStats }[],
) {
  projectId(id);
  const entries = owned.map(({ path, file }) => {
    const area =
      path.startsWith(join(roots.root, id) + sep) ||
      path === join(roots.root, id)
        ? ("work" as const)
        : ("imports" as const);
    const item = {
      area,
      name: relative(area === "work" ? roots.root : roots.imports, path),
      signature: identity(file),
      folder: file.isDirectory(),
    };
    if (destination(roots, id, item) !== path)
      throw Error("Ruta de recuperación no disponible.");
    return item;
  });
  const journal = {
    version: 1,
    imports: identity(lstatSync(roots.imports, { bigint: true })),
    entries,
  };
  access(roots, (db) =>
    db
      .prepare("INSERT INTO recovery_stages VALUES(?,?,?)")
      .run(id, process.pid, JSON.stringify(journal)),
  );
}
export function forgetRecovery(roots: Roots, id: string) {
  access(roots, (db) =>
    db
      .prepare("DELETE FROM recovery_stages WHERE project=? AND pid=?")
      .run(id, process.pid),
  );
}
function stopped(owner: unknown) {
  if (typeof owner !== "number" || !Number.isSafeInteger(owner) || owner <= 0)
    return false;
  try {
    process.kill(owner, 0);
    return false;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ESRCH";
  }
}
export function reclaimRecoveries(roots: Roots) {
  access(roots, (db) => {
    for (const row of db
      .prepare("SELECT project,pid FROM recovery_stages")
      .all()) {
      if (!stopped(row.pid)) continue;
      // Recheck under the same lock used to publish or abandon the recovery.
      db.exec("BEGIN IMMEDIATE");
      try {
        const id = String(row.project);
        projectId(id);
        const pending = db
          .prepare(
            "SELECT data FROM recovery_stages WHERE project=? AND pid=? AND NOT EXISTS(SELECT 1 FROM projects WHERE id=?)",
          )
          .get(id, Number(row.pid), id);
        if (pending) {
          const record = S.decodeUnknownSync(RecordV1)(
            JSON.parse(String(pending.data)),
          );
          if (
            record.imports !==
            identity(lstatSync(roots.imports, { bigint: true }))
          )
            continue;
          const paths = record.entries.map((item) =>
            destination(roots, id, item),
          );
          if (paths.some((path) => !path)) continue;
          for (const [i, item] of record.entries.entries()) {
            const path = paths[i]!;
            const now = lstatSync(path, {
              bigint: true,
              throwIfNoEntry: false,
            });
            if (
              !now ||
              identity(now) !== item.signature ||
              realpathSync(path) !== path
            )
              continue;
            if (item.folder && now.isDirectory()) {
              try {
                rmdirSync(path);
              } catch (e) {
                if (
                  !["ENOTEMPTY", "EEXIST"].includes(
                    (e as NodeJS.ErrnoException).code ?? "",
                  )
                )
                  throw e;
              }
            } else if (!item.folder && now.isFile()) unlinkSync(path);
          }
          db.prepare("DELETE FROM recovery_stages WHERE project=?").run(id);
        }
        db.exec("COMMIT");
      } catch {
        // Unrecognized records and unavailable drives are left intact. A later
        // owner-initiated recovery can retry. Never block a new private copy.
      } finally {
        if (db.isTransaction) db.exec("ROLLBACK");
      }
    }
  });
}
