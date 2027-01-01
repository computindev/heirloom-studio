import type { Project } from "./schemas/commands";

export function editionLabel(revision: number, movieId: string) {
  return "Versión " + revision + " · Copia " + movieId.slice(0, 10);
}

export const frameClock = (frames: number) =>
  [Math.floor(frames / 1800), Math.floor(frames / 30) % 60]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");

// A new edit and its finished film arrive separately. Even re-exporting
// the same revision can leave an older file in the player for a while.
export function exportStatus(p: Project, drafting: boolean) {
  const output = p.output;
  if (!output) return;
  if (output.revision !== p.revision) return "Exportación anterior";
  if (
    p.run.status !== "succeeded" ||
    p.edl?.revision !== output.revision ||
    !output.receipt?.final.passed
  )
    return "Última exportación";
  return drafting ? "Sin el borrador" : "Lista para ver";
}
