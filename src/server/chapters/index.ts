// One private story per opening project. Every approval appends a single
// project, so earlier approved versions remain available as ordered prefixes.
// The version advances for previews and dismissals too. Only the most recent
// decision can be retried, and dismissal forgets the proposed title and credit.
// The local backup CLI copies only story.chapters and their projects.
// It remaps IDs on restore. No proposal or permission travels.
import { isDeepStrictEqual } from "node:util";
import { Schema as S } from "effect";
import {
  DecideChapter,
  ProposeChapter,
  type LivingStory,
} from "../../chapters";
import { readStore, readRow } from "../editorial/year-store";
import { hash } from "../editorial/bounds";
import { ChapterError } from "./store";
import { previewId, published, verify } from "./films";
import { ensure, library, ordered, read, safe, save, strict } from "./store";

export { publishedChoices } from "./films";
export { ChapterError } from "./store";

export function readStory(work: string, projectId: string): LivingStory {
  return library(work, false, (db) => read(db, projectId).story);
}

const changedNotebook =
  "Cambiaron las notas o los permisos de los cuadernos. Descarta esta propuesta y vuelve a revisar las fotos.";

// The chapter record holds one equality check for its pending review. It
// contains no source IDs, labels or permissions. Hold the private snapshot
// through the jobs commit so a simultaneous withdrawal cannot slip past it.
function withNotebooks<T>(
  work: string,
  opening: string,
  next: string,
  operation: (check: string) => T,
) {
  return readStore(work, (db) => {
    let check: string;
    try {
      ensure(db);
      db.exec("BEGIN");
      const states = [opening, next].map((id) => {
        const { state, revision } = readRow(id, db);
        ensure(state.home && state.albumEvents?.length);
        const allowed = new Set(state.albumEvents);
        return [
          id,
          revision,
          state.entries.filter((n) => allowed.has(n.sourceHash)),
          state.dismissed,
        ];
      });
      check = hash(states);
    } catch {
      throw new ChapterError(changedNotebook);
    }
    return operation(check);
  });
}

function guarded<T>(
  work: string,
  story: LivingStory,
  expected: string | undefined,
  operation: () => T,
) {
  if (!expected) return operation();
  return withNotebooks(
    work,
    story.projectId,
    story.proposal!.next.projectId,
    (check) => {
      ensure(hash([story.proposal!.id, check]) === expected, changedNotebook);
      return operation();
    },
  );
}

function notebookStatus(
  work: string,
  story: LivingStory,
  notebookCheck?: string,
) {
  if (!notebookCheck) return;
  try {
    return guarded(work, story, notebookCheck, () => "active" as const);
  } catch {
    return "expired" as const;
  }
}

export function reviewStatus(work: string, id: string) {
  return library(work, false, (db) => {
    const { story, notebookCheck } = read(db, id);
    return { story, notebook: notebookStatus(work, story, notebookCheck) };
  });
}

export async function proposeChapter(
  work: string,
  input: ProposeChapter,
  recheckSelection?: () => void,
): Promise<LivingStory> {
  const { projectId, expectedVersion, first, next } = safe(() =>
    S.decodeUnknownSync(ProposeChapter, strict)(input),
  );
  const version = expectedVersion + 1;
  const prepare = (story: LivingStory) => {
    if (
      story.version === version &&
      story.proposal &&
      isDeepStrictEqual(story.proposal.first, first) &&
      isDeepStrictEqual(story.proposal.next, next)
    )
      return;
    ensure(story.version === expectedVersion && !story.proposal);
    return ordered(story, { first, next });
  };
  const plan = library(work, false, (db) => {
    const story = read(db, projectId).story;
    const films = prepare(story);
    return { story, films, id: films && previewId(db, version, films) };
  });
  if (!plan.films) return plan.story;
  const recheck = await verify(work, plan.films);
  const commit = (notebookCheck?: string) =>
    library(work, true, (db) => {
      const story = read(db, projectId).story;
      const films = prepare(story);
      if (!films) return story;
      const id = previewId(db, version, films);
      ensure(id === plan.id);
      recheck();
      recheckSelection?.();
      const proposal = first ? { id, first, next } : { id, next };
      return save(
        db,
        { ...story, version, proposal },
        { notebookCheck: notebookCheck && hash([id, notebookCheck]) },
      );
    });
  return recheckSelection
    ? withNotebooks(work, projectId, next.projectId, commit)
    : commit();
}

export async function decideChapter(
  work: string,
  input: DecideChapter,
): Promise<LivingStory> {
  const command = safe(() => S.decodeUnknownSync(DecideChapter, strict)(input));
  const { projectId, expectedVersion, proposalId, decision } = command;
  const approve = decision === "approve";
  function check(story: LivingStory) {
    ensure(
      story.version === expectedVersion && story.proposal?.id === proposalId,
    );
    return ordered(story);
  }
  // Recovery from a lost response must also work after a disk is disconnected.
  const current = library(work, false, (db) => {
    const { story, last, notebookCheck } = read(db, projectId);
    if (isDeepStrictEqual(last, command)) return { story };
    const films = check(story);
    if (approve)
      ensure(
        previewId(db, story.version, films) === proposalId,
        "Esta vista previa caducó. Descarta la propuesta y prepara una nueva.",
      );
    return { story, films, notebookCheck };
  });
  if (!current.films) return current.story;
  const recheck = approve ? await verify(work, current.films) : undefined;
  return guarded(
    work,
    current.story,
    approve ? current.notebookCheck : undefined,
    () =>
      library(work, true, (db) => {
        const { story, last, notebookCheck } = read(db, projectId);
        if (isDeepStrictEqual(last, command)) return story;
        const orderedFilms = check(story);
        if (recheck) {
          ensure(previewId(db, story.version, orderedFilms) === proposalId);
          recheck();
        }
        const expired =
          !approve && notebookStatus(work, story, notebookCheck) === "expired";
        return save(
          db,
          {
            projectId,
            version: story.version + 1,
            chapters: approve ? orderedFilms : story.chapters,
          },
          { last: command, expiredNotebookDismissal: expired || undefined },
        );
      }),
  );
}

// Server-only for the local owner's player. Never serialize this path or turn
// chapter membership into a grant for an agent or a paired display.
export async function resolveChapter(
  work: string,
  projectId: string,
  index: number,
  proposalId?: string,
  deliver?: (file: string, sha: string) => Promise<string>,
): Promise<string> {
  const select = () =>
    library(work, false, (db) => {
      const { story, notebookCheck } = read(db, projectId);
      if (proposalId !== undefined) {
        ensure(proposalId === story.proposal?.id);
        guarded(work, story, notebookCheck, () => {});
      }
      const films = proposalId ? ordered(story) : story.chapters;
      const film = films[index];
      ensure(Number.isSafeInteger(index) && film);
      published(db, film);
      return film;
    });
  const film = select();
  const recheck = await verify(work, [film]);
  const ready = deliver && (await deliver(safe(recheck), film.sha256));
  ensure(isDeepStrictEqual(film, select()));
  const path = safe(recheck);
  return ready ?? path;
}
