import { DatabaseSync } from "node:sqlite";
import { lstat, mkdir, realpath, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import {
  payload,
  readManifest,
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
  regular,
  sha256,
  textHash,
} from "./files";

async function inventory(directory: string) {
  const dir = await realpath(directory);
  const marker = await lstat(join(dir, "EN-PROCESO.txt")).catch(
    (e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
    },
  );
  requireArchive(!marker, "La copia no ha terminado.");
  const index = await boundedText(dir, "SHA256SUMS", 32 * 1024 * 1024);
  const sums = new Map<string, string>();
  for (const line of index.trimEnd().split("\n")) {
    const match = /^([a-f0-9]{64})  ([A-Za-z0-9./_-]+)$/.exec(line);
    requireArchive(
      match && !sums.has(match[2]),
      "El índice de huellas no es válido.",
    );
    sums.set(match[2], match[1]);
  }
  const json = await boundedText(dir, "project.json", 128 * 1024 * 1024);
  requireArchive(
    sums.get("project.json") === textHash(json),
    "Cambió la huella de project.json.",
  );
  const m = readManifest(JSON.parse(json));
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
export async function verifyProject(directory: string) {
  const { m, files, sums, dir } = await inventory(directory);
  for (const path of [
    ...files.keys(),
    ...(m.originals ?? []).map((n) => "originals/" + n),
  ]) {
    const source = await regular(dir, path);
    requireArchive(
      (await stat(source)).size > 0 &&
        sums.get(path) === (await sha256(source)),
      "Un archivo está vacío o su huella cambió.",
    );
  }
  return { revisions: m.revisions.length, files: sums.size };
}
// Only the dedicated restore CLI calls this function, in a fresh Node process.
// Set both paths before loading the application's database for the first time.
async function install(m: Manifest, work: string, inputs: string) {
  process.env.WORKSPACE_ROOT = work;
  process.env.IMPORT_ROOT = inputs;
  const db = await import("../jobs/db");
  requireArchive(
    db.root === work && db.imports === inputs,
    "La recuperación requiere un proceso nuevo.",
  );
  const sql = new DatabaseSync(join(work, "jobs.sqlite"));
  try {
    sql.exec("BEGIN IMMEDIATE");
    const revis = sql.prepare(
      "INSERT INTO revisions(project,rev,data) VALUES(?,?,?)",
    );
    const runs = sql.prepare("INSERT INTO runs(id,data) VALUES(?,?)");
    const versions = m.revisions.map((r) => recovered(m, r));
    const last = versions.at(-1)!;
    last.history = [...m.playbackHistory];
    const films = new Map(
      [...m.playbackHistory, ...m.revisions.map((r) => r.output)]
        .map((o) => [o.revision + "-" + o.id, o]),
    );
    last.archive = {
      films: [...films.values()].sort((a, b) => b.revision - a.revision),
      originals: m.originals !== null,
      captionRevisions: [...m.captionRevisions],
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
    for (const p of versions) {
      revis.run(p.id, p.revision, JSON.stringify(p));
      runs.run(p.run.id, JSON.stringify(p.run));
    }
    sql
      .prepare("INSERT INTO projects(id,data) VALUES(?,?)")
      .run(last.id, JSON.stringify(last));
    sql.exec("COMMIT");
    db.restore();
    sql.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    sql.close();
  }
}
export async function restoreProject(directory: string, destination: string) {
  const { m, files, sums, dir } = await inventory(directory);
  const parent = await realpath(dirname(resolve(destination)));
  requireArchive(
    parent !== dir && !parent.startsWith(dir + sep),
    "Elige un destino fuera de la copia.",
  );
  return newDirectory(destination, async (dest) => {
    const work = join(dest, "workspace");
    const inputs = join(dest, "imports");
    const sources = join(inputs, sourceFolder);
    const artifacts = join(work, m.id, "artifacts");
    await mkdir(sources, { recursive: true, mode: 0o700 });
    await mkdir(artifacts, { recursive: true, mode: 0o700 });
    let bytes = 0;
    const tasks = [];
    for (const [path, name] of [
      ...[...files].map(([path, item]) => [
        path,
        join(artifacts, item.artifact),
      ]),
      ...m.revisions.filter((r) => m.captionRevisions.includes(r.edl.revision)).flatMap((r) =>
        ["srt", "vtt"].map((ext) => [
          filmPath(r.output).replace(/\.mp4$/, "." + ext),
          join(artifacts, "r" + r.edl.revision + "-" + r.output.id.replace(/\.mp4$/, "." + ext)),
        ]),
      ),
      ...(m.originals ?? []).map((n) => ["originals/" + n, join(sources, n)]),
    ]) {
      const source = await regular(dir, path);
      bytes += (await stat(source)).size;
      tasks.push({ source, dest: name, sum: sums.get(path)! });
    }
    const music = new Set(m.revisions.map((r) => r.grid.musicHash));
    for (const id of music)
      bytes += (await stat(await regular(dir, "media/" + id))).size;
    await enoughSpace(dest, bytes);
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
    for (const id of music)
      await copy(join(artifacts, id), join(inputs, id), id.split(".")[0]);
    if (m.fromGooglePhotos !== false)
      await writeFile(join(sources, ".heirloom-google-photos"), "", {
        flag: "wx",
      });
    await install(m, work, inputs);
    return { revisions: m.revisions.length, files: sums.size };
  });
}
