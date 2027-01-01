import type { Project } from "../schemas/commands";

// Compare the visible edit, not only its number. A proposal and a retry
// both change the available actions without bumping the revision.
export const projectSignal = (p: Project) =>
  JSON.stringify([
    p.revision,
    p.updated,
    p.run.id,
    p.run.status,
    p.proposalId,
    p.output?.revision,
    p.output?.id,
    p.output?.receipt?.final.sha256,
    p.edl?.catalogHash,
  ]);
