import { accountCounts } from "../../photo-accounts";
import type { ArchiveProgress } from "../../backup-progress";
import { DatabaseSync } from "node:sqlite";
import { readdir, realpath, lstat } from "node:fs/promises";
import { extname, join } from "node:path";
import { captionsFor } from "../../captions";
import { formats } from "../../schemas/formats";
import { ff, probe } from "../media/process";
import type { Project } from "../../schemas/commands";
import { readStore, readRow } from "../editorial/year-store";
import { hash } from "../editorial/bounds";
import {
  captureRevision,
  payload,
  masterId,
  portableOutput,
  projectId,
  readManifest,
  requireArchive,
  sourceExtension,
  sourceHashes,
  texts,
} from "./format";
import {
  copy,
  boundedText,
  enoughSpace,
  newDirectory,
  outside,
  regular,
  seal,
  sha256,
  textHash,
} from "./files";

function snapshots(path: string, id: string, chapterRevision?: number) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec("BEGIN");
    const row = db.prepare("SELECT data FROM projects WHERE id=?").get(id);
    requireArchive(row, "No se encontró el proyecto.");
    let current = JSON.parse(String(row.data)) as Project;
    // Only the story command can request an earlier finished project. A
    // failed edit often carries the previous MP4 alongside unapproved cuts.
    // Recover the whole saved snapshot, never the failed edit's metadata.
    if (
      chapterRevision !== undefined &&
      current.id === id &&
      (current.run?.status === "failed" || current.run?.status === "cancelled")
    ) {
      const prior = db
        .prepare(
          `SELECT rev,data FROM revisions
        WHERE project=? AND rev>=? AND rev<=?
        AND json_extract(data,'$.run.status')='succeeded'
        AND json_extract(data,'$.edl.revision')=rev
        AND json_extract(data,'$.output.revision')=rev
        ORDER BY rev DESC LIMIT 1`,
        )
        .get(id, chapterRevision, current.revision);
      requireArchive(
        prior,
        "Falta una edición terminada para recuperar el capítulo. Conserva el MP4 aprobado y recupera el proyecto desde otra copia.",
      );
      current = JSON.parse(String(prior.data)) as Project;
      requireArchive(
        current.revision === prior.rev,
        "La edición guardada no corresponde a la revisión.",
      );
    }
    requireArchive(
      current.id === id && current.run?.status === "succeeded",
      "Elige un proyecto con una exportación terminada.",
    );
    // Older databases have no publication table. Recover additional
    // renders retained in the historical snapshots where possible.
    const key = (o: NonNullable<Project["output"]>) => o.revision + "-" + o.id;
    const films = new Map<string, NonNullable<Project["output"]>>();
    function collect(o: Project["output"]) {
      if (o && o.receipt && o.revision <= current.revision)
        films.set(key(o), o);
    }
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='published_films'",
        )
        .get()
    ) {
      for (const row of db
        .prepare(
          "SELECT data FROM published_films WHERE project=? ORDER BY rev DESC, movie",
        )
        .iterate(id))
        collect(JSON.parse(String(row.data)));
    }
    const previous: Project[] = [];
    for (const row of db
      .prepare(
        "SELECT rev,data FROM revisions WHERE project=? AND rev<? ORDER BY rev",
      )
      .iterate(id, current.revision)) {
      const saved = JSON.parse(String(row.data)) as Project;
      requireArchive(
        saved.id === id && saved.revision === row.rev,
        "Una revisión guardada no corresponde al proyecto.",
      );
      if (chapterRevision !== undefined && saved.run?.status !== "succeeded")
        continue;
      for (const o of saved.history ?? []) collect(o);
      collect(saved.output);
      // Interrupted and queued checkpoints can refer to an older movie.
      if (
        saved.edl?.revision === saved.revision &&
        saved.output?.revision === saved.revision
      )
        previous.push(saved);
    }
    for (const o of current.archive?.films ?? []) collect(o);
    for (const o of current.history ?? []) collect(o);
    if (current.output) films.delete(key(current.output));
    return {
      data: [...previous, current],
      history: [...films.values()].sort((a, b) => b.revision - a.revision),
    };
  } finally {
    db.close();
  }
}

