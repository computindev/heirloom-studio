import { createReadStream, lstatSync, realpathSync } from "node:fs";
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
import { basename, dirname, join, resolve, sep } from "node:path";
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
function stamp(path: string) {
  const file = lstatSync(path, { bigint: true });
  if (!file.isFile() || !file.size || realpathSync(path) !== path)
    throw Error("Archivo no disponible.");
  return [file.dev, file.ino, file.size, file.ctimeNs, file.mtimeNs].join("-");
}

export function unchangedFile(path: string) {
  const before = stamp(path);
  return () => {
    if (stamp(path) !== before) throw Error("El archivo cambió.");
    return path;
  };
}

export async function sha256(path: string, signal?: AbortSignal) {
  const h = createHash("sha256");
  for await (const data of createReadStream(path, { signal })) h.update(data);
  return h.digest("hex");
}
export const textHash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export async function copy(
  source: string,
  dest: string,
  expected?: string,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  requireArchive(
    (await lstat(source)).size > 0,
    "Un archivo necesario está vacío.",
  );
  await mkdir(dirname(dest), { recursive: true, mode: 0o700 });
  const handle = await open(dest, "wx", 0o600);
  try {
    await pipeline(createReadStream(source), handle.createWriteStream(), {
      signal,
    });
    const sum = await sha256(dest, signal);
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
export async function volumeSpace(dir: string) {
  const { bsize, blocks, bavail } = await statfs(dir, { bigint: true });
  return {
    available: bsize * bavail,
    known: bsize > 0n && blocks > 0n && bavail >= 0n,
  };
}

export async function enoughSpace(root: string, bytes: number) {
  const { available } = await volumeSpace(root);
  requireArchive(
    BigInt(bytes) <= available,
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
// Resolve the existing parent before reserving a new folder. A backup may
// run with the original imports disconnected.
export async function outside(destination: string, ...roots: string[]) {
  const path = resolve(destination);
  const parent = await realpath(dirname(path));
  const target = join(parent, basename(path));
  for (const dir of roots) {
    const root = await realpath(dir).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
      return resolve(dir);
    });
    requireArchive(
      target !== root && !target.startsWith(join(root, sep)),
      "Elige un destino fuera de la biblioteca y de la copia.",
    );
  }
  return target;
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

// A story binds each nested checksum list to the exact text parsed below.
// Never let the checksum list alone select a filesystem path.
export async function readIndex(
  dir: string,
  kind: "story" | "project",
  expected?: string,
) {
  const checkFormat = () => {
    const exists = (name: string) =>
      !!lstatSync(join(dir, name), { throwIfNoEntry: false });
    requireArchive(!exists("EN-PROCESO.txt"), "La copia no ha terminado.");
    requireArchive(
      !exists(kind === "story" ? "project.json" : "story.json"),
      "La carpeta contiene índices de dos tipos de copia.",
    );
  };
  checkFormat();
  const checks = [unchangedFile(await regular(dir, "SHA256SUMS"))];
  function recheck() {
    checkFormat();
    for (const check of checks) check();
  }
  const index = await boundedText(dir, "SHA256SUMS", 32 * 1024 * 1024);
  const digest = textHash(index);
  requireArchive(
    expected === undefined || expected === digest,
    "Cambió el índice de huellas de la copia. Vuelve a elegirla.",
  );
  const sums = new Map<string, string>();
  for (const line of index.trimEnd().split("\n")) {
    const match = /^([a-f0-9]{64})  ([A-Za-z0-9./_-]+)$/.exec(line);
    requireArchive(
      match && !sums.has(match[2]),
      "El índice de huellas no es válido.",
    );
    sums.set(match[2], match[1]);
  }
  recheck();
  async function document(name: string, limit = 32 * 1024 * 1024) {
    const check = unchangedFile(await regular(dir, name));
    const content = await boundedText(dir, name, limit);
    requireArchive(
      textHash(content) === sums.get(name),
      "Cambió la huella de un documento de la copia.",
    );
    check();
    checks.push(check);
    return content;
  }
  return { sums, digest, recheck, document };
}
export async function seal(
  dir: string,
  documents: Map<string, string>,
  sums: Map<string, string>,
) {
  for (const [name, content] of documents) {
    await mkdir(dirname(join(dir, name)), { recursive: true });
    await writeFile(join(dir, name), content, { flag: "wx", mode: 0o600 });
    sums.set(name, textHash(content));
  }
  await writeFile(
    join(dir, "SHA256SUMS"),
    [...sums.keys()]
      .sort()
      .map((name) => sums.get(name) + "  " + name + "\n")
      .join(""),
    { flag: "wx", mode: 0o600 },
  );
}
