import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { finderInput, finderLimits } from "../../library-finder-contract";
import { findMemories } from "../editorial/finder";
import { readRow, readStore } from "../editorial/year-store";
import type { YearNote } from "../editorial/years";
import { cataloguedProjects, mediaFile, root } from "../jobs/db";
import { local } from "./local.server";

export function searchOwnerLibrary(raw: unknown) {
  local(getRequest());
  setResponseHeader("Cache-Control", "private, no-store");
  const input = finderInput(raw);
  if (!input) return null;
  const projects = cataloguedProjects(finderLimits.projects + 1);
  const search = (notes?: (projectId: string) => readonly YearNote[]) =>
    findMemories(projects, input, notes, (project, clip) => {
      try {
        return !!mediaFile(project, clip.proxyId);
      } catch {
        return false;
      }
    });
  if (!input.includeYearNotes) return search();
  try {
    return readStore(root, (db) =>
      search((id) => readRow(id, db).state.entries),
    );
  } catch {
    return { ...search(), notesUnavailable: true };
  }
}
