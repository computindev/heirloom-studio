import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { Schema as S } from "effect";
import {
  Chapter,
  StoryProject,
  ProposeChapter,
  type DecideChapter,
  type LivingStory,
} from "../../chapters";
import type { Project } from "../../schemas/commands";
import {
  ChapterError,
  decideChapter,
  proposeChapter,
  publishedChoices,
  readStory,
} from "../chapters";
import { get, projects, root } from "../jobs/db";
import { local } from "./local.server";

const Selection = Chapter.mapFields(({ sha256, ...fields }) => fields);
const RequestProposal = ProposeChapter.mapFields((fields) => ({
  ...fields,
  first: S.optionalKey(Selection),
  next: Selection,
}));
export type ChapterProposal = typeof RequestProposal.Type;

function chapterSummary({ projectId, revision, title, credit }: Chapter) {
  return { projectId, revision, title, credit };
}

function storySummary({ projectId, version, chapters, proposal }: LivingStory) {
  return {
    projectId,
    version,
    chapters: chapters.map(chapterSummary),
    proposal: proposal && {
      id: proposal.id,
      first: proposal.first && chapterSummary(proposal.first),
      next: chapterSummary(proposal.next),
    },
  };
}

function currentExports(p: Project) {
  const choices = publishedChoices(root, p.id);
  const current =
    p.run.status === "succeeded" &&
    !p.proposal &&
    p.edl?.revision === p.revision &&
    choices.find(
      (f) => f.revision === p.revision && f.movieId === p.output?.id,
    );
  return { current, choices };
}

export function workspace(input: string) {
  const projectId = S.decodeUnknownSync(StoryProject)(input);
  const p = get(projectId);
  const story = storySummary(readStory(root, projectId));
  const { choices, current } = currentExports(p);
  const occupied = new Set([
    projectId,
    ...story.chapters.map((c) => c.projectId),
  ]);
  const opening = choices.map(({ movieId, revision }, index) => {
    const isCurrent =
      current && current.movieId === movieId && current.revision === revision;
    return {
      movieId,
      revision,
      current: !!isCurrent,
      label:
        "Versión " +
        revision +
        (isCurrent ? " · Actual" : " · Exportación " + (index + 1)),
    };
  });
  const available = current
    ? projects().flatMap((other) => {
        if (occupied.has(other.id) || !S.is(StoryProject)(other.id)) return [];
        const { current: film } = currentExports(other);
        return film
          ? [
              {
                projectId: film.projectId,
                movieId: film.movieId,
                revision: film.revision,
                name: other.name,
              },
            ]
          : [];
      })
    : [];
  return { story, opening, available, canPropose: !!current };
}

export type ChapterWorkspace = ReturnType<typeof workspace>;

export async function preview(input: ChapterProposal) {
  const { projectId, expectedVersion, first, next } = S.decodeUnknownSync(
    RequestProposal,
    { onExcessProperty: "error" },
  )(input);
  const resolve = (selection: typeof Selection.Type) => {
    const film = publishedChoices(root, selection.projectId).find(
      (f) =>
        f.revision === selection.revision && f.movieId === selection.movieId,
    );
    if (!film)
      throw new ChapterError(
        "La exportación cambió. Actualiza las películas y vuelve a elegir.",
      );
    return { ...selection, ...film };
  };
  return storySummary(
    await proposeChapter(root, {
      projectId,
      expectedVersion,
      ...(first && { first: resolve(first) }),
      next: resolve(next),
    }),
  );
}

export async function decide(input: DecideChapter) {
  return storySummary(await decideChapter(root, input));
}

export async function privateChapterResponse<A>(
  operation: () => A | Promise<A>,
) {
  setResponseHeader("Cache-Control", "private, no-store");
  setResponseHeader("Cross-Origin-Resource-Policy", "same-origin");
  try {
    local(getRequest());
    return { ok: true as const, value: await operation() };
  } catch (error) {
    return {
      ok: false as const,
      error:
        error instanceof ChapterError
          ? error.message
          : "No se pudo acceder a los capítulos de esta historia.",
    };
  }
}
