// A recovery journal belongs to one physical library. A portable archive or
// a filesystem copy of jobs.sqlite cannot authorize deleting another copy.
import {
  closeSync,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
  writeSync,
  type BigIntStats,
} from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Schema as S } from "effect";
import { projectId, requireArchive, sourceFolder } from "./format";

type Roots = { root: string; imports: string; openedDatabaseFile: BigIntStats };
const Entry = S.Struct({
  area: S.Literals(["work", "imports"]),
  name: S.String,
  signature: S.String,
  changed: S.optional(S.String),
  kind: S.Literals(["file", "directory", "private"]),
});
const Journal = S.Struct({
  version: S.Literal(2),
  origin: S.String,
  entries: S.Array(Entry),
});
type Item = typeof Entry.Type;
type Area = Item["area"];
// Only the process publishing the files updates these snapshots.
type Claim = { -readonly [K in keyof Item]: Item[K] };

function objectId(file: BigIntStats) {
  return [file.dev, file.ino, file.birthtimeNs].join("/");
}
function signature(file: BigIntStats) {
  // Unlinking a sibling hard link changes ctime but not the recorded bytes.
  return file.isDirectory()
    ? objectId(file)
    : [objectId(file), file.size, file.mtimeNs].join("/");
}
function origin(roots: Roots) {
  const database = join(roots.root, "jobs.sqlite");
  return JSON.stringify(
    [roots.root, database, roots.imports].map((path) => {
      requireArchive(realpathSync(path) === path, "La biblioteca cambió.");
      const id = objectId(lstatSync(path, { bigint: true }));
      if (path === database)
        requireArchive(
          id === objectId(roots.openedDatabaseFile),
          "La base de la biblioteca cambió.",
        );
      return [path, id];
    }),
  );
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
const pendingMarker = ".heirloom-recovery-pending";
const privateName = (id: string, area: Area) => ".heirloom-" + id + "-" + area;
function destination(roots: Roots, id: string, item: Item) {
  const { area, name, kind } = item;
  const parts = name.split(sep);
  if (parts.some((p) => !p || p === "." || p === ".." || /[\\/:\0]/.test(p)))
    return;
  if (kind === "private") {
    if (name !== privateName(id, area)) return;
  } else if (area === "work") {
    if (parts[0] !== id) return;
  } else if (parts[0] !== sourceFolder + " " + id) {
    if (
      kind !== "file" ||
      parts.length !== 1 ||
      !name.startsWith(id + "-") ||
      !/^[a-f0-9]{64}\.(mp3|wav)$/.test(name.slice(id.length + 1))
    )
      return;
  }
  return join(area === "work" ? roots.root : roots.imports, name);
}
function current(path: string, item: Item, recheckTime = true) {
  try {
    const now = lstatSync(path, { bigint: true, throwIfNoEntry: false });
    return (
      !!now &&
      (item.kind === "file" ? now.isFile() : now.isDirectory()) &&
      signature(now) === item.signature &&
      (!recheckTime ||
        item.changed === undefined ||
        item.changed === String(now.ctimeNs)) &&
      realpathSync(path) === path
    );
  } catch (e) {
    if (
      ["ENOENT", "ENOTDIR", "ELOOP"].includes(
        (e as NodeJS.ErrnoException).code ?? "",
      )
    )
      return false;
    throw e;
  }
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
function reconcile(
  db: DatabaseSync,
  roots: Roots,
  id: string,
  pid: number,
  registeredOnly = false,
) {
  projectId(id);
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db
      .prepare(
        "SELECT data, EXISTS(SELECT 1 FROM projects WHERE id=?) AS registered FROM recovery_stages WHERE project=? AND pid=?",
      )
      .get(id, id, pid);
    if (!row || (registeredOnly && !row.registered)) return;
    const record = S.decodeUnknownSync(Journal)(JSON.parse(String(row.data)));
    if (record.origin !== origin(roots)) return;
    const locations = record.entries.map((item) => {
      const path = destination(roots, id, item);
      requireArchive(path, "Ruta de recuperación no disponible.");
      return { item, path };
    });
    const markerPath = join(roots.root, id, pendingMarker);
    const marker = locations.find(({ path }) => path === markerPath);
    const hasMarker =
      marker &&
      current(markerPath, marker.item) &&
      locations.some(
        ({ item, path }) =>
          item.area === "work" && item.name === id && current(path, item),
      );
    if (row.registered) {
      // Registration committed. Only retire the pending marker, even if the
      // process stopped immediately after SQLite committed the project.
      if (hasMarker) unlinkSync(markerPath);
    } else {
      // A byte-for-byte rewind of jobs.sqlite can retain its inode. A
      // completed project has independently retired its filesystem claim.
      if (
        locations.some(({ item }) => item.kind !== "private") &&
        !hasMarker &&
        !locations.some(
          ({ path, item }) =>
            item.kind === "private" &&
            item.area === "work" &&
            current(path, item),
        )
      )
        return;
      // A replacement directory may contain a new hard link to the same inode.
      const folders = new Map<string, Item>();
      for (const { item, path } of locations)
        if (item.kind === "directory" && current(path, item))
          folders.set(path, item);
      function originalParents(path: string, root: string) {
        for (
          let parent = dirname(path);
          parent !== root;
          parent = dirname(parent)
        ) {
          const folder = folders.get(parent);
          if (!folder || !current(parent, folder)) return false;
        }
        return true;
      }
      // Removing the output link changes the ctime of its artifact twin.
      // Check all aliases before the first unlink, then recheck identity,
      // size and mtime at the point of deletion.
      const unchanged = new Set(
        locations.filter(
          ({ item, path }) => item.kind !== "file" || current(path, item),
        ),
      );
      // Keep proof of ownership until all visible media have been processed.
      function order({ path, item }: (typeof locations)[number]) {
        if (item.kind === "private") return 3;
        if (item.area === "work" && item.name === id) return 2;
        return Number(path === markerPath);
      }
      for (const location of locations.sort((a, b) => order(a) - order(b))) {
        const { path, item } = location;
        if (
          !unchanged.has(location) ||
          !current(path, item, false) ||
          !originalParents(
            path,
            item.area === "work" ? roots.root : roots.imports,
          )
        )
          continue;
        if (item.kind === "private") rmSync(path, { recursive: true });
        else if (item.kind === "file") unlinkSync(path);
        else {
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
        }
      }
    }
    db.prepare("DELETE FROM recovery_stages WHERE project=? AND pid=?").run(
      id,
      pid,
    );
    db.exec("COMMIT");
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
  }
}
export function reclaimRecoveries(roots: Roots) {
  access(roots, (db) => {
    for (const row of db
      .prepare(
        "SELECT project,pid, EXISTS(SELECT 1 FROM projects WHERE projects.id=recovery_stages.project) AS registered FROM recovery_stages",
      )
      .all()) {
      if (!row.registered && !stopped(row.pid)) continue;
      try {
        reconcile(
          db,
          roots,
          String(row.project),
          Number(row.pid),
          !!row.registered,
        );
      } catch {
        // Older records cannot prove which database created them. Unrecognized
        // records and temporarily unavailable drives stay intact for the owner.
      }
    }
  });
}

type Move = { area: Area; source: string; name: string };
async function contents(move: Move) {
  const entries: Claim[] = [];
  async function visit(source: string, name: string) {
    const file = await lstat(source, { bigint: true });
    requireArchive(
      file.isDirectory() || file.isFile(),
      "Ruta de recuperación no disponible.",
    );
    if (file.isDirectory())
      for (const child of await readdir(source))
        await visit(join(source, child), join(name, child));
    // Children precede their directory so an empty directory is reclaimed last.
    entries.push({
      area: move.area,
      name,
      signature: signature(file),
      kind: file.isDirectory() ? "directory" : "file",
    });
  }
  await visit(move.source, move.name);
  return entries;
}

export function beginRecovery(roots: Roots, id: string) {
  projectId(id);
  const binding = origin(roots);
  const entries: Claim[] = [];
  const record = () => JSON.stringify({ version: 2, origin: binding, entries });
  access(roots, (db) =>
    db
      .prepare("INSERT INTO recovery_stages VALUES(?,?,?)")
      .run(id, process.pid, record()),
  );
  function save() {
    access(roots, (db) => {
      requireArchive(origin(roots) === binding, "La biblioteca cambió.");
      const changed = db
        .prepare("UPDATE recovery_stages SET data=? WHERE project=? AND pid=?")
        .run(record(), id, process.pid);
      requireArchive(changed.changes === 1, "La recuperación cambió.");
    });
  }
  const abandon = () =>
    access(roots, (db) => reconcile(db, roots, id, process.pid));
  function reserve(area: Area, name: string, kind: Item["kind"]) {
    const item: Item = { area, name, kind, signature: "" };
    const path = destination(roots, id, item);
    requireArchive(path, "Ruta de recuperación no disponible.");
    let file: BigIntStats;
    if (kind === "file") {
      const fd = openSync(path, "wx", 0o600);
      try {
        file = fstatSync(fd, { bigint: true });
        requireArchive(file.size === 0n, "Cambió el destino de recuperación.");
      } finally {
        closeSync(fd);
      }
    } else {
      mkdirSync(path, { mode: 0o700 });
      file = lstatSync(path, { bigint: true });
      requireArchive(
        file.isDirectory() && realpathSync(path) === path,
        "Cambió el destino de recuperación.",
      );
    }
    const owned = { ...item, signature: signature(file) };
    entries.push(owned);
    save();
    return { path, owned };
  }
  try {
    // Both hidden containers remain private for their entire lifetime. A crash
    // from the first media byte onward leaves a durable claim on both stores.
    const work = reserve("work", privateName(id, "work"), "private").path;
    const imports = reserve(
      "imports",
      privateName(id, "imports"),
      "private",
    ).path;
    return {
      work,
      imports,
      discard: abandon,
      // This is the last step inside the registration transaction. Mark
      // the private claim on disk first. An old SQLite snapshot will never
      // match it, even after a crash before the post-commit cleanup.
      protect(sql: DatabaseSync) {
        const name = join(id, pendingMarker);
        const marker = entries.find(
          (e) => e.area === "work" && e.name === name,
        );
        const path = join(roots.root, name);
        requireArchive(
          marker && current(path, marker),
          "La recuperación cambió.",
        );
        const fd = openSync(path, "r+");
        try {
          requireArchive(
            signature(fstatSync(fd, { bigint: true })) === marker.signature,
            "La recuperación cambió.",
          );
          requireArchive(
            writeSync(fd, "1") === 1,
            "No se pudo confirmar la recuperación.",
          );
          fsyncSync(fd);
          const state = fstatSync(fd, { bigint: true });
          marker.signature = signature(state);
          marker.changed = String(state.ctimeNs);
        } finally {
          closeSync(fd);
        }
        const saved = sql
          .prepare(
            "UPDATE recovery_stages SET data=? WHERE project=? AND pid=?",
          )
          .run(record(), id, process.pid);
        requireArchive(saved.changes === 1, "La recuperación cambió.");
      },
      complete() {
        try {
          access(roots, (db) => reconcile(db, roots, id, process.pid, true));
        } catch {
          // The committed library is usable. Its journal will retry retiring
          // the pending marker on the next recovery.
        }
      },
      async publish(music: readonly string[]) {
        writeFileSync(join(work, "project", pendingMarker), "", {
          flag: "wx",
          mode: 0o600,
        });
        const moves: Move[] = [
          { area: "work", source: join(work, "project"), name: id },
          {
            area: "imports",
            source: join(imports, "sources"),
            name: sourceFolder + " " + id,
          },
          ...music.map((name) => ({
            area: "imports" as const,
            source: join(imports, name),
            name: id + "-" + name,
          })),
        ];
        const published: Claim[] = [];
        const targets = [];
        for (const move of moves) {
          const tree = await contents(move);
          const top = tree.at(-1)!;
          const path = destination(roots, id, top);
          requireArchive(path, "Ruta de recuperación no disponible.");
          const reservation =
            top.kind === "directory"
              ? reserve(move.area, move.name, top.kind).owned
              : undefined;
          targets.push({ move, path, reservation });
          for (const item of tree) published.push(item);
        }
        // The same signatures identify the files after each same-volume rename.
        // Journal all final names before exposing any completed file.
        for (const item of published) entries.push(item);
        save();
        for (const { move, path, reservation } of targets) {
          let owned = reservation;
          if (!owned) {
            // Linking the verified local soundtrack publishes it exclusively.
            // Some removable import volumes only support a same-volume rename.
            try {
              linkSync(move.source, path);
            } catch (e) {
              if (
                !["ENOSYS", "EOPNOTSUPP", "ENOTSUP", "EPERM"].includes(
                  (e as NodeJS.ErrnoException).code ?? "",
                )
              )
                throw e;
              owned = reserve(move.area, move.name, "file").owned;
            }
            if (!owned) {
              unlinkSync(move.source);
              continue;
            }
          }
          requireArchive(
            current(path, owned),
            "Cambió el destino de recuperación.",
          );
          // rename refuses a nonempty destination directory. Notes added to a
          // reserved folder therefore survive an interrupted publication.
          renameSync(move.source, path);
        }
        rmdirSync(work);
        rmdirSync(imports);
        // Publication changes the status time of renamed or linked files.
        // Once exposed, an in-place edit can preserve size and mtime, but
        // still changes the inode's status time.
        for (const item of published) {
          if (item.kind !== "file") continue;
          const file = destination(roots, id, item)!;
          requireArchive(
            current(file, item),
            "Cambió el destino de recuperación.",
          );
          item.changed = String(lstatSync(file, { bigint: true }).ctimeNs);
        }
        save();
        return () => {
          requireArchive(origin(roots) === binding, "La biblioteca cambió.");
          for (const item of published) {
            const path = destination(roots, id, item);
            requireArchive(
              path && current(path, item),
              "Cambió un archivo recuperado. Vuelve a elegir la copia.",
            );
          }
        };
      },
    };
  } catch (e) {
    abandon();
    throw e;
  }
}