async function findOriginals(
  inputs: string,
  revisions: Project[],
  needed: Set<string>,
) {
  const found = new Map<string, string>();
  const folders = new Set(revisions.map((p) => p.folderId));
  for (const entry of await readdir(inputs, { withFileTypes: true })) {
    if (!entry.isDirectory() || !folders.has(hash(entry.name))) continue;
    const dir = join(inputs, entry.name);
    for (const f of await readdir(dir, { withFileTypes: true })) {
      if (!needed.size) break;
      if (!f.isFile() || !sourceExtension.test(f.name)) continue;
      const path = await regular(dir, f.name);
      const sum = await sha256(path);
      if (needed.delete(sum))
        found.set(sum + extname(f.name).toLowerCase(), path);
    }
  }
  requireArchive(
    !needed.size,
    "Faltan originales o su contenido cambió. Recupera los originales indicados por el catálogo o exporta solo las copias de montaje.",
  );
  return found;
}
function notebook(work: string, id: string) {
  return readStore(work, (db) => readRow(id, db));
}
// Preview only the eligible count. Raw notes never enter the backup dialog.
export async function backupNoteCount(work: string, id: string) {
  projectId(id);
  const { revision, state } = notebook(work, id);
  if (
    !state.entries.length &&
    !state.contributions?.length &&
    !state.photoAccounts?.length
  )
    return { revision, count: 0 };
  const { data } = snapshots(await regular(work, "jobs.sqlite"), id);
  const sources = new Set(
    data.flatMap((p) => p.catalog?.clips.map((c) => c.sourceHash) ?? []),
  );
  return {
    revision,
    count: state.entries.filter((n) => sources.has(n.sourceHash)).length,
    ...(state.photoAccounts?.some((r) => sources.has(r.sourceHash)) && {
      photoAccounts: accountCounts(
        state.photoAccounts.filter((r) => sources.has(r.sourceHash)),
      ),
    }),
    ...(state.contributions?.length
      ? {
          contributions: state.contributions.filter((n) =>
            sources.has(n.sourceHash),
          ).length,
        }
      : {}),
  };
}

