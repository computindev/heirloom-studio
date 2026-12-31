import { randomUUID } from "node:crypto";
import { hash } from "../editorial/bounds";
import type { Project } from "../../schemas/commands";
import { mkdir, realpath, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  payload,
  parseManifest,
  recovered,
  requireArchive,
  sourceFolder,
  filmPath,
  type Manifest,
} from "./format";
import {
  boundedText,
  copy,
  enoughSpace,
  newDirectory,
  outside,
  regular,
  readIndex,
  sha256,
  textHash,
} from "./files";

async function inventory(directory: string, expectedIndex?: string) {
  const dir = await realpath(directory);
  requireArchive(
    expectedIndex === undefined || dir === directory,
    "La carpeta del proyecto no admite enlaces simbólicos.",
  );
  const sums = await readIndex(dir, expectedIndex);
  const json = await boundedText(dir, "project.json", 128 * 1024 * 1024);
  requireArchive(
    sums.get("project.json") === textHash(json),
    "Cambió la huella de project.json.",
  );
  const m = parseManifest(json);
  const documents = ["RECUPERAR.txt"];
  for (const r of m.revisions) {
    if (m.captionRevisions.includes(r.edl.revision))
      for (const ext of ["vtt", "srt"])
        documents.push(filmPath(r.output).replace(/\.mp4$/, "." + ext));
  }
  const files = payload(m);
  const required = new Set([
    "project.json",
    ...documents,
    ...files.keys(),
    ...(m.originals ?? []).map((n) => "originals/" + n),
  ]);
  requireArchive(
    sums.size === required.size && [...required].every((n) => sums.has(n)),
    "El índice no contiene todos los archivos necesarios.",
  );
  for (const [name, item] of files)
    requireArchive(
      !item.pinned || sums.get(name) === item.pinned,
      "La huella no corresponde a la película o a la pista aprobada.",
    );
  for (const name of m.originals ?? [])
    requireArchive(
      sums.get("originals/" + name) === name.split(".")[0],
      "El archivo no corresponde a su original.",
    );
  // Generated copy and captions are historical records. Their original hashes
  // remain valid across application wording and caption-algorithm changes.
  for (const name of documents)
    requireArchive(
      (await sha256(await regular(dir, name))) === sums.get(name),
      "Cambió un archivo de texto de la copia.",
    );
  return { m, files, sums, dir };
}
export async function verifyProject(
  directory: string,
  progress?: (stage: string, completed: number, total: number) => void,
) {
  return verifyPayload(await inventory(directory), progress);
}
async function verifyPayload(
  { m, files, sums, dir }: Inventory,
  progress?: (stage: string, completed: number, total: number) => void,
) {
  let completed = sums.size - files.size - (m.originals?.length ?? 0);
  for (const path of [
    ...files.keys(),
    ...(m.originals ?? []).map((n) => "originals/" + n),
  ]) {
    progress?.("Verificando la copia", completed++, sums.size);
    const source = await regular(dir, path);
    requireArchive(
      (await stat(source)).size > 0 &&
        sums.get(path) === (await sha256(source)),
      "Un archivo está vacío o su huella cambió.",
    );
  }
  return {
    revisions: m.revisions.length,
    files: sums.size,
    notes: m.notes?.length ?? 0,
  };
}
// The restore CLIs run in a fresh process. Set both paths before loading
// the application's database for the first time.
export async function recoveryLibrary(work: string, inputs: string) {
  process.env.WORKSPACE_ROOT = work;
  process.env.IMPORT_ROOT = inputs;
  const db = await import("../jobs/db");
  requireArchive(
    db.root === work && db.imports === inputs,
    "La recuperación requiere un proceso nuevo.",
  );
  return db;
}

type Library = typeof import("../jobs/db");
async function register(
  db: Library,
  m: Manifest,
  sums: Map<string, string>,
  fork?: { id: string; folder: string },
) {
  const versions = m.revisions.map((r) => {
    const original = recovered(m, r);
    if (!fork) return original;
    const catalog = { ...r.catalog, projectId: fork.id };
    const copy: Project = {
      ...original,
      catalog,
      id: fork.id,
      name: m.name + " · Recuperada",
      folderId: hash(fork.folder),
      updated: Date.now(),
      edl: { ...r.edl, catalogHash: hash(catalog) },
      run: { ...original.run, id: randomUUID() },
      musicId: r.scoreId ?? hash(fork.id + "-" + r.grid.musicHash),
    };
    return copy;
  });
  const last = versions.at(-1)!;
  last.history = [...m.playbackHistory];
  const films = new Map(
    [...m.playbackHistory, ...m.revisions.map((r) => r.output)].map((o) => [
      o.revision + "-" + o.id,
      o,
    ]),
  );
  last.archive = {
    films: [...films.values()].sort((a, b) => b.revision - a.revision),
    originals: m.originals !== null,
    originalHashes: m.originals?.map((name) => name.split(".")[0]),
    captionHashes: Object.fromEntries(
      [...sums]
        .filter(([name]) => /^films\/.*\.(srt|vtt)$/.test(name))
        .map(([name, sum]) => [name.slice(6), sum]),
    ),
    captionFilms: m.revisions
      .filter((r) => m.captionRevisions.includes(r.edl.revision))
      .map((r) => "r" + r.edl.revision + "-" + r.output.id),
  };

  // Seed the optional render lookup only after validating the copy. The
  // normal worker fingerprints and decodes a hit before a new publication.
  for (const output of last.archive.films) {
    const r = output.receipt;
    if (r?.renderKey)
      db.atomic(db.artifact(last, r.renderKey + ".export.json"), {
        id: output.id,
        backend: r.backend,
        sha256: r.final.sha256,
      });
  }
  db.registerRecovery(versions, m.notes);
  return last.id;
}

