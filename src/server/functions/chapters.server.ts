import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { Schema as S } from "effect";
import { editionLabel } from "../../export-state";
import {
  Chapter,
  ChapterFilm,
  currentChapterFilm,
  sameChapterFilm,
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
  reviewStatus,
} from "../chapters";
import { published } from "../chapters/films";
import { library, read, safe } from "../chapters/store";
import { get, projects, root } from "../jobs/db";
import { local } from "./local.server";

const Selection = Chapter.mapFields(({ sha256, ...fields }) => ({
  ...fields,
  expectedSha256: S.optionalKey(sha256),
}));
const RequestProposal = ProposeChapter.mapFields((fields) => ({
  ...fields,
  first: S.optionalKey(Selection),
  next: Selection,
}));
export type ChapterProposal = typeof RequestProposal.Type;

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
  const live = currentChapterFilm(p);
  return publishedChoices(root, p.id).map((film) => {
    const current = sameChapterFilm(live, film);
    return {
      ...film,
      current,
      label:
        editionLabel(film.revision, film.movieId) +
        (current ? " · Actual" : ""),
    };
  });
}

// A returned film can continue a single opening or an approved sequence.
// No private notebook entry, proposed credit or playback permission travels.
export function destinations(input: ChapterFilm) {
  const source = S.decodeUnknownSync(ChapterFilm, {
    onExcessProperty: "error",
  })(input);
  const p = get(source.projectId);
  if (!p.familyLocal || !sameChapterFilm(currentChapterFilm(p), source))
    throw new ChapterError(
      "La exportación del aporte cambió. Vuelve a abrir su película.",
    );
  return library(root, false, (db) => {
    db.exec("BEGIN");
    published(db, source);
    return projects().flatMap((other) => {
      if (other.id === p.id || !S.is(StoryProject)(other.id)) return [];
      const opening = currentChapterFilm(other);
      if (!opening) return [];
      try {
        published(db, opening);
        const { story } = safe(() => read(db, other.id));
        if (story.proposal || story.chapters.some((c) => c.projectId === p.id))
          return [];
        return [
          {
            name: story.chapters.length
              ? other.name + " · " + story.chapters.length + " capítulos"
              : other.name,
            projectId: other.id,
            version: story.version,
            opening: story.chapters.length ? undefined : opening,
          },
        ];
      } catch (error) {
        if (!(error instanceof ChapterError)) throw error;
        return []; // One incompatible publication must not hide the others.
      }
    });
  });
}

export function workspace(input: string) {
  const projectId = S.decodeUnknownSync(StoryProject)(input);
  const opening = editions(get(projectId));
  const review = reviewStatus(root, projectId);
  const story = storySummary(review.story);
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
  return { story, opening, available, notebook: review.notebook };
}

export type ChapterWorkspace = ReturnType<typeof workspace>;

export async function preview(input: ChapterProposal) {
  const { projectId, expectedVersion, first, next } = S.decodeUnknownSync(
    RequestProposal,
    { onExcessProperty: "error" },
  )(input);
  const resolve = ({ expectedSha256, ...selection }: typeof Selection.Type) => {
    const film = publishedChoices(root, selection.projectId).find(
      (f) =>
        f.revision === selection.revision &&
        f.movieId === selection.movieId &&
        (!expectedSha256 || f.sha256 === expectedSha256),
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
