import "dotenv/config";
import { ArchiveError } from "../src/server/archive/format";
import { ChapterError } from "../src/server/chapters/store";
import {
  exportStory,
  restoreStory,
  verifyStory,
  warning,
} from "../src/server/chapters/backup";

const help = [
  "Historia aprobada · Copia para su propietario",
  "pnpm chapters export ID_DEL_PROYECTO_DE_APERTURA CARPETA_NUEVA",
  "pnpm chapters verify CARPETA",
  "pnpm chapters restore CARPETA BIBLIOTECA_NUEVA",
  warning,
  "Se omiten las propuestas, las notas, las transcripciones y los permisos de acceso.",
  "La aprobación verifica las películas. La copia editable también requiere ediciones terminadas, tomas de montaje y pistas intactas.",
  "Si la última edición falló o se canceló, se usa la última edición terminada disponible.",
].join("\n");

function progress(stage: string, position: number, total: number) {
  console.log("%s capítulo %d de %d…", stage, position, total);
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === "--help" || command === "-h")
    return console.log(help);
  if (args.some((arg) => !arg || arg.startsWith("-")))
    throw new ChapterError(help);
  if (command === "export" && args.length === 2) {
    console.log(warning);
    console.log(
      "La aprobación verifica las películas. Para recuperar los proyectos también se necesitan los montajes terminados y sus archivos. Se omiten las ediciones fallidas o canceladas.",
    );
    const count = await exportStory(
      args[0],
      args[1],
      {
        work: process.env.WORKSPACE_ROOT || "workspace",
        inputs: process.env.IMPORT_ROOT || "imports",
      },
      progress,
    );
    return console.log("Copia verificada · %d capítulos aprobados", count);
  }
  if (command === "verify" && args.length === 1) {
    const count = await verifyStory(args[0], progress);
    return console.log(
      "Copia verificada · %d capítulos aprobados\n%s",
      count,
      warning,
    );
  }
  if (command === "restore" && args.length === 2) {
    const result = await restoreStory(args[0], args[1], progress);
    return console.log(
      "Historia recuperada en modo local · %d capítulos · Sin permisos de reproducción para otras personas\nProyecto de apertura · %s",
      result.count,
      result.projectId,
    );
  }
  throw new ChapterError(help);
}

try {
  await main();
} catch (error) {
  const e = error as NodeJS.ErrnoException;
  const messages: Record<string, string> = {
    ENOENT: "Falta una carpeta o un archivo necesario.",
    EEXIST: "El destino ya existe. Elige una carpeta nueva.",
    ENOSPC: "Espacio insuficiente en el destino.",
    EACCES: "Acceso denegado a la carpeta o al archivo.",
  };
  // Schema and filesystem errors can include private values or paths.
  console.error(
    messages[e.code ?? ""] ??
      (e instanceof ChapterError || e instanceof ArchiveError
        ? e.message
        : "No se pudo comprobar la historia. Revisa la copia y los proyectos."),
  );
  process.exitCode = 1;
}
