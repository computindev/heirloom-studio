import { mkdir, realpath, readdir, lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve, sep, isAbsolute } from "node:path";
import { randomUUID } from "node:crypto";
import { backupNoteCount, exportProject } from "../archive/export";
import { projectId, parseManifest, requireArchive } from "../archive/format";
import { boundedText, textHash } from "../archive/files";
import { verifyProject, duplicateProject } from "../archive/restore";
import { root, imports } from "../jobs/db";
import type { BackupChoice } from "./backup";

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

const working = new Set<string>();
const counts = new Map<
  string,
  { stage: string; completed: number; total: number }
>();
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
  if (working.has(choice.projectId))
    return { error: "Ya hay una copia en curso para este proyecto." };
  working.add(choice.projectId);
  const progress = (stage: string, completed: number, total: number) =>
    counts.set(choice.projectId, { stage, completed, total });
  let written = false;
  try {
    const { home, dir } = await privateDirectory();
    const label =
      "Heirloom-" +
      new Date().toISOString().slice(0, 10) +
      "-v" +
      choice.revision +
      "-" +
      randomUUID().slice(0, 8);
    const path = join(dir, label);
    await exportProject(choice.projectId, path, {
      work: root,
      inputs: imports,
      originals: choice.originals,
      transcripts: choice.transcripts,
      notes: choice.notesRevision !== undefined,
      progress,
      expected: {
        revision: choice.revision,
        outputId: choice.outputId,
        notesRevision: choice.notesRevision,
      },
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
      message.includes("edición cambió") ||
      message.startsWith("Las notas cambiaron")
    )
      return { error: message };
    if (message.startsWith("Faltan originales"))
      return {
        error:
          "Faltan originales o cambiaron. Conecta el disco o desmarca los archivos importados.",
      };
    return {
      error:
        "No se completó la copia. Comprueba la carpeta de destino, las fuentes y las versiones exportadas.",
    };
  } finally {
    counts.delete(choice.projectId);
    working.delete(choice.projectId);
  }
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
    const manifest = await lstat(join(dir, f.name, "project.json")).catch(
      () => null,
    );
    if (manifest?.isFile()) folders.push(f.name);
  }
  return {
    path: dir.startsWith(home + sep) ? "~/" + dir.slice(home.length + 1) : dir,
    folders: folders.sort().reverse(),
  };
}

export async function backupSummary(folder: string) {
  const dir = await archiveFolder(folder);
  const json = await boundedText(dir, "project.json", 128 * 1024 * 1024);
  const m = parseManifest(json);
  return {
    folder,
    digest: textHash(json),
    name: m.name,
    revision: m.revisions.at(-1)!.edl.revision,
    revisions: m.revisions.length,
    originals: m.originals?.length ?? 0,
    transcripts: m.includeTranscripts,
    notes: m.notes?.length ?? 0,
  };
}

export async function recoverBackup(folder: string, digest: string) {
  const key = "restore-" + folder;
  if (working.has(key)) return { error: "Esta copia ya se está recuperando." };
  working.add(key);
  try {
    return {
      projectId: await duplicateProject(await archiveFolder(folder), digest),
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
    working.delete(key);
  }
}
