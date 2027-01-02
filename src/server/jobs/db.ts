import { approveClosing } from "../editorial/closing";
import {
  carried,
  sameCarry,
  ownerCarry,
  checkCarriedSound,
} from "../../closing-sound";
import type { PhotoAccountRecord } from "../../photo-accounts";
import { canUseOriginalAudio } from "../../dialogue";
import {
  compatibleFinish,
  checkWind,
  fieldMix,
  windOption,
  withWind,
} from "../../wind";
import { archivalSilence, archivalSoundNotice } from "../../archival-silence";
import { audioRequest, clean } from "../../arrange";
import { voiceSilence } from "../../voice-note";
import {
  familyLocalNotice,
  familyPhoto,
  familyExtension,
  type FamilyEntry,
} from "../../family-contribution";
import {
  familyInventory,
  verifiedFamilyBytes,
  recoveredFamilyFiles,
  isFamilyDirectory,
  managedFamilyLabel,
} from "../family/source";
import { storyPhotoGroups, storyWithPhotos } from "../../story-photos";
import { choosingFirstFilm } from "../../year-film";
import {
  answerConflict,
  keepShot,
  momentConflict,
  sameMoment,
} from "../../kept-moment";
import {
  changedAnswerPhoto,
  ownerAnswerRequired,
  proposalAnswerChoices,
} from "../../proposal-answer";
import { EditRequestError } from "../../edit-request-error";
import {
  withRecoveryNotes,
  readStore,
  applyFolderCredits,
} from "../editorial/year-store";
import type { YearNote } from "../editorial/years";
import {
  matchesMovie,
  matchesAudioDelivery,
  mixIdentity,
} from "../render/identity";
import { albumInventory } from "./album-preview";
import { fromGoogle, selectionFiles } from "./selection";
export { fromGoogle, pickerMarker } from "./selection";
import { editFrameLimit, scores, scoreFor } from "../../scores";
import { canReopenStories, readyForAssembly } from "../../assembly";
import { finishHere, rememberLocalAudio } from "./finish-here";
import "dotenv/config";
import { geminiSetting } from "../google/credentials";
import { suggestScene } from "../editorial/story";
import {
  checkPhotoDraft,
  editSnapshot,
  proposedEdit,
  savedEditNotice,
  checkedPhotoEditHash,
} from "../agent/proposal";
import { rememberOtherCut, reorderedShots } from "../editorial/other-cut";
import { DatabaseSync } from "node:sqlite";
import { initializeJobs } from "./initialize";
import { createScratch, reclaimScratch } from "./scratch";
import {
  statSync,
  existsSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  writeFileSync,
  renameSync,
  linkSync,
  rmSync,
} from "node:fs";
import { join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { Array as Arr, Schema as S } from "effect";
import {
  AgentCommand,
  Command,
  Finish,
  type Project,
  type Run,
  type Status,
} from "../../schemas/commands";
import { Edl } from "../../schemas/contracts";
import {
  compile,
  edit,
  hash,
  respectsMoment,
  validate,
  withMoment,
} from "../editorial/bounds";
function localRoot(dir: string) {
  mkdirSync(resolve(dir), { recursive: true, mode: 0o700 });
  return realpathSync(resolve(dir));
}
export const root = localRoot(process.env.WORKSPACE_ROOT || "workspace");
export const imports = localRoot(process.env.IMPORT_ROOT || "imports");
const databasePath = join(root, "jobs.sqlite");
const db = new DatabaseSync(databasePath);
export const openedDatabaseFile = statSync(databasePath, { bigint: true });
initializeJobs(db);
export function inside(base: string, path: string) {
  const real = realpathSync(path);
  if (real !== resolve(path) || !real.startsWith(realpathSync(base) + sep))
    throw Error("Ruta no disponible.");
  return real;
}
export const limitedUseNotice =
  "Para usar Gemini con Google Fotos, confirma el uso sin entrenamiento al crear el proyecto.";
// A disconnected import drive must not make saved projects disappear.
// Keep the strict sources() path for writes, indexing and media lookup.
export function listAvailableSources() {
  try {
    return { ...sources(), importsUnavailable: false };
  } catch (error) {
    const { path, code } = error as NodeJS.ErrnoException;
    if (
      path !== imports ||
      !code ||
      ![
        "ENOENT",
        "ENOTDIR",
        "EIO",
        "ESTALE",
        "ENODEV",
        "EACCES",
        "EPERM",
      ].includes(code)
    )
      throw error;
    return {
      importsUnavailable: true,
      folders: [],
      music: scores.map(({ id, label }) => ({ id, label })),
    };
  }
}
export function sources() {
  const registered = db.prepare("SELECT 1 FROM projects WHERE id=?");
  const familyFolders = new Set(
    db
      .prepare(
        `SELECT DISTINCT json_extract(data,'$.folderId') AS id FROM projects WHERE CASE WHEN json_valid(data) THEN json_extract(data,'$.familyLocal')=1 END`,
      )
      .all()
      .map((row) => String(row.id)),
  );
  const files = readdirSync(imports, { withFileTypes: true }).filter(
    ({ name }) => {
      // Recovery stages files before inserting the project. Never select a
      // half-copied or abandoned recovery as a new project's input.
      const owner =
        /^Fuentes recuperadas ([a-f0-9-]{36})$/.exec(name) ??
        /^([a-f0-9-]{36})-[a-f0-9]{64}\.(?:mp3|wav)$/.exec(name);
      return !owner || !!registered.get(owner[1]);
    },
  );
  const item = (x: { name: string }) => ({ id: hash(x.name), label: x.name });
  // A recovery must not change which album or soundtrack opens by default.
  const recovered = (name: string) =>
    /^(Fuentes recuperadas(?: [a-f0-9-]{36})?$|[a-f0-9-]{36}-[a-f0-9]{64}\.(wav|mp3)$)/.test(
      name,
    );
  files.sort((a, b) => Number(recovered(a.name)) - Number(recovered(b.name)));
  const music = files.filter((x) => x.isFile() && /\.(wav|mp3)$/i.test(x.name));
  return {
    folders: files
      .filter(
        (x) =>
          x.isDirectory() &&
          !x.name.startsWith(".") &&
          !(
            recovered(x.name) &&
            existsSync(join(imports, x.name, ".heirloom-edits-only"))
          ),
      )
      .map((x) => ({
        ...item(x),
        fromGoogle: fromGoogle(join(imports, x.name)),
        ...(familyFolders.has(hash(x.name)) ||
        isFamilyDirectory(join(imports, x.name))
          ? { familyLocal: true }
          : {}),
      })),
    music: [
      ...music.filter((x) => !recovered(x.name)).map(item),
      ...scores.map(({ id, label }) => ({ id, label })),
      ...music.filter((x) => recovered(x.name)).map(item),
    ],
  };
}
export function albumPreview(id: string) {
  const source = sources().folders.find((f) => f.id === id);
  if (!source || source.familyLocal) throw Error("Vuelve a elegir la carpeta.");
  return albumInventory(
    inside(imports, join(imports, source.label)),
    id,
    source.fromGoogle,
  );
}
function familyFolder(source: { id: string; label: string }) {
  const dir = inside(imports, join(imports, source.label));
  let recoveryOrder: readonly string[] | undefined;
  if (/^Fuentes recuperadas(?: [a-f0-9-]{36})?$/.test(source.label)) {
    const row = db
      .prepare(
        `SELECT data FROM projects WHERE CASE WHEN json_valid(data) THEN json_extract(data,'$.familyLocal') = 1 AND json_extract(data,'$.folderId') = ? AND json_type(data,'$.archive.originalHashes')='array' END ORDER BY rowid LIMIT 1`,
      )
      .get(source.id);
    if (row) recoveryOrder = recoveredFamilyFiles(dir, readProject(row.data));
  }
  return { dir, ...familyInventory(dir, recoveryOrder) };
}
export function acceptedFamilyFolder(p: Project) {
  if (!p.familyLocal) return;
  try {
    return sources().folders.find(
      (f) => f.id === p.folderId && managedFamilyLabel.test(f.label),
    );
  } catch {
    // Project-local notes remain available when the import drive is disconnected.
    return;
  }
}
export function checkSubmittedCredit(
  p: Project,
  sourceHash: string,
  submitted: string,
) {
  const folder = acceptedFamilyFolder(p);
  if (
    !folder ||
    !familyFolder(folder).entries?.some(
      (e) => e.sourceHash === sourceHash && e.credit === submitted,
    )
  )
    throw Error("Revisa el crédito recibido en la carpeta familiar.");
}
const creditReviewId = (folderId: string, sourceHash: string, credit: string) =>
  hash([folderId, sourceHash, credit]);
function acceptedSource(id: string) {
  if (typeof id !== "string" || !/^[0-9a-f]{64}$/.test(id))
    throw Error("Vuelve a elegir la carpeta familiar.");
  const source = sources().folders.find((f) => f.id === id && f.familyLocal);
  if (!source) throw Error("Vuelve a elegir la carpeta familiar.");
  return familyFolder(source);
}
export function familyPreview(id: string, sourceHash: string) {
  const { dir, files } = acceptedSource(id);
  const file = files.find((f) => f.split(".")[0] === sourceHash);
  if (!file) throw Error("Este original no está en la selección familiar.");
  const types: Record<string, string> = {
    jpg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    mp4: "video/mp4",
    m4v: "video/mp4",
    mov: "video/quicktime",
    webm: "video/webm",
    mkv: "video/x-matroska",
  };
  return {
    type: types[familyExtension(file)],
    bytes: verifiedFamilyBytes(dir, file),
  };
}
export function familyChoices(id: string) {
  const { files, entries: submitted } = acceptedSource(id);
  const entries = submitted?.length
    ? readStore(root, (sql) => applyFolderCredits(sql, "main", id, submitted))
    : undefined;
  return files.map((file) => {
    const sourceHash = file.split(".")[0],
      entry = entries?.find((e) => e.sourceHash === sourceHash);
    return {
      sourceHash,
      photo: familyPhoto.test(file),
      credit: entry?.credit ?? "",
      creditReview: creditReviewId(id, sourceHash, entry?.credit ?? ""),
      context: entry?.clarification || entry?.context || "",
    };
  });
}
export function sourceDirectory(p: Project) {
  const dir = sources().folders.find((x) => x.id === p.folderId)?.label;
  if (!dir) throw Error("No se encontró la carpeta de origen.");
  return inside(imports, join(imports, dir));
}
export function sourceTrack(musicId: string) {
  if (
    scoreFor(musicId) ||
    musicId === voiceSilence ||
    musicId === archivalSilence
  )
    return null;
  const file = sources().music.find((x) => x.id === musicId)?.label;
  if (!file) throw Error("No se encontró la pista musical.");
  return inside(imports, join(imports, file));
}
export function sourcePaths(p: Project) {
  return { dir: sourceDirectory(p), music: sourceTrack(p.musicId) };
}
export const folder = (p: Project) => join(root, p.id);
export const artifact = (p: Project, name: string) =>
  join(folder(p), "artifacts", name);
export function mediaFile(p: Project, id: string) {
  if (/^[a-f0-9]{64}\.(wav|mp3)$/.test(id) && id === p.grid?.musicHash)
    return inside(root, artifact(p, id));
  if (/^r[0-9]+-[a-f0-9]{64}\.(srt|vtt)$/.test(id)) {
    if (p.archive?.captionFilms?.includes(id.replace(/\.(srt|vtt)$/, ".mp4")))
      return inside(root, artifact(p, id));
    return;
  }
  if (!/^[a-f0-9-]+\.(mp4|jpg)$/.test(id)) return;
  const allowed = [
    p.output?.id,
    ...(p.history ?? []).map((o) => o.id),
    ...(p.archive?.films ?? []).map((o) => o.id),
    ...(p.catalog?.clips.flatMap((x) => [x.proxyId, ...x.keyframeIds]) ?? []),
    ...(p.qa?.checks.map((x) => x.stillId) ?? []),
  ];
  if (!allowed.includes(id)) return;
  return inside(root, artifact(p, id));
}
export function atomic(path: string, obj: unknown) {
  const tmp = path + "." + randomUUID();
  writeFileSync(tmp, JSON.stringify(obj, null, 2));
  renameSync(tmp, path);
}
export function writeProjectViews(p: Project, dir = folder(p)) {
  mkdirSync(join(dir, "output"), { recursive: true });
  for (const [name, obj] of Object.entries({
    manifest: p,
    catalog: p.catalog,
    edl: p.edl,
    "qa-report": p.qa,
    beats: p.grid ?? {
      method: "none",
      beats: [],
      onsets: [],
      musicHash: p.musicId,
      confidence: null,
    },
  })) {
    const path = join(dir, name + ".json");
    if (obj) atomic(path, obj);
    else rmSync(path, { force: true });
  }
  if (p.output) {
    // A partially restored project must not block worker startup or prevent
    // the user from queuing a new export. Keep any surviving final.mp4.
    const source = join(dir, "artifacts", p.output.id);
    if (!existsSync(source)) return;
    const dest = join(dir, "output/final.mp4"),
      tmp = dest + "." + randomUUID();
    if (existsSync(dest) && statSync(dest).ino === statSync(source).ino) return;
    linkSync(source, tmp);
    renameSync(tmp, dest);
  }
}
function readProject(data: unknown): Project {
  const p = JSON.parse(String(data)) as Project;
  // A proposal saved by an older version needs the same ID in both processes
  // until the next write persists it or a new proposal replaces it.
  if (p.proposal && !p.proposalId)
    p.proposalId = hash([p.id, p.proposal, p.proposalChanges]);
  return p;
}
export function projects() {
  return db
    .prepare("SELECT data FROM projects")
    .all()
    .map((row) => readProject(row.data))
    .sort((a, b) => b.updated - a.updated);
}
export function cataloguedProjects(limit: number) {
  return db
    .prepare(
      `
      SELECT data FROM projects
      WHERE CASE WHEN json_valid(data) THEN
        json_type(data, '$.catalog.clips') = 'array' AND
        json_extract(data, '$.mode') IS NOT 'fixture'
      END
      ORDER BY json_extract(data, '$.updated') DESC, id ASC LIMIT ?
    `,
    )
    .all(limit)
    .map((row) => readProject(row.data));
}
export function findProject(id: string): Project | undefined {
  const row = db.prepare("SELECT data FROM projects WHERE id=?").get(id);
  if (row) return readProject(row.data);
}
export function get(id: string): Project {
  const project = findProject(id);
  if (!project) throw Error("Proyecto inexistente.");
  return project;
}

// Revision rows can also be checkpoints of cancelled jobs. A previous valid
// output on such a row may still belong to a different edit.
function previousEdit(
  p: Project,
  revision: number,
  data: unknown,
  current: false | "current" | "completed" = false,
) {
  if (
    !p.catalog ||
    !p.edl ||
    revision < 1 ||
    (current ? revision !== p.revision : revision >= p.revision)
  )
    return;
  try {
    const saved = JSON.parse(String(data)) as Project;
    const { output, edl } = saved;
    if (
      current === "completed" &&
      (saved.run?.status !== "succeeded" ||
        saved.musicId !== p.musicId ||
        saved.format !== p.format ||
        saved.fieldRecording !== p.fieldRecording ||
        hash([saved.voiceNote, saved.editingDigests]) !==
          hash([p.voiceNote, p.editingDigests]))
    )
      return;
    if (
      (current &&
        hash([output, edl, saved.finish, saved.grid]) !==
          hash([p.output, p.edl, p.finish, p.grid])) ||
      saved.id !== p.id ||
      saved.revision !== revision ||
      edl?.revision !== revision ||
      p.edl.revision !== p.revision ||
      p.catalog.projectId !== p.id ||
      !saved.catalog ||
      hash(saved.catalog) !== edl.catalogHash ||
      edl.catalogHash !== p.edl.catalogHash ||
      (!scoreFor(p.musicId) && !p.grid) ||
      edl.durationFrames > editFrameLimit(p) ||
      output?.revision !== revision ||
      output.frames !== edl.durationFrames ||
      output.receipt?.final.passed !== true ||
      output.receipt.final.frames !== edl.durationFrames ||
      !saved.grid ||
      !matchesAudioDelivery(saved.musicId, output.receipt.final) ||
      output.receipt.mixId !==
        mixIdentity(saved.musicId, saved.grid.musicHash, edl.acts) ||
      (output.receipt.renderKey &&
        !matchesMovie(
          output.id,
          output.receipt.renderKey,
          output.receipt.backend,
          output.receipt.final.sha256,
        )) ||
      !/^[a-f0-9]{64}\.mp4$/.test(output.id)
    )
      return;
    const file = statSync(inside(root, artifact(p, output.id)));
    if (!file.isFile() || file.size === 0) return;
    const strict = { onExcessProperty: "error" } as const;
    const exact = validate(S.decodeUnknownSync(Edl, strict)(edl), p.catalog);
    const finish =
      saved.finish === undefined
        ? undefined
        : S.decodeUnknownSync(Finish, strict)(saved.finish);
    return {
      edl: {
        ...exact,
        revision: p.revision + 1,
        beatsHash: hash(p.grid ?? []),
      },
      finish,
      summary: {
        revision,
        frames: exact.durationFrames,
        cuts: exact.acts.flat().length,
        color: finish?.color ?? "natural",
        hasTitles: !!(finish?.title || finish?.credit),
        differentMusic: saved.musicId !== p.musicId,
        ...(!respectsMoment(exact.acts.flat(), p.catalog, p.edl.keptMoment)
          ? { protectedConflict: true }
          : {}),
      },
    };
  } catch {
    // An incomplete snapshot or a missing artifact cannot be restored.
    return;
  }
}
// A live EDL can coexist with an older export. A source supports a published
// film only when the completed checkpoint and the live edition agree.
export function matchesCurrentPublishedEdit(
  p: Project,
  checkpoint: "current" | "completed" = "current",
) {
  const row = db
    .prepare("SELECT data FROM revisions WHERE project=? AND rev=?")
    .get(p.id, p.revision);
  return !!row && !!previousEdit(p, p.revision, row.data, checkpoint);
}

export function editVersions(projectId: string, expectedRevision: number) {
  const p = get(projectId);
  if (p.revision !== expectedRevision)
    throw Error("La edición cambió. Recarga el proyecto.");
  const versions = [];
  const rows = db
    .prepare(
      "SELECT rev,data FROM revisions WHERE project=? AND rev<? ORDER BY rev DESC LIMIT 20",
    )
    .iterate(p.id, p.revision);
  for (const row of rows) {
    const entry = previousEdit(p, Number(row.rev), row.data);
    if (entry) versions.push(entry.summary);
  }
  return versions;
}
// Only the exact prior publication can supply render inputs. A cancelled
// checkpoint can still reference a perfectly valid but unrelated MP4.
export function lastPublishedEdit(p: Project) {
  if (!p.output || p.output.revision >= p.revision) return;
  const row = db
    .prepare("SELECT data FROM revisions WHERE project=? AND rev=?")
    .get(p.id, p.output.revision);
  if (!row) return;
  const saved = readProject(row.data);
  if (
    saved.id !== p.id ||
    saved.revision !== p.output.revision ||
    saved.edl?.revision !== p.output.revision ||
    saved.output?.revision !== p.output.revision ||
    saved.output.id !== p.output.id ||
    !saved.grid?.musicHash
  )
    return;
  return {
    finish: saved.finish,
    edl: saved.edl,
    musicId: saved.grid.musicHash,
    score: saved.musicId,
  };
}
function versionForProposal(p: Project, revision: number) {
  const row = db
    .prepare("SELECT data FROM revisions WHERE project=? AND rev=?")
    .get(p.id, revision);
  const previous = row && previousEdit(p, revision, row.data);
  if (!previous)
    throw Error(
      "La versión no está disponible o no es compatible con el catálogo y la pista actuales.",
    );
  return {
    ...previous,
    edl: withMoment(previous.edl, p.catalog!, p.edl!.keptMoment),
  };
}
function requestedPhotoEdit(
  p: Project,
  order: Extract<Command, { action: "propose" }>,
  cutId: string,
) {
  const saved = p.edl;
  if (!saved || !p.catalog) throw Error("Falta el montaje.");
  if (saved.revision !== p.revision)
    throw Error("La edición cambió. Recarga el proyecto.");
  const change = changedAnswerPhoto(saved, order.draft, cutId);
  if (
    !change ||
    saved.durationFrames > editFrameLimit(p) ||
    order.finish !== undefined
  )
    throw new EditRequestError(
      "Para pedir una escucha, cambia solo la foto de esa toma y omite el acabado. Conserva el montaje y su sonido.",
    );
  // Retain the saved cut IDs and locks. Removing the photo also validates
  // the old centered window, which no longer occurs in the proposed EDL.
  validate(saved, p.catalog);
  const acts = saved.acts.map((act) =>
    act.map((cut) => {
      if (cut.cutId !== cutId) return cut;
      const { cutawayPhotoId, ...recording } = cut;
      return change.cutawayPhotoId
        ? { ...recording, cutawayPhotoId: change.cutawayPhotoId }
        : recording;
    }),
  );
  return validate(
    S.decodeUnknownSync(Edl)({ ...saved, revision: p.revision + 1, acts }),
    p.catalog,
  );
}

function approvedAnswer(
  p: Project,
  order: Extract<Command, { action: "accept"; keepAnswer: unknown }>,
) {
  const { edl, catalog } = p;
  if (!p.proposalReviewAnswerFor || !edl || !catalog)
    throw Error("La propuesta cambió. Recarga el proyecto.");
  if (
    order.expectedCatalogHash !== edl.catalogHash ||
    hash(catalog) !== edl.catalogHash
  )
    throw Error("El catálogo cambió. Vuelve a revisar el montaje.");
  const choice = order.keepAnswer;
  const context =
    choice.inFrame !== choice.answer?.inFrame ||
    choice.outFrame !== choice.answer?.outFrame;
  const match = proposalAnswerChoices(p, context).find((mark) =>
    sameMoment(mark, choice),
  );
  if (!match) throw Error(answerConflict);
  withMoment(edl, catalog, match);
  return match;
}

function tx<T>(fn: () => T) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
// The live comparison menu is deliberately short. A later render through a
// different engine must not evict this revision's first verified publication.
function rememberFilm(sql: DatabaseSync, id: string, o: Project["output"]) {
  if (!o?.receipt?.final?.passed) return;
  sql
    .prepare("INSERT OR IGNORE INTO published_films VALUES(?,?,?,?)")
    .run(id, o.revision, o.id, JSON.stringify(o));
}
function matchesFirstStoryExport(p: Project) {
  return (
    !!p.edl &&
    p.firstStoryExport?.edlHash === hash(p.edl) &&
    p.edl.catalogHash === hash(p.catalog) &&
    p.edl.beatsHash === hash(p.grid)
  );
}
function save(p: Project, checkpoint = false) {
  if (
    p.firstStoryExport &&
    (p.firstStoryExport.runId !== p.run.id ||
      p.run.status === "succeeded" ||
      p.proposal ||
      p.output ||
      ((p.run.status === "cancelled" || p.run.status === "failed") &&
        !matchesFirstStoryExport(p)))
  )
    p.firstStoryExport = undefined;
  if (!p.proposal) {
    p.proposalFinish = undefined;
    p.proposalId = undefined;
    p.proposalSource = undefined;
    p.proposalChanges = undefined;
  }
  if (p.proposalSource !== "agent") {
    p.proposalReviewAnswerFor = undefined;
    p.proposalEditHash = undefined;
  }
  if (p.proposalSource !== "history") {
    p.proposalFromRevision = undefined;
    // A scene or local recut inherits the existing look. Recompute the
    // optional microphone treatment from the actual proposed shots so that
    // comparison and acceptance agree, including after reopening Studio.
    if (p.proposalSource !== "agent") {
      p.proposalFinish =
        p.proposal && p.finish?.reduceWind
          ? compatibleFinish(p, p.proposal)
          : undefined;
    }
  }
  // Preserve edition-bound child rows on ordinary project updates.
  db.prepare(
    "INSERT INTO projects VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
  ).run(p.id, JSON.stringify(p));
  db.prepare("INSERT OR REPLACE INTO runs VALUES(?,?)").run(
    p.run.id,
    JSON.stringify(p.run),
  );
  if (checkpoint) {
    rememberFilm(db, p.id, p.output);
    for (const o of p.history ?? []) rememberFilm(db, p.id, o);
    // The live job can re-render a saved edit without a revision bump.
    // Keep its last complete edit until another export succeeds. A queued,
    // failed or cancelled attempt still belongs in projects and runs.
    const published =
      p.run.status === "succeeded" &&
      p.edl?.revision === p.revision &&
      p.output?.revision === p.revision;
    db.prepare(
      `INSERT INTO revisions VALUES(?,?,?)
       ON CONFLICT(project,rev) DO UPDATE SET data=excluded.data
       WHERE ? OR json_extract(revisions.data, '$.run.status') IS NOT 'succeeded'
         OR json_extract(revisions.data, '$.edl.revision') IS NOT revisions.rev
         OR json_extract(revisions.data, '$.output.revision') IS NOT revisions.rev`,
    ).run(p.id, p.revision, JSON.stringify(p), Number(published));
    writeProjectViews(p);
  }
}
// This is an insert-only import boundary. Existing projects, cached access
// grants, command IDs and active work remain untouched.
export function insertRecovery(sql: DatabaseSync, versions: Project[]) {
  const last = versions.at(-1);
  if (
    !last ||
    versions.some(
      (p) => p.id !== last.id || !p.output || p.revision !== p.output.revision,
    )
  )
    throw Error("La copia no contiene ediciones completas.");
  const revis = sql.prepare(
    "INSERT INTO revisions(project,rev,data) VALUES(?,?,?)",
  );
  const runs = sql.prepare("INSERT INTO runs(id,data) VALUES(?,?)");
  for (const p of versions) {
    rememberFilm(sql, p.id, p.output);
    revis.run(p.id, p.revision, JSON.stringify(p));
    runs.run(p.run.id, JSON.stringify(p.run));
  }
  for (const o of last.archive?.films ?? []) rememberFilm(sql, last.id, o);
  sql
    .prepare("INSERT INTO projects(id,data) VALUES(?,?)")
    .run(last.id, JSON.stringify(last));
  // The filesystem journal retires its pending marker after this transaction commits.
}

export function registerRecovery(
  versions: Project[],
  notes?: readonly YearNote[],
  beforeCommit?: (db: DatabaseSync) => void,
  contributions?: readonly FamilyEntry[],
  photoAccounts?: readonly PhotoAccountRecord[],
) {
  withRecoveryNotes(
    root,
    db,
    versions.at(-1)!.id,
    notes,
    (insertNotes) =>
      tx(() => {
        insertNotes();
        insertRecovery(db, versions);
        beforeCommit?.(db);
      }),
    { contributions, photoAccounts },
  );
}
export function flushNewWorkspace() {
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
}
export function jobScratch(p: Project) {
  reclaimScratch(db, root);
  return createScratch(db, root, p.id);
}
export function restore() {
  reclaimScratch(db, root);
  tx(() => {
    for (const p of projects()) writeProjectViews(p);
  });
}
const transitions: Record<Status, Status[]> = {
  queued: ["running", "cancelled"],
  running: ["failed", "succeeded", "cancelled"],
  succeeded: [],
  failed: [],
  cancelled: [],
};
function transition(run: Run, to: Status) {
  if (!transitions[run.status].includes(to))
    throw Error("Transición inválida.");
  run.status = to;
}
export const pending = (p: Project) =>
  ["queued", "running"].includes(p.run.status);
function queued(): Run {
  return {
    id: randomUUID(),
    status: "queued",
    stage: "En espera",
    progress: 0,
  };
}
export function albumFilmReceipt(identity: string) {
  const prev = db
    .prepare("SELECT receipt,signature FROM commands WHERE id=?")
    .get("album-film/" + identity);
  if (!prev) return;
  if (prev.signature !== identity) throw Error("La propuesta cambió.");
  return JSON.parse(String(prev.receipt)) as { projectId: string };
}

// Registration is the last step of a cross-album review. The caller holds
// the read transaction on the three notebooks through this commit. Store a
// receipt only, so retrying after a lost response cannot queue a second copy.
export function registerAlbumFilm(
  p: Project,
  identity: string,
  verify: () => void,
  protect: (sql: DatabaseSync) => void,
) {
  return tx(() => {
    verify();
    const previous = albumFilmReceipt(identity);
    if (previous) return previous;
    const key = "album-film/" + identity;
    if (findProject(p.id)) throw Error("El proyecto ya existe.");
    save(p);
    const receipt = { projectId: p.id };
    db.prepare("INSERT INTO revisions VALUES(?,?,?)").run(
      p.id,
      p.revision,
      JSON.stringify(p),
    );
    db.prepare("INSERT INTO commands VALUES(?,?,?)").run(
      key,
      identity,
      JSON.stringify(receipt),
    );
    protect(db);
    return receipt;
  });
}

export function command(raw: unknown, albumVersion?: string) {
  return executeCommand(raw, { albumVersion });
}

// The owner UI can replace a draft. A connected agent must first accept or
// discard the exact proposal the owner reviewed.
export function agentCommand(raw: unknown) {
  return executeCommand(raw, { agent: true });
}

type CommandContext = {
  albumVersion?: string;
  reviewed?: { p: Project; recheck: () => void };
  agent?: boolean;
  voiceNote?: Project["voiceNote"];
};

// An owner can approve a local comparison without publishing a pending edit
// or its private context. A normal save can supersede work. A reviewed save
// must leave concurrent proposals, jobs and the prior verified edit intact.
export function saveReviewedEdit(
  p: Project,
  recheck: () => void,
  draft: Extract<Command, { action: "save" }>["draft"],
  finish: NonNullable<Project["finish"]>,
) {
  return executeCommand(
    {
      action: "save",
      projectId: p.id,
      expectedRevision: p.revision,
      commandId: randomUUID(),
      draft,
      finish,
    },
    { reviewed: { p, recheck } },
  );
}
// Bind this id to the reviewed album before it becomes selectable. A lost
// response or two simultaneous tabs may retry the exact same story. The
// reservation holds only a digest and survives a crash during publication.
export function reserveVoiceNote(
  raw: Extract<Command, { action: "create" }>,
  voiceNote: NonNullable<Project["voiceNote"]>,
) {
  const command = S.decodeUnknownSync(Command, { onExcessProperty: "error" })(
    raw,
  );
  const signature = hash([command, voiceNote]);
  tx(() => {
    const receipt = commandReceipt(command);
    if (!receipt) {
      db.prepare("INSERT OR IGNORE INTO voice_intake VALUES(?,?)").run(
        command.commandId,
        signature,
      );
      const reserved = db
        .prepare("SELECT signature FROM voice_intake WHERE id=?")
        .get(command.commandId);
      if (reserved?.signature !== signature)
        throw Error("Esta historia ya tiene otra selección de fotos.");
      return;
    }
    const saved = get(receipt.projectId).voiceNote;
    if (
      saved?.original !== voiceNote.original ||
      JSON.stringify(saved?.detail) !== JSON.stringify(voiceNote.detail) ||
      JSON.stringify(saved?.cuts) !== JSON.stringify(voiceNote.cuts)
    )
      throw Error(
        "Esta orden ya se usó con otra grabación o con otros cambios de foto.",
      );
  });
  return () => executeCommand(command, { voiceNote });
}
function commandReceipt(a: Command) {
  const seen = db.prepare("SELECT * FROM commands WHERE id=?").get(a.commandId);
  if (seen) {
    if (seen.signature !== hash(a))
      throw Error("Esta orden ya se usó para otra operación.");
    return JSON.parse(String(seen.receipt)) as {
      projectId: string;
      revision: number;
      runId: string;
    };
  }
}
function executeCommand(raw: unknown, context?: CommandContext) {
  const voiceNote = context?.voiceNote;
  const a = S.decodeUnknownSync(context?.agent ? AgentCommand : Command, {
    onExcessProperty: "error",
  })(raw);
  if (a.action === "create") {
    // A lost response can be retried even after the owner disconnects or moves the sources.
    const existing = commandReceipt(a);
    if (existing) return existing;
    if (
      context?.albumVersion !== undefined &&
      albumPreview(a.folderId).version !== context.albumVersion
    )
      throw Error("La carpeta cambió. Revisa de nuevo las fotos y los vídeos.");
    if (
      a.musicId === archivalSilence &&
      (context?.agent ||
        (a.mode ?? "manual") !== "manual" ||
        a.consent ||
        a.limitedUse ||
        a.protectVoices ||
        a.interpretDialogue ||
        a.adaptScore ||
        a.tempo ||
        a.speechLanguage)
    )
      throw Error(
        "El silencio de archivo se elige en Nuevo proyecto, en modo manual y sin análisis de voz.",
      );
    if ((a.musicId === voiceSilence) !== !!voiceNote)
      throw Error("Crea esta película desde Una historia en voz propia.");
    const source = sources().folders.find((f) => f.id === a.folderId);
    if (voiceNote && !source?.familyLocal) throw Error(familyLocalNotice);
    if (source?.familyLocal) {
      if (a.mode && a.mode !== "manual") throw Error(familyLocalNotice);
      const seed = familyFolder(source);
      const requested = a.familySelection && new Set(a.familySelection);
      const files = seed.files.filter(
        (file) => !requested || requested.has(file.split(".")[0]),
      );
      if (
        !files.length ||
        (requested &&
          (requested.size !== a.familySelection!.length ||
            files.length !== requested.size))
      )
        throw Error("La selección de aportes cambió. Vuelve a elegirla.");
      for (const file of files) verifiedFamilyBytes(seed.dir, file);
      const entries = seed.entries?.filter(
        (entry) => !requested || requested.has(entry.sourceHash),
      );
      const id = randomUUID();
      return withRecoveryNotes(
        root,
        db,
        id,
        undefined,
        (insertNotes) => runCommand(a, context, { id, files, insertNotes }),
        { contributions: entries },
        (attached) => {
          // This creation reviewed a named speaker just now. Folder defaults
          // belong to the separate family-folder selection flow.
          if (voiceNote) return entries;
          const current = applyFolderCredits(
            attached,
            "notebook",
            source.id,
            entries,
          );
          const expected = a.familyCreditReview;
          if (
            expected &&
            (expected.length !== files.length ||
              files.some((file, i) => {
                const sum = file.split(".")[0];
                return (
                  expected[i] !==
                  creditReviewId(
                    source.id,
                    sum,
                    current?.find((e) => e.sourceHash === sum)?.credit ?? "",
                  )
                );
              }))
          )
            throw Error(
              "Los créditos familiares cambiaron. Revisa la selección y vuelve a crear el proyecto.",
            );
          return current;
        },
      );
    }
    if (a.familySelection || a.familyCreditReview)
      throw Error("Vuelve a elegir la carpeta familiar.");
  }
  return runCommand(a, context);
}
function runCommand(
  a: Command,
  context?: CommandContext,
  family?: { id: string; files: readonly string[]; insertNotes: () => void },
) {
  return tx(() => {
    const existing = commandReceipt(a);
    if (existing) return existing;
    const intake = db
      .prepare("SELECT signature FROM voice_intake WHERE id=?")
      .get(a.commandId);
    if (intake) {
      if (
        !context?.voiceNote ||
        intake.signature !== hash([a, context.voiceNote])
      )
        throw Error("Esta orden ya se usó para otro relato.");
      db.prepare("DELETE FROM voice_intake WHERE id=?").run(a.commandId);
    }
    let p: Project;
    if (a.action === "create") {
      if (a.finish?.reduceWind)
        throw Error("Elige primero una grabación para reducir el viento.");
      if (a.mode === "automatic" && !a.consent)
        throw Error("Se requiere autorización para los proveedores externos.");
      if (a.mode === "automatic" && !geminiSetting().value)
        throw Error(
          "Configura la clave de Gemini antes de iniciar el modo automático.",
        );
      const interpretDialogue =
        !!a.interpretDialogue && !!a.protectVoices && a.mode !== "fixture";
      if (a.discover && a.mode && a.mode !== "manual")
        throw Error("Las sugerencias previas requieren el modo local.");
      p = {
        ...(a.musicId === archivalSilence ? { localOnly: true } : {}),
        ...(context?.voiceNote ? { voiceNote: context.voiceNote } : {}),
        discover: a.discover || undefined,
        speechLanguage:
          interpretDialogue && a.mode !== "automatic"
            ? a.speechLanguage
            : undefined,
        interpretDialogue,
        adaptScore:
          interpretDialogue &&
          !a.discover &&
          !!a.adaptScore &&
          !!scoreFor(a.musicId),
        format: a.format ?? "wide",
        protectVoices: a.protectVoices === true && a.mode !== "fixture",
        finish: a.finish,
        style: a.style ?? "classic",
        photos: family
          ? family.files.some((name) => familyPhoto.test(name))
          : (a.photos ?? false),
        engine:
          process.env.RENDER_ENGINE === "bloodshot" ? "bloodshot" : "ffmpeg",
        mode: a.mode ?? "manual",
        consent: a.consent ?? false,
        limitedUse: a.mode === "automatic" && a.limitedUse === true,
        tempo: a.tempo,
        id: family?.id ?? randomUUID(),
        ...(family ? { familyLocal: true, familyFiles: family.files } : {}),
        name: a.name.trim(),
        musicId: a.musicId,
        folderId: a.folderId,
        revision: 1,
        updated: Date.now(),
        targetFrames: a.targetFrames,
        run: queued(),
        excluded: [],
      };
      if (!p.name) throw Error("Escribe un nombre.");
      const { dir } = sourcePaths(p);
      if (!family && isFamilyDirectory(dir))
        throw Error("La carpeta familiar cambió. Vuelve a elegirla.");
      family?.insertNotes();
      p.fromGooglePhotos = fromGoogle(dir);
      if (p.mode === "automatic" && p.fromGooglePhotos && !p.limitedUse)
        throw Error(limitedUseNotice);
    } else {
      p = get(a.projectId);
      const reviewed = context?.reviewed;
      if (reviewed) {
        reviewed.recheck();
        if (
          a.action !== "save" ||
          p.run.status !== "succeeded" ||
          p.proposal ||
          hash(reviewed.p) !== hash(p) ||
          (!choosingFirstFilm(p) && !matchesCurrentPublishedEdit(p))
        )
          throw Error("Revisa la película guardada antes de exportar.");
      }
      if (p.revision !== a.expectedRevision)
        throw Error("La edición cambió. Recarga el proyecto.");
      if (
        (a.action === "cancel" ||
          a.action === "retry" ||
          a.action === "reopenStories" ||
          a.action === "finishHere") &&
        p.run.id !== a.runId
      )
        throw Error("El trabajo cambió. Recarga el proyecto.");
      if (
        a.action === "retry" &&
        !["failed", "cancelled"].includes(p.run.status)
      )
        throw Error("Solo puedes reintentar un trabajo fallido o cancelado.");
      if (
        (a.action === "accept" || a.action === "discard") &&
        (!p.proposal || p.proposalId !== a.proposalId)
      )
        throw Error("La propuesta cambió. Recarga el proyecto.");
      // Check in the same transaction as the write, *after* receipt replay.
      // A second client may have proposed an edit at the same revision.
      if (
        (context?.agent || a.action === "direct") &&
        p.proposal &&
        a.action !== "accept" &&
        a.action !== "discard" &&
        a.action !== "cancel"
      )
        throw Error("Revisa o descarta la propuesta pendiente.");
      if (a.action === "cancel") transition(p.run, "cancelled");
      else if (a.action === "reopenStories") {
        const offer = p.firstStoryExport;
        if (!offer || !canReopenStories(p) || !matchesFirstStoryExport(p))
          throw Error(
            "Ya no puedes volver a elegir la historia de esta exportación.",
          );
        // A save from another tab carries only a revision, not a run ID.
        p.revision++;
        p.stories = offer.options.map((story) => ({
          ...story,
          edl: { ...story.edl, revision: p.revision },
        }));
        p.edl = undefined;
        p.chosenStory = undefined;
        if (p.finish?.reduceWind) p.finish = withWind(p.finish, false);
        p.qa = undefined;
        p.changes = undefined;
        p.run = {
          id: randomUUID(),
          status: "succeeded",
          operation: "reopenStories",
          stage: "Elige una historia",
          progress: 100,
        };
      } else {
        if (a.action === "edit" || a.action === "save") {
          if (!p.catalog) throw Error("Falta el catálogo.");
          const first = !!reviewed && choosingFirstFilm(p);
          if (!p.edl && !first) throw Error("Falta el catálogo.");
          const approved = p.edl;
          const prior = { ...p };
          if (a.action === "save" && a.finish) p.finish = a.finish;
          const revision = first ? p.revision : p.revision + 1;
          if (a.action === "edit") p.edl = edit(p.edl!, p.catalog, a);
          else {
            let mark = p.edl?.keptMoment;
            if (
              (a.keepAnswer !== undefined ||
                a.keepShot !== undefined ||
                a.expectedCatalogHash !== undefined) &&
              (!a.expectedCatalogHash ||
                a.expectedCatalogHash !== p.edl?.catalogHash)
            )
              throw Error("El catálogo cambió. Vuelve a revisar el montaje.");
            if (a.keepAnswer) {
              const clip = p.catalog.clips.find(
                (c) => c.clipId === a.keepAnswer!.clipId,
              );
              if (
                a.keepShot !== undefined ||
                !a.keepAnswer.answer ||
                p.mode === "fixture" ||
                !clip ||
                p.evidence?.[clip.clipId]?.provider === "fixture" ||
                !!p.indexErrors?.[clip.clipId] ||
                !canUseOriginalAudio(clip, a.keepAnswer)
              )
                throw Error(answerConflict);
              mark = a.keepAnswer;
            } else if (a.keepShot === null) mark = undefined;
            else if (a.keepShot !== undefined) {
              const pieces = a.draft.acts.flat();
              const shot = pieces[a.keepShot - 1];
              if (!shot)
                throw Error("Elige una toma del montaje para protegerla.");
              mark = keepShot(shot, p.catalog, pieces);
            }
            p.edl = withMoment(
              compile(a.draft, p.catalog, revision),
              p.catalog,
              mark,
            );
          }
          if (a.action === "save")
            approveClosing(
              prior,
              p.edl,
              !!context?.agent || !!reviewed,
              a.closingReview,
            );
          else if (
            !sameCarry(
              carried(approved?.acts.flat() ?? []),
              carried(p.edl.acts.flat()),
            )
          )
            throw Error(ownerCarry);
          if (a.action === "edit" || !a.finish)
            p.finish = compatibleFinish(p, p.edl);
          if (p.edl.durationFrames > editFrameLimit(p))
            throw Error("La selección supera la duración de la pista.");
          p.edl = { ...p.edl, beatsHash: hash(p.grid ?? []) };
          p.revision = revision;
          if (first) p.stories = undefined;
          p.qa = undefined;
          p.changes = undefined;
          p.proposal = undefined;
        } else if (pending(p)) throw Error("Ya hay un trabajo en curso.");
        if (a.action === "finishHere") finishHere(p);
        if (
          a.action === "localAssembly" &&
          (!["failed", "cancelled"].includes(p.run.status) ||
            !readyForAssembly(p))
        )
          throw Error(
            "El montaje local requiere el análisis completo y una primera edición pendiente.",
          );
        if (a.action === "chooseStory") {
          const choice = p.stories?.find((s) => s.id === a.storyId);
          if (
            !p.discover ||
            p.mode !== "manual" ||
            p.edl ||
            !p.catalog ||
            p.run.status !== "succeeded" ||
            a.runId !== p.run.id ||
            !choice ||
            choice.edl.revision !== p.revision ||
            choice.edl.durationFrames !== p.targetFrames
          )
            throw Error(
              "La selección cambió. Vuelve a ver las historias disponibles.",
            );
          const edl = S.decodeUnknownSync(Edl)(choice.edl);
          p.edl = validate(
            a.photoChoices
              ? storyWithPhotos(
                  edl,
                  storyPhotoGroups(edl, p.catalog),
                  a.photoChoices,
                )
              : edl,
            p.catalog,
          );
          if (a.reduceWind) {
            if (!windOption(p, choice))
              throw Error("No se puede reducir el viento en esta historia.");
            p.finish = withWind(
              p.finish ?? {
                color: "natural",
                dissolve: false,
                title: "",
                credit: "",
              },
              true,
            );
          }
          p.chosenStory = choice.kind;
        }
        if (a.action === "scene") {
          if (!p.edl || !p.catalog) throw Error("Falta el montaje.");
          if (p.musicId === archivalSilence) {
            const mix = audioRequest(a.instruction);
            if (mix.mute || mix.sound || mix.muteMusic !== undefined)
              throw Error(archivalSoundNotice);
          }
          p.proposalFinish = undefined;
          p.proposal = suggestScene(p.edl, p.catalog, a.cutId, a.instruction);
          p.proposalId = randomUUID();
          p.proposalSource = "scene";
          p.proposalChanges = p.changes?.filter((c) => c.cutId !== a.cutId);
        }
        if (a.action === "restoreVersion") {
          if (p.proposal)
            throw Error(
              "Acepta o descarta la propuesta pendiente antes de recuperar otra versión.",
            );
          const previous = versionForProposal(p, a.revision);
          if (previous.finish?.reduceWind)
            checkWind(p, previous.edl, previous.finish);
          p.proposal = previous.edl;
          p.proposalId = randomUUID();
          p.proposalSource = "history";
          p.proposalFromRevision = a.revision;
          p.proposalFinish = previous.finish;
          p.proposalChanges = undefined;
        }
        if (a.action === "propose") {
          if (p.proposal)
            throw Error("Revisa o descarta la propuesta pendiente.");
          if (p.edl?.catalogHash !== a.expectedCatalogHash)
            throw Error("El catálogo cambió. Vuelve a revisar el montaje.");
          if (a.expectedEditHash) checkedPhotoEditHash(p, a.expectedEditHash);
          p.proposalEditHash = a.expectedEditHash;
          p.proposalChanges = undefined;
          if (a.reviewAnswerFor) {
            p.proposal = requestedPhotoEdit(p, a, a.reviewAnswerFor);
            p.proposalFinish = p.finish;
          } else {
            p.proposal = proposedEdit(p, a.draft);
            // A still substitution keeps the original technical cuts, including
            // unlocked shots and IDs used by existing review notes.
            if (a.expectedEditHash && p.edl) {
              const saved = p.edl;
              checkPhotoDraft(p, p.proposal.acts);
              if (
                editSnapshot(p.proposal.acts, a.finish ?? p.finish) ===
                editSnapshot(saved.acts, p.finish)
              )
                throw Error(savedEditNotice);
              p.proposal = {
                ...p.proposal,
                acts: p.proposal.acts.map((act, i) =>
                  Arr.map(act, (cut, j) => ({
                    ...saved.acts[i][j],
                    clipId: cut.clipId,
                  })),
                ),
              };
              p.proposalChanges = p.changes;
            }
            // Comparing the same microphone must preserve the saved cut locks.
            if (
              p.edl &&
              fieldMix(p) &&
              hash(clean(p.edl)) === hash(clean(p.proposal))
            ) {
              if (
                editSnapshot(p.proposal.acts, a.finish ?? p.finish) ===
                editSnapshot(p.edl.acts, p.finish)
              )
                throw Error(savedEditNotice);
              p.proposal = { ...p.proposal, acts: p.edl.acts };
            }
            if (p.edl && reorderedShots(p, p.proposal))
              rememberOtherCut(p, p.proposal);
            p.proposalFinish = a.finish ?? compatibleFinish(p, p.proposal);
            checkWind(p, p.proposal, p.proposalFinish);
          }
          p.proposalReviewAnswerFor = a.reviewAnswerFor;
          p.proposalId = randomUUID();
          p.proposalSource = "agent";
        }
        if (a.action === "shorterTarget") {
          if (
            p.edl ||
            a.targetFrames >= p.targetFrames ||
            Object.keys(p.indexErrors ?? {}).length
          )
            throw Error(
              "Solo puedes acortar el objetivo antes del primer montaje y con el análisis completo.",
            );
          p.revision++;
          p.targetFrames = a.targetFrames;
          p.grid = undefined;
          p.proposal = undefined;
          if (p.catalog)
            p.catalog = { ...p.catalog, targetFrames: a.targetFrames };
        }
        if (
          a.action === "retryClip" &&
          !Object.hasOwn(p.indexErrors ?? {}, a.clipId)
        )
          throw Error("El clip no tiene un análisis pendiente.");
        if (a.action === "render" && a.engine) p.engine = a.engine;
        if (a.action === "music") {
          if (a.musicId === archivalSilence || p.musicId === archivalSilence)
            throw Error(
              p.musicId === archivalSilence
                ? archivalSoundNotice
                : "El silencio de archivo se elige al crear un proyecto manual.",
            );
          if (a.musicId === voiceSilence && !p.voiceNote)
            throw Error("Pista no disponible.");
          p.musicId = a.musicId;
          p.adaptScore = false;
          p.tempo = undefined;
          sourceTrack(p.musicId);
          p.revision++;
          p.proposal = undefined;
          p.grid = undefined;
          p.qa = undefined;
          if (p.edl) p.edl = { ...p.edl, revision: p.revision };
        }
        if (a.action === "ingest" || a.action === "index") {
          if (a.action === "ingest" && p.edl?.keptMoment)
            throw Error(momentConflict);
          if (p.archive && !p.archive.originals)
            throw Error(
              "Esta copia solo tiene material de edición. Puedes seguir editando y exportando el montaje.",
            );
          const dir = sourceDirectory(p);
          const names = selectionFiles(dir, p.photos, p);
          if (p.familyLocal)
            for (const name of names) verifiedFamilyBytes(dir, name);
          if (p.archive && p.catalog) {
            const found = new Set(names.map((n) => n.split(".")[0]));
            if (
              !p.archive.originals ||
              p.catalog.clips.some(
                (c) =>
                  (!p.archive?.originalHashes ||
                    p.archive.originalHashes.includes(c.sourceHash)) &&
                  !found.has(c.sourceHash),
              )
            )
              throw Error(
                "Faltan las fuentes de esta copia. Puedes seguir editando y exportando el montaje.",
              );
          }
          rememberLocalAudio(p);
          if (
            a.action === "index" &&
            !p.edl &&
            (p.mode === "automatic" || p.mode === "fixture")
          ) {
            // An explicit refresh replaces the first selection. A retry,
            // shorter target or local assembly cannot use its previous catalog.
            // A refresh still refers to the owner's existing recordings.
            // Pin just the stream choice. No old words or timings are reusable.
            if (p.catalog)
              p.refreshAudio = Object.fromEntries(
                p.catalog.clips
                  .filter((c) => c.hasAudio)
                  .map((c) => [
                    c.sourceHash,
                    {
                      clipId: c.clipId,
                      audioStream: p.evidence?.[c.clipId]?.audioStream,
                    },
                  ]),
              );
            p.catalog = undefined;
            p.excluded = [];
            p.selectionSummary = undefined;
            p.indexErrors = undefined;
            p.evidence = undefined;
          }
        }
        if (
          a.action === "ingest" &&
          !p.archive &&
          !(p.musicId === archivalSilence && p.edl && p.catalog)
        ) {
          p.revision++;
          p.grid = undefined;
          if (!p.localOnly) p.refreshAudio = undefined;
          p.catalog = undefined;
          p.selectionSummary = undefined;
          p.stories = undefined;
          p.chosenStory = undefined;
          p.fieldRecording = undefined;
          p.localAssembly = undefined;
          p.indexErrors = undefined;
          p.evidence = undefined;
          p.edl = undefined;
          p.qa = undefined;
          p.proposal = undefined;
        }
        if (a.action === "accept") {
          if (!p.proposal || p.proposal.revision !== p.revision + 1)
            throw Error("No hay propuesta vigente.");
          if (p.proposalReviewAnswerFor && !("keepAnswer" in a))
            throw Error(ownerAnswerRequired);
          if (p.proposalEditHash) checkedPhotoEditHash(p, p.proposalEditHash);
          if (
            context?.agent &&
            !sameCarry(
              carried(p.edl?.acts.flat() ?? []),
              carried(p.proposal.acts.flat()),
            )
          )
            throw Error(ownerCarry);
          const mark =
            "keepAnswer" in a ? approvedAnswer(p, a) : p.edl?.keptMoment;
          if (p.proposalSource === "history") {
            const previous = versionForProposal(p, p.proposalFromRevision ?? 0);
            if (
              hash([p.proposal, p.proposalFinish]) !==
              hash([previous.edl, previous.finish])
            )
              throw Error("La propuesta cambió. Recarga el proyecto.");
            // A version with no finish explicitly restores the default finish.
            p.finish = p.proposalFinish;
          } else if (p.proposalSource === "agent" && p.proposalFinish) {
            p.finish = p.proposalFinish;
          } else if (p.finish?.reduceWind) {
            p.finish = compatibleFinish(p, p.proposal);
          }
          if (!p.edl || !p.catalog) throw Error("Falta el montaje.");
          const comparing =
            p.proposalSource === "director" ||
            (p.proposalSource === "agent" && reorderedShots(p, p.proposal));
          p.edl = withMoment(p.proposal, p.catalog, mark);
          p.changes = p.proposalChanges;
          // A request after accepting an alternate continues this comparison.
          // A separate manual edit starts a new revision with new choices.
          if (comparing && p.otherCuts?.revision === p.revision)
            p.otherCuts.revision++;
          p.revision++;
          p.proposal = undefined;
          p.qa = undefined;
        }
        if (a.action === "discard") p.proposal = undefined;
        if (!p.edl && p.finish?.reduceWind)
          p.finish = withWind(p.finish, false);
        checkWind(p, p.edl);
        if (a.action !== "discard") {
          checkCarriedSound(p, p.edl);
          checkCarriedSound(p, p.proposal);
        }
        if (pending(p)) {
          transition(p.run, "cancelled");
          saveRun(p.run);
        }
        if (
          a.action !== "discard" &&
          a.action !== "scene" &&
          a.action !== "restoreVersion" &&
          a.action !== "propose"
        ) {
          let operation: string | undefined = a.action;
          // Keep every original cut, including unlocked ones. QA should review
          // historical frames without doing the automatic adjustment on accept.
          if (a.action === "accept" && p.proposalSource === "history")
            operation = "restoreVersion";
          // A photo and answer reviewed together are a manual edit. Keep
          // unrelated unlocked cuts in place during automatic-project QA.
          if (
            a.action === "accept" &&
            ("keepAnswer" in a || p.proposalEditHash)
          )
            operation = "save";
          // Only an explicit alternative may skip the cached director and
          // return a proposal. A first cut can already exist on disk when a
          // worker resumes after a checkpoint or the user retries the export.
          if (a.action === "direct" && !p.edl) operation = "firstDirection";
          if (a.action === "retry") {
            operation = p.run.operation;
            if (Object.keys(p.indexErrors ?? {}).length)
              operation = "retryIndex";
            // A completed index can be followed by a failed direction request.
            // Resuming it must not submit all the clips a second time.
            else if (readyForAssembly(p) && operation !== "localAssembly")
              operation = undefined;
          }
          p.run = {
            ...queued(),
            operation,
            retryClipId: a.action === "retryClip" ? a.clipId : undefined,
          };
          if (a.action === "chooseStory") {
            // Keep the exact offered cuts and audition ranges across updates.
            if (
              p.stories!.length > 1 &&
              !p.output &&
              !p.history?.length &&
              !p.archive &&
              !p.proposal
            )
              p.firstStoryExport = {
                runId: p.run.id,
                edlHash: hash(p.edl),
                options: p.stories!,
              };
            p.stories = undefined;
          }
        }
      }
    }
    p.updated = Date.now();
    // Reviewing or discarding a historical version changes the live project,
    // never the revision snapshots used to construct it.
    const review =
      a.action === "restoreVersion" ||
      a.action === "propose" ||
      (a.action === "discard" &&
        (p.proposalSource === "history" || p.proposalSource === "agent"));
    save(p, !review);
    if (review) writeProjectViews(p);
    const receipt = { projectId: p.id, revision: p.revision, runId: p.run.id };
    db.prepare("INSERT INTO commands VALUES(?,?,?)").run(
      a.commandId,
      hash(a),
      JSON.stringify(receipt),
    );
    return receipt;
  });
}
function saveRun(r: Run) {
  db.prepare("INSERT OR REPLACE INTO runs VALUES(?,?)").run(
    r.id,
    JSON.stringify(r),
  );
}
export function claim(id?: string) {
  return tx(() => {
    const p = projects()
      .filter((p) => !id || id === p.id)
      .reverse()
      .find(
        (p) =>
          p.run.status === "queued" ||
          (p.run.status === "running" && (p.run.lease ?? 0) < Date.now()),
      );
    if (!p) return;
    if (p.run.status === "queued") transition(p.run, "running");
    p.run.attempt = randomUUID();
    p.run.lease = Date.now() + 15000;
    save(p);
    return p;
  });
}
function currentAttempt(p: Project, saved: Project) {
  return (
    // A worker may save progress, never reinstate an earlier cloud policy.
    (!saved.localOnly ||
      (p.localOnly === true &&
        p.mode === "manual" &&
        !p.consent &&
        !p.limitedUse)) &&
    (saved.musicId === archivalSilence) === (p.musicId === archivalSilence) &&
    saved.run.id === p.run.id &&
    saved.run.attempt === p.run.attempt &&
    saved.run.status === "running" &&
    saved.revision === p.revision &&
    (saved.run.lease ?? 0) >= Date.now()
  );
}

// Full recoveries and archival films keep their verified timeline until every
// selected original passes intake. Advance the revision in one transaction
// with the same lease, so a restarted or cancelled worker cannot advance it.
export function startReimportedEdit(p: Project) {
  return tx(() => {
    const saved = get(p.id);
    if (
      !currentAttempt(p, saved) ||
      (!saved.archive?.originals && saved.musicId !== archivalSilence) ||
      saved.run.operation !== "ingest"
    )
      return false;
    p.revision++;
    p.edl = undefined;
    p.qa = undefined;
    p.changes = undefined;
    p.stories = undefined;
    p.chosenStory = undefined;
    p.fieldRecording = undefined;
    if (p.finish?.reduceWind) p.finish = withWind(p.finish, false);
    p.proposal = undefined;
    p.localAssembly = undefined;
    p.run.operation = undefined;
    p.run.lease = Date.now() + 15000;
    save(p, true);
    return true;
  });
}

export function update(
  p: Project,
  terminal?: "failed" | "succeeded",
  checkpoint = false,
) {
  return tx(() => {
    const old = get(p.id);
    if (!currentAttempt(p, old)) return false;
    // A paid answer from an earlier attempt can arrive after this claim.
    if ((p.mode === "automatic" || old.localOnly) && old.usage)
      p.usage = old.usage;
    p.run.lease = Date.now() + 15000;
    if (terminal) transition(p.run, terminal);
    save(p, checkpoint || !!terminal);
    return true;
  });
}

// Worker claims have an attempt ID. Standalone provider calls have no lease.
export function canSendAi(p: Project) {
  if (p.localOnly || p.familyLocal || p.mode !== "automatic" || !p.consent)
    return false;
  const row = db.prepare("SELECT data FROM projects WHERE id=?").get(p.id);
  if (!row) return p.run.attempt === undefined && p.run.status === "running";
  const saved = readProject(row.data);
  return (
    !!p.run.attempt &&
    !saved.localOnly &&
    !saved.familyLocal &&
    saved.mode === "automatic" &&
    !!saved.consent &&
    currentAttempt(p, saved)
  );
}

export function recordAiUsage(
  p: Project,
  entry: NonNullable<Project["usage"]>[number],
) {
  (p.usage ??= []).push(entry);
  if (!p.run.attempt) return;
  // Append to the latest state. A late receipt must never restore cancelled
  // work or replace an edit. Keep the final manifest in sync if already idle.
  tx(() => {
    const saved = get(p.id);
    (saved.usage ??= []).push(entry);
    save(saved, !pending(saved));
  });
}