export async function exportProject(
  id: string,
  dest: string,
  options: {
    work: string;
    inputs: string;
    transcripts: boolean;
    originals: boolean;
    notes?: boolean;
    contributions?: boolean;
    photoAccounts?: boolean;
    chapterRevision?: number;
    expected?: {
      revision: number;
      outputId: string;
      notesRevision?: number;
      familyRevision?: number;
      accountsRevision?: number;
    };
    progress?: ArchiveProgress;
  },
) {
  projectId(id);
  const work = await realpath(options.work);
  const { data, history } = snapshots(
    await regular(work, "jobs.sqlite"),
    id,
    options.chapterRevision,
  );
  const current = data.at(-1)!;
  if (options.expected)
    requireArchive(
      current.revision === options.expected.revision &&
        current.output?.id === options.expected.outputId,
      "La edición cambió. Revisa la película y vuelve a intentarlo.",
    );
  const selected = new Set<string>();
  if (options.transcripts)
    for (const p of data)
      for (const cut of p.edl?.acts.flat() ?? [])
        if (cut.keepOriginalAudio) selected.add(cut.clipId);
  const captionRevisions = new Set(
    options.transcripts
      ? data.filter((p) => captionsFor(p).length).map((p) => p.revision)
      : [],
  );
  const base = readManifest({
    format: "heirloom-project",
    version: 1,
    id,
    name: current.name,
    fromGooglePhotos: data.some((p) => p.fromGooglePhotos)
      ? true
      : data.every((p) => p.fromGooglePhotos === false)
        ? false
        : null,
    includeTranscripts: options.transcripts,
    ...(data.some((p) => p.familyLocal) ? { familyLocal: true } : {}),
    ...(current.voiceNote
      ? {
          voiceNote: {
            photos: current.voiceNote.photos,
            ...(current.voiceNote.cuts && { cuts: current.voiceNote.cuts }),
          },
        }
      : {}),
    captionRevisions: [...captionRevisions],
    originals: null,
    revisions: data.map((p) =>
      captureRevision(p, selected, captionRevisions.has(p.revision)),
    ),
    playbackHistory: history.map(portableOutput),
  });
  const sources = sourceHashes(base);
  let notes: typeof base.notes;
  let contributions: typeof base.contributions;
  let photoAccounts: typeof base.photoAccounts;
  let accountsRevision: number | undefined;
  if (
    options.notes === true ||
    options.contributions === true ||
    options.photoAccounts === true
  ) {
    const { revision, state } = notebook(work, id);
    requireArchive(
      !options.expected ||
        ((!options.notes || options.expected.notesRevision === revision) &&
          (!options.contributions ||
            options.expected.familyRevision === revision) &&
          (!options.photoAccounts ||
            options.expected.accountsRevision === revision)),
      "Las notas cambiaron. Vuelve a abrir la copia y revisa tu selección.",
    );
    if (options.photoAccounts) {
      accountsRevision = revision;
      photoAccounts = state.photoAccounts?.filter((r) =>
        sources.has(r.sourceHash),
      );
    }
    if (options.contributions)
      contributions = state.contributions?.filter((n) =>
        sources.has(n.sourceHash),
      );
    if (options.notes)
      notes = state.entries.filter((n) => sources.has(n.sourceHash));
  }
  const originals = options.originals
    ? await findOriginals(await realpath(options.inputs), data, sources)
    : new Map<string, string>();
  const m = readManifest({
    ...base,
    ...(options.originals && current.voiceNote
      ? { voiceNote: current.voiceNote }
      : {}),
    ...(notes?.length ? { notes } : {}),
    ...(contributions?.length ? { contributions } : {}),
    ...(photoAccounts?.length ? { photoAccounts } : {}),
    originals: options.originals ? [...originals.keys()].sort() : null,
  });
  const directory = join(work, id, "artifacts");
  requireArchive(
    (await realpath(directory)) === directory,
    "La carpeta de medios no es válida.",
  );
  const files = new Map<string, { source: string; pinned?: string }>();
  for (const [path, item] of payload(m)) {
    files.set(path, {
      source:
        path.startsWith("originals/") &&
        m.voiceNote?.original &&
        !current.archive
          ? await regular(
              await realpath(options.inputs),
              ".voice-originals/" + m.voiceNote.original,
            )
          : await regular(directory, item.artifact),
      pinned: item.pinned,
    });
  }
  for (const [name, source] of originals)
    files.set("originals/" + name, { source, pinned: name.split(".")[0] });
  const destination = await outside(dest, work, options.inputs);
  const populate = async (dir: string) => {
    let bytes = 0;
    for (const { source } of files.values())
      bytes += (await lstat(source)).size;
    await enoughSpace(dir, bytes);
    const sums = new Map<string, string>();
    for (const [name, entry] of files) {
      options.progress?.("Copiando archivos", sums.size, files.size);
      sums.set(name, await copy(entry.source, join(dir, name), entry.pinned));
    }
    // Masters are named for the source and ingest profile, not for the master's
    // own bytes. Check their actual tracks before sealing this new archive.
    const totalMasters = new Set(
      m.revisions.flatMap((r) => r.catalog.clips.map(masterId)),
    ).size;
    const inspected = new Set<string>();
    for (const r of m.revisions) {
      for (const c of r.catalog.clips) {
        const id = masterId(c);
        if (inspected.has(id)) continue;
        options.progress?.("Comprobando tomas", inspected.size, totalMasters);
        inspected.add(id);
        const { video } = await probe(join(dir, "media", id));
        const { width, height } = formats[r.format];
        requireArchive(
          video?.width === width &&
            video.height === height &&
            (id.endsWith(".mkv")
              ? video.codec_name === "ffv1"
              : Number(video.nb_frames) === c.frames),
          "La copia de montaje no contiene los fotogramas necesarios.",
        );
        // Container counts can survive a damaged frame. Decode each distinct
        // editing master before labelling its newly computed digest usable.
        const decode = [
          "-v",
          "error",
          "-xerror",
          "-err_detect",
          "explode",
          "-threads",
          "2",
          "-i",
          join(dir, "media", id),
        ];
        if (c.hasAudio)
          decode.push("-i", join(dir, "media", c.clipId + ".wav"));
        decode.push("-map", "0:v:0");
        if (c.hasAudio) decode.push("-map", "1:a:0");
        await ff([...decode, "-f", "null", "-"]);
        if (c.hasAudio) {
          const track = await probe(join(dir, "media", c.clipId + ".wav"));
          requireArchive(
            track.audio?.sample_rate === "48000" &&
              track.seconds * 30 >= c.frames - 0.5,
            "La copia de sonido no cubre todo el clip.",
          );
        }
      }
    }
    const documents = texts(m);
    if (options.transcripts) {
      // Preserve historical caption wording even if caption generation evolves.
      for (const r of m.revisions) {
        const stem = "r" + r.edl.revision + "-" + r.output.id;
        if (!current.archive?.captionFilms?.includes(stem)) continue;
        for (const ext of ["srt", "vtt"]) {
          const name = stem.replace(/\.mp4$/, "." + ext);
          const text = await boundedText(directory, name, 32 * 1024 * 1024);
          const pinned = current.archive.captionHashes?.[name];
          requireArchive(
            text.length && (!pinned || textHash(text) === pinned),
            "Cambió un subtítulo recuperado.",
          );
          if (documents.has("films/" + name))
            documents.set("films/" + name, text);
        }
      }
    }
    const json = JSON.stringify(m, null, 2) + "\n";
    requireArchive(
      Buffer.byteLength(json) <= 128 * 1024 * 1024,
      "El proyecto supera el tamaño admitido para el índice.",
    );
    documents.set("project.json", json);
    await seal(dir, documents, sums);
    return {
      revisions: m.revisions.length,
      files: sums.size,
      notes: m.notes?.length ?? 0,
      contributions: m.contributions?.length ?? 0,
      ...(m.photoAccounts && { photoAccounts: accountCounts(m.photoAccounts) }),
    };
  };
  if (!m.photoAccounts) return newDirectory(destination, populate);
  return newDirectory(destination, populate, (publish) =>
    readStore(work, (sql) => {
      // The private notebook uses SQLite's rollback journal. This short read
      // transaction prevents a withdrawal from committing between the final
      // consent check and the rename, including from a separate Studio process.
      sql?.exec("BEGIN");
      requireArchive(
        sql && readRow(id, sql).revision === accountsRevision,
        "Las notas cambiaron mientras se preparaba la copia. Revisa los relatos antes de volver a guardarla.",
      );
      publish();
    }),
  );
}
