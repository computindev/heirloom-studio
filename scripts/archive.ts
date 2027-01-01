import "dotenv/config";
import { exportProject } from "../src/server/archive/export";
import { restoreProject, verifyProject } from "../src/server/archive/restore";

const help = [
  "Copia privada de un proyecto terminado",
  "pnpm archive export ID CARPETA_NUEVA [--include-transcripts] [--include-originals] [--include-notes] [--include-contributions]",
  "pnpm archive verify CARPETA",
  "pnpm archive restore CARPETA RECUPERACION_NUEVA",
  "--include-contributions incluye créditos, relatos y aclaraciones familiares sin cifrar.",
  "--include-notes añade las notas privadas de las fuentes de este proyecto, incluidas las excluidas de sugerencias. Se guardan sin cifrar.",
  "--include-transcripts incluye el texto privado completo de los clips con voz seleccionada y los subtítulos disponibles.",
  "--include-originals incluye los archivos importados, que pueden ser conversiones de Fotos.",
].join("\n");
const familySummary = (count: number) =>
  count ? " · Aportes familiares sin cifrar: " + count : "";
async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "--help" || command === "-h" || !command)
    return console.log(help);
  if (command === "verify" && args.length === 1) {
    const r = await verifyProject(args[0]);
    return console.log(
      "Copia verificada · %d revisiones · %d archivos · Notas privadas sin cifrar: %d%s",
      r.revisions,
      r.files,
      r.notes,
      familySummary(r.contributions),
    );
  }
  if (command === "restore" && args.length === 2) {
    const r = await restoreProject(args[0], args[1]);
    return console.log(
      "Proyecto recuperado en modo local · %d revisiones · Notas privadas: %d · Sugerencias en Inicio desactivadas%s",
      r.revisions,
      r.notes,
      familySummary(r.contributions),
    );
  }
  const [id, dest, ...flags] = args;
  if (
    command === "export" &&
    id &&
    dest &&
    flags.every((f) =>
      [
        "--include-transcripts",
        "--include-originals",
        "--include-notes",
        "--include-contributions",
      ].includes(f),
    )
  ) {
    const r = await exportProject(id, dest, {
      work: process.env.WORKSPACE_ROOT || "workspace",
      inputs: process.env.IMPORT_ROOT || "imports",
      transcripts: flags.includes("--include-transcripts"),
      notes: flags.includes("--include-notes"),
      contributions: flags.includes("--include-contributions"),
      originals: flags.includes("--include-originals"),
    });
    return console.log(
      "Copia privada terminada · %d revisiones · %d archivos · Notas privadas sin cifrar: %d%s",
      r.revisions,
      r.files,
      r.notes,
      familySummary(r.contributions),
    );
  }
  throw Error(help);
}
try {
  await main();
} catch (error) {
  const e = error as NodeJS.ErrnoException;
  const errors: Record<string, string> = {
    ENOENT: "Falta una carpeta o un archivo necesario.",
    EEXIST: "El destino ya existe. Elige una carpeta nueva.",
    ENOSPC: "Espacio insuficiente en el destino.",
    EACCES: "Acceso denegado a la carpeta o al archivo.",
  };
  const reason =
    errors[e.code ?? ""] ??
    (e.name === "Error" && !e.message.includes("/") && e.message.length < 650
      ? e.message
      : "El proyecto o la copia no se pudo validar.");
  console.error(reason);
  process.exitCode = 1;
}
