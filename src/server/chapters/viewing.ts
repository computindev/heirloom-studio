import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Schema as S } from "effect";
import { StoryProject, type Chapter } from "../../chapters";
import { CaptionReviewChanged, digest } from "../../tv/contract";
import { reviewCaptions, writeViewingCopy } from "../../tv/library";
import { index, localDirectory } from "../../tv/viewing-copy";
import { newDirectory, seal, sha256 } from "../archive/files";
import { storedOwnerCaptions } from "../owner-captions";
import { root } from "../jobs/db";
import { published } from "./films";
import { ChapterError, ensure, library, read, strict } from "./store";
import { viewingDocuments, type ViewingChapter } from "./viewing-documents";

const updated =
  "La pista local cambió. Revisa los subtítulos antes de preparar otra copia.";
const positive = S.Int.check(S.isGreaterThan(0));
const choice = {
  projectId: StoryProject,
  expectedVersion: S.Natural,
  count: positive,
};
const Selection = S.Struct(choice);
export type ViewingSelection = typeof Selection.Type;
const Deliver = S.Struct({
  ...choice,
  permanent: S.Literal(true),
  tracks: S.Array(
    S.NullOr(S.Struct({ generation: positive, captionSha256: digest })),
  ),
});
export type ViewingRequest = typeof Deliver.Type;

// Only approved prefixes are playable. Keep the same edition selected in
// Studio even if the project now has a more recent film or a pending edit.
function approved(
  { projectId, expectedVersion, count }: ViewingSelection,
  copied?: ViewingChapter[],
) {
  return library(root, false, (db) => {
    db.exec("BEGIN");
    const { story } = read(db, projectId);
    ensure(story.version === expectedVersion && count <= story.chapters.length);
    const selected = story.chapters.slice(0, count);
    for (const [i, item] of selected.entries()) {
      published(db, item);
      // Read every selected publication and consent pin in the same snapshot.
      // An edit to chapter one during a later copy must stop delivery.
      const chapter = copied?.[i];
      if (chapter?.track) {
        const current = storedOwnerCaptions(db, {
          projectId: item.projectId,
          revision: item.revision,
          artifactId: item.movieId,
          sha256: item.sha256,
        });
        ensure(
          current.generation === chapter.generation &&
            isDeepStrictEqual(current.track, chapter.track),
          updated,
        );
      }
    }
    return selected;
  });
}

const edition = (c: Chapter) => ({
  project: c.projectId,
  revision: c.revision,
  artifactId: c.movieId,
  sha256: c.sha256,
});
export async function reviewViewingTracks(input: ViewingSelection) {
  const selection = S.decodeUnknownSync(Selection, strict)(input);
  const chapters = approved(selection);
  const result = [];
  for (const chapter of chapters)
    result.push(await reviewCaptions(edition(chapter), "story"));
  ensure(isDeepStrictEqual(chapters, approved(selection)));
  return result;
}

const preparing = new Set<string>();
export async function saveViewingCopy(
  input: ViewingRequest,
  signal: AbortSignal,
) {
  const request = S.decodeUnknownSync(Deliver, strict)(input);
  const { projectId, tracks } = request;
  const chapters = approved(request);
  ensure(tracks.length === chapters.length);
  ensure(
    !preparing.has(projectId),
    "Ya se está preparando una copia de esta historia.",
  );
  preparing.add(projectId);
  try {
    // Keep the transport folder separate from backups and scratch files.
    const parent = await localDirectory(join(root, "Historias para otra casa"));
    const batch = randomUUID().slice(0, 8);
    const folder = join(parent, "Historia-" + batch);
    const scratch = await mkdtemp(join(root, ".viewing-"));
    try {
      await newDirectory(folder, async (dir) => {
        const delivered: ViewingChapter[] = [];
        const sums = new Map<string, string>();
        for (const [i, c] of chapters.entries()) {
          signal.throwIfAborted();
          const selection = tracks[i];
          const saved =
            selection && (await reviewCaptions(edition(c), "story"));
          if (
            selection &&
            (!saved ||
              selection.generation !== saved.generation ||
              selection.captionSha256 !== saved.captionSha256)
          )
            throw new CaptionReviewChanged();
          const entry = String(i + 1).padStart(2, "0") + "-" + batch;
          const target = join(dir, entry);
          const copy = await writeViewingCopy(
            scratch,
            {
              ...edition(c),
              // TV labels allow 100 characters. The player and printed credits keep the full title.
              title: c.title
                .trim()
                .slice(0, 100)
                .replace(/[\ud800-\udbff]$/u, "")
                .trim(),
              cover: 0,
              chapters: [],
              subtitles: !!selection,
              ...(selection
                ? {
                    ownerCaptionGeneration: selection.generation,
                    captionSha256: selection.captionSha256,
                  }
                : {}),
            },
            target,
            signal,
            { kind: "story" },
          );
          for (const file of copy.files)
            sums.set(entry + "/" + file.name, file.sha256);
          sums.set(
            entry + "/" + index,
            await sha256(join(target, index), signal),
          );
          delivered.push({
            entry,
            title: c.title,
            credit: c.credit,
            frames: copy.frames,
            track: saved?.track,
            generation: saved?.generation,
          });
        }
        await seal(dir, viewingDocuments(delivered), sums);
        ensure(isDeepStrictEqual(chapters, approved(request, delivered)));
        signal.throwIfAborted();
      });
      return { folder };
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  } catch (error) {
    if (error instanceof CaptionReviewChanged) throw new ChapterError(updated);
    if (error instanceof ChapterError) throw error;
    throw new ChapterError(
      "No se pudo preparar la copia. Revisa las películas y el espacio libre.",
    );
  } finally {
    preparing.delete(projectId);
  }
}
