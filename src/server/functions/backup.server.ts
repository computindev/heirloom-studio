import { mkdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { exportProject } from "../archive/export";
import { projectId } from "../archive/format";
import { verifyProject } from "../archive/restore";
import { root, imports } from "../jobs/db";
import type { BackupChoice } from "./backup";

const working = new Set<string>();
export async function saveBackup(choice: BackupChoice) {
  projectId(choice.projectId);
  if (working.has(choice.projectId))
    return { error: "Ya hay una copia en curso para este proyecto." };
  working.add(choice.projectId);
  let written = false;
  try {
    const home = await realpath(homedir());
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
      return {
        error: "Usa una carpeta privada fuera del estudio y de la biblioteca.",
      };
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
      expected: { revision: choice.revision, outputId: choice.outputId },
    });
    written = true;
    const result = await verifyProject(path);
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
    if (message.includes("edición cambió")) return { error: message };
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
    working.delete(choice.projectId);
  }
}
