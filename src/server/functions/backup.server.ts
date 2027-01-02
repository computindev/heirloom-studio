import { accountCounts } from "../../photo-accounts";
import { changedRecording } from "../media/editing-files";
import { mkdir, realpath, readdir, lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve, sep, isAbsolute } from "node:path";
import { randomUUID } from "node:crypto";
import { backupNoteCount, exportProject } from "../archive/export";
import { projectId, parseManifest, requireArchive } from "../archive/format";
import { boundedText, textHash } from "../archive/files";
import { verifyProject, duplicateProject } from "../archive/restore";
import { root, imports } from "../jobs/db";
import { duplicateStory, exportStory, inspectStory } from "../chapters/backup";
import { ChapterError } from "../chapters";
import type { ArchiveProgress, BackupProgress } from "../../backup-progress";
import type { StoryCopy, BackupChoice } from "./backup";

async function privateDirectory() {
  const home = await realpath(homedir());
  if (
    process.env.HEIRLOOM_BACKUP_ROOT &&
    !isAbsolute(process.env.HEIRLOOM_BACKUP_ROOT)
  )
    throw Error("Elige una ruta absoluta para las copias.");
  const parent = resolve(
    process.env.HEIRLOOM_BACKUP_ROOT || join(home, "Heirloom", "Copias"),
  );
  // A configured private destination may be on a mounted drive. Never
  // create a substitute at that path if the drive is currently missing.
  if (!process.env.HEIRLOOM_BACKUP_ROOT)
    await mkdir(parent, { recursive: true, mode: 0o700 });
  const dir = await realpath(parent);
  if (
    dir !== parent ||
    [resolve("."), root, imports].some(
      (base) => dir === base || dir.startsWith(base + sep),
    )
  )
    throw Error(
      "Usa una carpeta privada fuera del estudio y de la biblioteca.",
    );

  return { dir, home };
}

const recovering = new Set<string>();
const counts = new Map<string, BackupProgress>();
export function backupProgress(id: string) {
  return counts.get(id) ?? null;
}
export async function availableNotes(id: string) {
  try {
    return await backupNoteCount(root, id);
  } catch {
    // Fail closed on notebook errors without disabling ordinary backups.
    return null;
  }
}
export async function saveBackup(choice: BackupChoice) {
  projectId(choice.projectId);
  if (counts.has(choice.projectId))
    return { error: "Ya hay una copia en curso para este proyecto." };
  counts.set(choice.projectId, { kind: "project" });
  const progress: ArchiveProgress = (stage, completed, total) =>
    counts.set(choice.projectId, {
      kind: "project",
      items: { stage, completed, total },
    });
  let written = false;
  try {
    const { home, dir } = await privateDirectory();
    const label =
      "Heirloom-" +
      new Date().toISOString().slice(0, 10) +
      "-v" +
      ("lastVerified" in choice
        ? choice.lastVerified.outputRevision
        : choice.revision) +
      "-" +
      randomUUID().slice(0, 8);
    const path = join(dir, label);
    await exportProject(choice.projectId, path, {
      work: root,
      inputs: imports,
      progress,
      ...("lastVerified" in choice
        ? {
            lastVerified: choice.lastVerified,
            originals: false,
            transcripts: false,
          }
        : {
            originals: choice.originals,
            transcripts: choice.transcripts,
            notes: choice.notesRevision !== undefined,
            contributions: choice.familyRevision !== undefined,
            photoAccounts: choice.accountsRevision !== undefined,
            expected: {
              revision: choice.revision,
              outputId: choice.outputId,
              notesRevision: choice.notesRevision,
              familyRevision: choice.familyRevision,
              accountsRevision: choice.accountsRevision,
            },
          }),
    });
    written = true;
    const result = await verifyProject(path, progress);
    return {
      ...result,
      path: dir.startsWith(home + sep)
        ? "~/" + path.slice(home.length + 1)
        : path,
      folder: basename(path),
    };
  } catch (e) {
    const cause = e as NodeJS.ErrnoException;
    const message = cause.message ?? "";
    if (written)
      return {
        error:
          "La copia no superó la comprobación. Conserva las fuentes y vuelve a intentarlo en otro disco.",
      };
    if (cause.code === "ENOSPC" || message.includes("espacio suficiente"))
      return {
        error:
          "Falta espacio para la copia. Libera espacio o elige otro disco.",
      };
    if (
      message === changedRecording ||
      message.includes("edición cambió") ||
      message.startsWith("Falta una edición terminada") ||
      message.startsWith("Falta el registro de la publicación") ||
      message.startsWith("Las notas cambiaron")
    )
      return { error: message };
    if (message.startsWith("Faltan originales"))
      return {
        error:
          "Faltan originales o cambiaron. Conecta el disco o desmarca los archivos importados.",
      };
    if ("lastVerified" in choice && choice.lastVerified.scope !== "edition")
      return {
        error:
          "No se completó la copia con historial. Comprueba el destino y los archivos de todas las ediciones. Para intentar guardar solo la película indicada, elige «Solo esta exportación y su montaje».",
      };
    return {
      error:
        "No se completó la copia. Comprueba la carpeta de destino, las fuentes y las versiones exportadas.",
    };
  } finally {
    counts.delete(choice.projectId);
  }
}

