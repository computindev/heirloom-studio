import { Schema as S } from "effect";
import { lengthOf } from "./arrange";
import { checkedDraft, type EditStep } from "./draft";
import { Finish, type Project } from "./schemas/commands";
import { Draft, KeptMoment } from "./schemas/contracts";

const Step = S.Struct({
  selection: S.Natural,
  closingReview: S.optionalKey(S.String.check(S.isPattern(/^[0-9a-f]{64}$/))),
  durationFrames: S.Natural,
  keptMoment: S.NullOr(KeptMoment),
  finish: Finish,
  acts: Draft.fields.acts,
});
const File = S.Struct({
  format: S.Literal("heirloom-private-edit-v1"),
  projectId: S.NonEmptyString,
  revision: S.Natural,
  catalogHash: S.NonEmptyString,
  current: Step,
  previous: S.optionalKey(Step),
});
export const draftFileLimit = 1024 * 1024;
export class DraftFileError extends Error {}
export const invalidDraftFile =
  "No se pudo leer esta copia de montaje. Elige un archivo de borrador de Heirloom válido.";
export const staleDraftFile =
  "El proyecto, la versión o el catálogo han cambiado. Se conserva el montaje abierto.";

export function writeDraftFile(
  p: Project,
  current: EditStep,
  previous?: EditStep,
) {
  function step({ edit, selection }: EditStep): typeof Step.Type {
    return {
      selection,
      ...(edit.closingReview && { closingReview: edit.closingReview }),
      durationFrames: edit.acts.flat().reduce((n, cut) => n + lengthOf(cut), 0),
      keptMoment: edit.keptMoment ?? null,
      finish: edit.finish,
      acts: edit.acts,
    };
  }
  // The schema selects only editing fields. Never serialize history entries,
  // source descriptions, filenames, transcripts or creative requests.
  const file = S.decodeUnknownSync(File)({
    format: "heirloom-private-edit-v1",
    projectId: p.id,
    revision: p.revision,
    catalogHash: p.edl?.catalogHash,
    current: step(current),
    ...(previous ? { previous: step(previous) } : {}),
  });
  checkedCopy(p, file);
  return JSON.stringify(file);
}

export type DraftCopy = { current: EditStep; previous?: EditStep };
export function readDraftFile(p: Project, raw: string): DraftCopy {
  if (raw.length > draftFileLimit) throw new DraftFileError(invalidDraftFile);
  let file: typeof File.Type;
  try {
    file = S.decodeUnknownSync(File)(JSON.parse(raw));
  } catch {
    throw new DraftFileError(invalidDraftFile);
  }
  return checkedCopy(p, file);
}

function checkedCopy(p: Project, file: typeof File.Type): DraftCopy {
  if (
    file.projectId !== p.id ||
    p.catalog?.projectId !== p.id ||
    file.revision !== p.revision ||
    p.edl?.revision !== p.revision ||
    file.catalogHash !== p.edl?.catalogHash
  )
    throw new DraftFileError(staleDraftFile);

  function step(value: typeof Step.Type): EditStep {
    const edit = checkedDraft(p, {
      ...value,
      revision: file.revision,
      catalogHash: file.catalogHash,
    });
    if (!edit || value.selection >= edit.acts.flat().length)
      throw new DraftFileError(invalidDraftFile);
    return { edit, selection: value.selection };
  }
  return {
    current: step(file.current),
    ...(file.previous ? { previous: step(file.previous) } : {}),
  };
}
