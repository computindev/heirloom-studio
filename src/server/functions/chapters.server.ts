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

function editionLabel(revision: number, movieId: string) {
  return "Versión " + revision + " · Copia " + movieId.slice(0, 10);
}

function chapterSummary({
  projectId,
  revision,
  movieId,
  title,
  credit,
}: Chapter) {
  return {
    projectId,
    revision,
    title,
    credit,
    edition: editionLabel(revision, movieId),
  };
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

function editions(p: Project) {
  return publishedChoices(root, p.id).map(({ movieId, revision }) => {
    const current =
      p.run.status === "succeeded" &&
      !p.proposal &&
      p.edl?.revision === revision &&
      p.revision === revision &&
      p.output?.id === movieId;
    return {
      movieId,
      revision,
      current,
      label: editionLabel(revision, movieId) + (current ? " · Actual" : ""),
    };
  });
}

export function workspace(input: string) {
  const projectId = S.decodeUnknownSync(StoryProject)(input);
  const opening = editions(get(projectId));
  const story = storySummary(readStory(root, projectId));
  const occupied = new Set([
    projectId,
    ...story.chapters.map((c) => c.projectId),
  ]);
  const available = opening.length
    ? projects().flatMap((other) => {
        if (occupied.has(other.id) || !S.is(StoryProject)(other.id)) return [];
        const choices = editions(other);
        return choices.length
          ? [{ projectId: other.id, name: other.name, choices }]
          : [];
      })
    : [];
  return { story, opening, available };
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