type Inventory = Awaited<ReturnType<typeof inventory>>;
async function copyPayload(
  { m, dir, files, sums }: Inventory,
  artifacts: string,
  sources: string,
  musicFolder?: string,
) {
  await mkdir(sources, { recursive: true, mode: 0o700 });
  await mkdir(artifacts, { recursive: true, mode: 0o700 });
  let bytes = 0,
    sourceBytes = 0;
  const tasks = [];
  for (const [path, name] of [
    ...[...files].map(([path, item]) => [path, join(artifacts, item.artifact)]),
    ...m.revisions
      .filter((r) => m.captionRevisions.includes(r.edl.revision))
      .flatMap((r) =>
        ["srt", "vtt"].map((ext) => [
          filmPath(r.output).replace(/\.mp4$/, "." + ext),
          join(
            artifacts,
            "r" +
              r.edl.revision +
              "-" +
              r.output.id.replace(/\.mp4$/, "." + ext),
          ),
        ]),
      ),
    ...(m.originals ?? []).map((n) => ["originals/" + n, join(sources, n)]),
  ]) {
    const source = await regular(dir, path);
    if (path.startsWith("originals/")) sourceBytes += (await stat(source)).size;
    else bytes += (await stat(source)).size;
    tasks.push({ source, dest: name, sum: sums.get(path)! });
  }
  const music = new Set(m.revisions.map((r) => r.grid.musicHash));
  for (const id of music)
    sourceBytes += (await stat(await regular(dir, "media/" + id))).size;
  if ((await stat(sources)).dev === (await stat(artifacts)).dev)
    await enoughSpace(artifacts, bytes + sourceBytes);
  else {
    await enoughSpace(artifacts, bytes);
    await enoughSpace(sources, sourceBytes);
  }
  const seen = new Map<string, string>();
  for (const task of tasks) {
    if (seen.has(task.dest)) {
      requireArchive(
        seen.get(task.dest) === task.sum &&
          (await sha256(task.source)) === task.sum,
        "Dos archivos reclaman la misma referencia con contenido distinto.",
      );
    } else {
      await copy(task.source, task.dest, task.sum);
      seen.set(task.dest, task.sum);
    }
  }
  if (musicFolder)
    for (const id of music)
      await copy(join(artifacts, id), join(musicFolder, id), id.split(".")[0]);
  if (m.originals === null)
    await writeFile(join(sources, ".heirloom-edits-only"), "", { flag: "wx" });
  if (m.fromGooglePhotos !== false)
    await writeFile(join(sources, ".heirloom-google-photos"), "", {
      flag: "wx",
    });
}

export async function restoreProject(directory: string, destination: string) {
  const record = await inventory(directory);
  const { m, sums, dir } = record;
  return newDirectory(await outside(destination, dir), async (dest) => {
    const work = join(dest, "workspace");
    const inputs = join(dest, "imports");
    await copyPayload(
      record,
      join(work, m.id, "artifacts"),
      join(inputs, sourceFolder),
      inputs,
    );
    const db = await recoveryLibrary(work, inputs);
    await register(db, m, sums);
    db.flushNewWorkspace();
    return {
      revisions: m.revisions.length,
      files: sums.size,
      notes: m.notes?.length ?? 0,
    };
  });
}

// The owner can reopen a known backup without ever replacing a live project.
// Report success only after the full copy verifies and a single transaction
// installs the project, all approved snapshots, and their local runs.
export async function duplicateProject(directory: string, digest: string) {
  const record = await inventory(directory);
  requireArchive(
    record.sums.get("project.json") === digest,
    "La copia cambió. Vuelve a elegirla.",
  );
  return duplicateCopy(record);
}

// Checking chapter references and copying or verifying media must use the
// very same inventory, even if an index is replaced during recovery.
export async function nestedProject(directory: string, expectedIndex: string) {
  const record = await inventory(directory, expectedIndex);
  return {
    manifest: record.m,
    verify: () => verifyPayload(record),
    duplicate: () => duplicateCopy(record),
  };
}
async function duplicateCopy(record: Inventory) {
  const { m, sums } = record;
  const db = await import("../jobs/db");
  const id = randomUUID();
  const folder = sourceFolder + " " + id;
  const files = join(db.root, id);
  // Staging uses a hidden directory on each of the two (possibly different)
  // filesystems. No existing source, track or project can be overwritten.
  const inputs = join(db.imports, folder);
  const { rm, unlink } = await import("node:fs/promises");
  let copied = false,
    ready = false;
  const created: string[] = [];
  try {
    await newDirectory(files, async (stage) => {
      const artifacts = join(stage, "artifacts");
      await newDirectory(inputs, async (source) => {
        await copyPayload(record, artifacts, source);
        const seen = new Set<string>();
        for (const r of m.revisions) {
          const name = r.grid.musicHash;
          if (r.scoreId || seen.has(name)) continue;
          seen.add(name);
          const path = join(db.imports, id + "-" + name);
          await copy(join(artifacts, name), path, name.split(".")[0]);
          created.push(path);
        }
      });
      copied = true;
    });
    ready = true;
    return await register(db, m, sums, { id, folder });
  } catch (e) {
    // Only this request's files are eligible for cleanup. Preserve unknown
    // files in the visible import folder if the owner added something.
    for (const path of created) await unlink(path).catch(() => {});
    if (copied) {
      const { rmdir } = await import("node:fs/promises");
      for (const name of [
        ...(m.originals ?? []),
        ".heirloom-google-photos",
        ".heirloom-edits-only",
      ])
        await unlink(join(inputs, name)).catch(() => {});
      await rmdir(inputs).catch(() => {});
    }
    if (ready)
      await rm(files, { recursive: true, force: true }).catch(() => {});
    throw e;
  }
}