export async function saveStoryBackup(choice: StoryCopy) {
  const { projectId: id, expectedVersion } = choice;
  projectId(id);
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
    return { error: "Revisa la historia antes de guardarla." };
  if (counts.has(id))
    return { error: "Ya hay una copia en curso para este proyecto." };
  counts.set(id, { kind: "story" });
  let chapter: BackupProgress["chapter"];
  try {
    const { home, dir } = await privateDirectory();
    const folder =
      "Historia-" +
      new Date().toISOString().slice(0, 10) +
      "-" +
      randomUUID().slice(0, 8);
    const path = join(dir, folder);
    // This variant always seals and verifies the entire story before returning.
    const count = await exportStory(
      id,
      path,
      { work: root, inputs: imports },
      (stage, position, total) => {
        chapter = { stage, position, total };
        counts.set(id, { kind: "story", chapter });
      },
      {
        expectedVersion,
        itemProgress(stage, completed, total) {
          counts.set(id, {
            kind: "story",
            chapter,
            items: { stage, completed, total },
          });
        },
      },
    );
    return {
      count,
      folder,
      path: dir.startsWith(home + sep)
        ? "~/" + path.slice(home.length + 1)
        : path,
    };
  } catch (e) {
    if (e instanceof Error && e.message === changedRecording)
      return { error: changedRecording };
    if (e instanceof ChapterError && e.message.startsWith("La historia cambió"))
      return { error: e.message };
    const cause = e as NodeJS.ErrnoException;
    if (
      cause.code === "ENOSPC" ||
      cause.message?.includes("espacio suficiente")
    )
      return {
        error:
          "Falta espacio para la copia. Libera espacio o elige otro disco.",
      };
    return {
      error:
        "No se pudo guardar y comprobar la historia completa. Revisa el disco y las películas de cada capítulo.",
    };
  } finally {
    counts.delete(id);
  }
}

// A folder with conflicting markers cannot safely advertise a scope. Treat
// a symlink, directory or inaccessible marker as present but untrusted.
async function backupKind(path: string) {
  const marker = (name: string) =>
    lstat(join(path, name)).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
  const [single, story] = await Promise.all([
    marker("project.json"),
    marker("story.json"),
  ]);
  if (!story && single?.isFile()) return "project" as const;
  if (!single && story?.isFile()) return "story" as const;
  throw Error("Elige una copia completa.");
}

const validName = (name: string) =>
  !!name &&
  name.length <= 255 &&
  !name.startsWith(".") &&
  !/[\/\\\u0000-\u001f]/.test(name);
async function archiveFolder(folder: string) {
  const { dir } = await privateDirectory();
  requireArchive(validName(folder), "Elige una carpeta de la lista.");
  const path = join(dir, folder);
  requireArchive(
    (await realpath(path)) === path && (await lstat(path)).isDirectory(),
    "Elige una copia local.",
  );
  return path;
}

// The list is loaded only when the owner opens Recovery. Names are the
// immediate children of the configured backup root. No arbitrary input path.
export async function backups() {
  const { dir, home } = await privateDirectory();
  const folders: string[] = [];
  for (const f of await readdir(dir, { withFileTypes: true })) {
    if (!f.isDirectory() || !validName(f.name)) continue;
    if (await backupKind(join(dir, f.name)).catch(() => null))
      folders.push(f.name);
  }
  return {
    path: dir.startsWith(home + sep) ? "~/" + dir.slice(home.length + 1) : dir,
    folders: folders.sort().reverse(),
  };
}

export async function backupSummary(folder: string) {
  const dir = await archiveFolder(folder);
  if ((await backupKind(dir)) === "story")
    return { kind: "story" as const, folder, ...(await inspectStory(dir)) };
  const json = await boundedText(dir, "project.json", 128 * 1024 * 1024);
  const m = parseManifest(json);
  const latest = m.revisions.at(-1)!.output;
  return {
    folder,
    kind: "project" as const,
    digest: textHash(json),
    name: m.name,
    revision: latest.revision,
    outputId: latest.id,
    revisions: m.revisions.length,
    originals: (m.originals?.length ?? 0) + (m.voiceNote?.original ? 1 : 0),
    transcripts: m.includeTranscripts,
    notes: m.notes?.length ?? 0,
    contributions: m.contributions?.length ?? 0,
    ...(m.photoAccounts && { photoAccounts: accountCounts(m.photoAccounts) }),
  };
}

export async function recoverBackup(folder: string, digest: string) {
  if (recovering.has(folder))
    return { error: "Esta copia ya se está recuperando." };
  recovering.add(folder);
  try {
    const dir = await archiveFolder(folder);
    if ((await backupKind(dir)) === "story")
      return { kind: "story" as const, ...(await duplicateStory(dir, digest)) };
    return {
      projectId: await duplicateProject(dir, digest),
      kind: "project" as const,
    };
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (err.code === "ENOSPC" || err.message?.includes("espacio suficiente"))
      return {
        error:
          "Falta espacio para recuperar la película. Libera espacio y vuelve a intentarlo.",
      };
    return {
      error:
        "No se pudo verificar y recuperar la copia completa. Revisa el disco o elige otro respaldo. Tus proyectos siguen intactos.",
    };
  } finally {
    recovering.delete(folder);
  }
}
