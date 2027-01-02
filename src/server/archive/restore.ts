import { accountCounts } from "../../photo-accounts";
import { copiedDigests } from "../media/editing-files";
import { archivalSilence } from "../../archival-silence";
import type { ArchiveProgress } from "../../backup-progress";
import { voiceSilence } from "../../voice-note";
import { familyMarker } from "../family/source";
import { randomUUID } from "node:crypto";
import { hash } from "../editorial/bounds";
import { reclaimRecoveries, beginRecovery } from "./recovery-journal";
import type { Project } from "../../schemas/commands";
import { mkdir, realpath, rename, stat, writeFile } from "node:fs/promises";
import { join, sep } from "node:path";
import {
  archivedFamilyFiles,
  checkAuditions,
  payload,
  parseManifest,
  recovered,
  requireArchive,
  sourceFolder,
  filmPath,
  type Manifest,
} from "./format";
import {
  copy,
  enoughSpace,
  hashArchiveFile,
  newDirectory,
  outside,
  regular,
  recheckDirectory,
  readIndex,
  sha256,
} from "./files";

async function inventory(directory: string, expectedIndex?: string) {
  const dir = await realpath(directory);
  requireArchive(
    expectedIndex === undefined || dir === directory,
    "La carpeta del proyecto no admite enlaces simbólicos.",
  );
  const { sums, recheck, document } = await readIndex(
    dir,
    "project",
    expectedIndex,
  );
  const json = await document("project.json", 128 * 1024 * 1024);
  const m = parseManifest(json);
  const documents = ["RECUPERAR.txt"];
  checkAuditions(m, sums);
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
  const documentChecks = [];
  for (const name of documents) {
    const file = await hashArchiveFile(dir, name);
    requireArchive(
      file.digest === sums.get(name),
      "Cambió un archivo de texto de la copia.",
    );
    documentChecks.push(file.recheck);
  }
  return { m, files, sums, dir, recheck, documentChecks };
}
export async function verifyProject(
  directory: string,
  progress?: ArchiveProgress,
) {
  const record = await inventory(directory);
  const recheck = await verifyPayload(record, progress);
  await recheck();
  await recheckDirectory(directory, record.dir);
  return {
    revisions: record.m.revisions.length,
    files: record.sums.size,
    notes: record.m.notes?.length ?? 0,
    contributions: record.m.contributions?.length ?? 0,
    ...(record.m.photoAccounts && {
      photoAccounts: accountCounts(record.m.photoAccounts),
    }),
  };
}
// The story verifier runs this final check after reading all its chapters.
async function verifyPayload(
  { m, files, sums, dir, recheck, documentChecks }: Inventory,
  progress?: ArchiveProgress,
) {
  const checks = [...documentChecks];
  let completed = sums.size - files.size - (m.originals?.length ?? 0);
  for (const path of [
    ...files.keys(),
    ...(m.originals ?? []).map((n) => "originals/" + n),
  ]) {
    progress?.("Verificando la copia", completed++, sums.size);
    const file = await hashArchiveFile(dir, path);
    requireArchive(
      file.size > 0n && file.digest === sums.get(path),
      "Un archivo está vacío o su huella cambió.",
    );
    checks.push(file.recheck);
  }
  return async () => {
    for (const check of checks) await check();
    recheck(); // Manifest, checksum list and incomplete/conflicting markers.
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
function assemble(
  m: Manifest,
  sums: Map<string, string>,
  fork?: { id: string; folder: string },
) {
  const versions = m.revisions.map((r) => {
    const original = recovered(m, r);
    original.editingDigests = copiedDigests(r.catalog.clips, sums);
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

  return versions;
}

function writeViews(db: Library, versions: Project[], dir: string) {
  const last = versions.at(-1)!;
  db.writeProjectViews(last, dir);
  // Seed the optional render lookup only after validating the copy. The
  // normal worker fingerprints and decodes a hit before a new publication.
  for (const output of last.archive!.films) {
    const r = output.receipt;
    if (r?.renderKey)
      db.atomic(join(dir, "artifacts", r.renderKey + ".export.json"), {
        id: output.id,
        backend: r.backend,
        sha256: r.final.sha256,
      });
  }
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
    if (name.startsWith(sources + sep))
      sourceBytes += (await stat(source)).size;
    else bytes += (await stat(source)).size;
    tasks.push({ source, dest: name, sum: sums.get(path)! });
  }
  const music = new Set(
    m.revisions
      .filter(
        (r) => r.scoreId !== voiceSilence && r.scoreId !== archivalSilence,
      )
      .map((r) => r.grid.musicHash),
  );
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
  // Keep local-use provenance even on an edits-only restore. The marker
  // below hides the folder from import. An empty inventory must not grant
  // access to unrelated files later placed beside it.
  if (m.familyLocal)
    await writeFile(
      join(sources, familyMarker),
      JSON.stringify({
        version: 1,
        entries: m.contributions ?? null,
        files: archivedFamilyFiles(m, m.revisions.at(-1)!) ?? [],
      }),
      { flag: "wx", mode: 0o600 },
    );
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
    const versions = assemble(m, sums);
    writeViews(db, versions, join(work, m.id));
    record.recheck();
    db.registerRecovery(
      versions,
      m.notes,
      undefined,
      m.contributions,
      m.photoAccounts,
    );
    db.flushNewWorkspace();
    return {
      revisions: m.revisions.length,
      files: sums.size,
      notes: m.notes?.length ?? 0,
      contributions: m.contributions?.length ?? 0,
      ...(m.photoAccounts && { photoAccounts: accountCounts(m.photoAccounts) }),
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
  const db = await import("../jobs/db");
  reclaimRecoveries(db);
  const prepared = await stageCopy(db, record, hash(record.m.id));
  try {
    record.recheck();
    prepared.recheck();
    db.registerRecovery(
      prepared.versions,
      record.m.notes,
      prepared.protect,
      record.m.contributions,
      record.m.photoAccounts,
    );
    prepared.complete();
    return prepared.id;
  } catch (e) {
    await prepared.discard();
    throw e;
  }
}

// Checking chapter references and copying or verifying media must use the
// very same inventory, even if an index is replaced during recovery.
export async function nestedProject(directory: string, expectedIndex: string) {
  const record = await inventory(directory, expectedIndex);
  return {
    manifest: record.m,
    verifyPayload: (progress?: ArchiveProgress) =>
      verifyPayload(record, progress),
    stage: (db: Library) => stageCopy(db, record),
    recheck: record.recheck,
  };
}
export type PreparedRecovery = Awaited<ReturnType<typeof stageCopy>>;
async function stageCopy(
  db: Library,
  record: Inventory,
  sourceProjectHash?: string,
) {
  const { m, sums } = record;
  const id = randomUUID();
  const versions = assemble(m, sums, { id, folder: sourceFolder + " " + id });
  if (sourceProjectHash)
    versions.at(-1)!.archive!.sourceProjectHash = sourceProjectHash;
  const stage = beginRecovery(db, id);
  try {
    const artifacts = join(stage.work, "artifacts");
    await copyPayload(record, artifacts, join(stage.imports, "sources"));
    const music = [
      ...new Set(
        m.revisions.filter((r) => !r.scoreId).map((r) => r.grid.musicHash),
      ),
    ];
    for (const name of music)
      await copy(
        join(artifacts, name),
        join(stage.imports, name),
        name.split(".")[0],
      );
    // Only a completed child directory can become visible in the library.
    const project = join(stage.work, "project");
    await mkdir(project, { mode: 0o700 });
    await rename(artifacts, join(project, "artifacts"));
    writeViews(db, versions, project);
    const recheck = await stage.publish(music);
    return {
      id,
      versions,
      recheck,
      discard: stage.discard,
      protect: stage.protect,
      complete: stage.complete,
    };
  } catch (e) {
    stage.discard();
    throw e;
  }
}
