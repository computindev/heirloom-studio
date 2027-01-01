import type { Project } from "./schemas/commands";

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
