import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import {
  open,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rmdir,
  rm,
  statfs,
  writeFile,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join, resolve, sep } from "node:path";
import { requireArchive } from "./format";

// No imports from the worker's storage layer here. Importing jobs/db would
// create a workspace even for a read-only archive verification.
export async function regular(root: string, relative: string) {
  const path = resolve(root, relative);
  requireArchive(
    path.startsWith(root + sep) &&
      (await realpath(path)) === path &&
      (await lstat(path)).isFile(),
    "Se requiere un archivo local sin enlaces simbólicos.",
  );
  return path;
}
export async function sha256(path: string) {
  const h = createHash("sha256");
  for await (const data of createReadStream(path)) h.update(data);
  return h.digest("hex");
}
export const textHash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export async function copy(source: string, dest: string, expected?: string) {
  requireArchive(
    (await lstat(source)).size > 0,
    "Un archivo necesario está vacío.",
  );
  await mkdir(dirname(dest), { recursive: true, mode: 0o700 });
  const handle = await open(dest, "wx", 0o600);
  try {
    await pipeline(createReadStream(source), handle.createWriteStream());
    const sum = await sha256(dest);
    requireArchive(
      !expected || expected === sum,
      "La huella SHA-256 de un archivo necesario cambió.",
    );
    return sum;
  } catch (e) {
    await handle.close().catch(() => {});
    await rm(dest, { force: true }).catch(() => {});
    throw e;
  }
}
export async function enoughSpace(root: string, bytes: number) {
  const stats = await statfs(root, { bigint: true });
  requireArchive(
    BigInt(bytes) <= stats.bavail * stats.bsize,
    "No hay espacio suficiente para la copia.",
  );
}
export async function boundedText(root: string, file: string, limit: number) {
  const path = await regular(root, file);
  requireArchive(
    (await lstat(path)).size <= limit,
    "El índice supera el límite de lectura.",
  );
  return readFile(path, "utf8");
}
export async function newDirectory<T>(
  dest: string,
  action: (dir: string) => Promise<T>,
) {
  const path = resolve(dest);
  // Reserve the destination exclusively. Only the private sibling staging
  // directory is recursively removed on failure; concurrent user files in the
  // destination stay intact. POSIX directory rename requires an empty target.
  await mkdir(path, { mode: 0o700 });
  const marker = join(path, "EN-PROCESO.txt");
  let stage: string | undefined;
  let marked = false;
  try {
    await writeFile(
      marker,
      "La copia está incompleta. Repite la operación en una carpeta nueva.\n",
      { flag: "wx", mode: 0o600 },
    );
    marked = true;
    stage = await mkdtemp(join(await realpath(dirname(path)), ".heirloom-"));
    const value = await action(stage);
    await rm(marker);
    marked = false;
    await rename(stage, path);
    return value;
  } catch (error) {
    if (stage) await rm(stage, { recursive: true, force: true });
    if (marked) await rm(marker, { force: true });
    await rmdir(path).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOTEMPTY" && e.code !== "EEXIST" && e.code !== "ENOENT")
        throw e;
    });
    throw error;
  }
}
