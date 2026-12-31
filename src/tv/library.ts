import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  constants,
  statSync,
  mkdirSync,
  unlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { copyFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { captionFile, captionsFor } from "../captions";
import type { Project } from "../schemas/commands";
import { portableOutput } from "../server/archive/format";
import { textHash } from "../server/archive/files";
import {
  artifact,
  get,
  inside,
  projects,
  root,
  mediaFile,
} from "../server/jobs/db";
import { hash } from "../server/editorial/bounds";
import { fingerprint } from "../server/media/ingest";
import { ff } from "../server/media/process";
import type { Candidate, Publication, Publish } from "./contract";
import { lightCopy } from "./rendition";

type Output = NonNullable<Project["output"]>;
type Retained = { output: Output; origin: "studio" | "ledger" | "archive" };
type Selection = Pick<
  Publish,
  "project" | "revision" | "artifactId" | "sha256" | "captionSha256"
> & {
  subtitles?: boolean;
};
const key = (o: Pick<Output, "revision" | "id">) =>
  "r" + o.revision + "-" + o.id;
const snapshots = new DatabaseSync(join(root, "jobs.sqlite"), {
  readOnly: true,
});
const previous = snapshots.prepare(
  "SELECT data FROM revisions WHERE project=? AND rev=?",
);
const publications =
  snapshots
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='published_films'",
    )
    .get() &&
  snapshots.prepare(
    "SELECT rev,movie,data FROM published_films WHERE project=? ORDER BY rev DESC",
  );

function retained(live: Project) {
  const films = new Map<string, Retained>();
  for (const output of [live.output, ...(live.history ?? [])]) {
    if (output) films.set(key(output), { output, origin: "studio" });
  }
  // A publication can outlive the short comparison menu. Never enumerate
  // project artifacts: proxies and drafts are not verified exports.
  for (const row of publications?.iterate(live.id) ?? []) {
    try {
      const output: Output = JSON.parse(String(row.data));
      if (output.id === row.movie && output.revision === row.rev)
        films.set(key(output), { output, origin: "ledger" });
    } catch {
      /* A damaged row cannot remove the other exports. */
    }
  }
  for (const output of live.archive?.films ?? [])
    films.set(key(output), { output, origin: "archive" });
  return films;
}

// Never infer an older film's title, captions or timeline from a newer draft,
// nor from a different render of its revision.
function checkpoint(live: Project, output: Output) {
  let p = live;
  if (live.revision !== output.revision) {
    const row = previous.get(live.id, output.revision);
    if (!row) return;
    p = JSON.parse(String(row.data));
  }
  const { edl, grid } = p;
  if (
    p.id !== live.id ||
    p.revision !== output.revision ||
    p.output?.id !== output.id ||
    p.output.revision !== output.revision ||
    p.output.receipt?.final.sha256 !== output.receipt?.final.sha256 ||
    !edl ||
    !grid ||
    !output.receipt ||
    output.receipt.mixId !== hash([grid.musicHash, edl.acts]) ||
    edl.revision !== output.revision ||
    edl.fps !== 30 ||
    Math.abs(edl.durationFrames - output.frames) > 1
  )
    return;
  const lengths = edl.acts.map((act) =>
    act.reduce((sum, cut) => sum + cut.outFrame - cut.inFrame, 0),
  );
  if (
    lengths.length !== 3 ||
    lengths.some((n) => !Number.isSafeInteger(n) || n < 1) ||
    lengths.reduce((a, b) => a + b, 0) !== edl.durationFrames
  )
    return;
  return { p, lengths };
}

function resolveFilm(live: Project, { output, origin }: Retained) {
  const { revision, id: artifactId, frames, receipt } = portableOutput(output);
  if (revision > live.revision) return;
  const edit = checkpoint(live, output);
  if (!edit && origin === "studio") return;
  // A retained publication is already scoped by this project's read-only
  // ledger. Use Studio's usual path/realpath checks even after menu eviction.
  const source =
    origin === "ledger"
      ? inside(root, artifact(live, artifactId))
      : mediaFile(live, artifactId);
  if (!source) return;
  let captionName: string | undefined,
    vtt: string | undefined,
    captionSha256: string | undefined;
  if (origin === "archive") {
    const stem = key(output);
    if (live.archive?.captionFilms.includes(stem)) {
      captionName = stem.replace(/\.mp4$/, ".vtt");
      const pinned = live.archive.captionHashes?.[captionName];
      if (pinned && /^[a-f0-9]{64}$/.test(pinned)) captionSha256 = pinned;
    }
    // A recovered transcript is not permission to regenerate omitted captions.
  } else if (edit) {
    const cues = captionsFor(edit.p);
    if (cues.length) {
      vtt = captionFile(cues, "vtt");
      captionSha256 = textHash(vtt);
    }
  }
  const candidate: Candidate = {
    project: live.id,
    title: edit
      ? edit.p.finish?.title.trim() || edit.p.name
      : live.name + " · Alternativa",
    revision,
    artifactId,
    frames,
    sha256: receipt.final.sha256,
    playbackOnly: !edit,
    ...(captionSha256 ? { captionSha256 } : {}),
  };
  return {
    candidate,
    source,
    lengths: edit?.lengths ?? [frames],
    captionName,
    captionLanguage: edit?.p.speechLanguage,
    vtt,
  };
}

export function candidates() {
  const list: Candidate[] = [];
  for (const live of projects())
    for (const entry of retained(live).values()) {
      try {
        const film = resolveFilm(live, entry);
        if (film) list.push(film.candidate);
      } catch {
        /* Skip an incomplete historical entry without blocking other films. */
      }
    }
  return list;
}

function current(input: Selection) {
  const live = get(input.project);
  const entry = retained(live).get(
    key({ revision: input.revision, id: input.artifactId }),
  );
  const film = entry && resolveFilm(live, entry);
  if (
    !film ||
    film.candidate.project !== input.project ||
    film.candidate.sha256 !== input.sha256 ||
    (input.subtitles &&
      (!input.captionSha256 ||
        input.captionSha256 !== film.candidate.captionSha256)) ||
    (!input.subtitles && input.captionSha256)
  )
    throw Error("La edición cambió.");
  return { ...film, live };
}

async function thumbnails(
  film: ReturnType<typeof current>,
  video: string,
  dir: string,
  signal: AbortSignal,
  cover?: number,
  includeChapters = true,
) {
  const {
    candidate: { frames },
    lengths,
  } = film;
  const starts =
    lengths.length === 1 ? [0] : [0, lengths[0], lengths[0] + lengths[1]];
  for (const [i, start] of starts.entries()) {
    if (!includeChapters && i !== cover) continue;
    if (start >= frames) throw Error();
    const frame = Math.min(frames - 1, start + Math.floor(lengths[i] / 2));
    const size = i === cover ? 1920 : 640;
    await ff(
      [
        "-ss",
        String(frame / 30),
        "-threads",
        "1",
        "-i",
        video,
        "-frames:v",
        "1",
        "-vf",
        "scale=" +
          size +
          ":" +
          (size * 9) / 16 +
          ":force_original_aspect_ratio=decrease",
        "-q:v",
        "3",
        "-threads",
        "1",
        join(dir, i + ".jpg"),
      ],
      signal,
    );
    if (!statSync(join(dir, i + ".jpg")).size) throw Error();
  }
  return starts;
}

// These thumbnails are available only to the local owner. They are never
// written into a screen's collection and are discarded on cancellation.
export async function preview(
  root: string,
  input: Selection,
  signal: AbortSignal,
) {
  const film = current(input);
  const { source } = film;
  if (!source || (await fingerprint(source, signal)) !== input.sha256)
    throw Error();
  const dir = join(root, randomUUID());
  mkdirSync(dir, { mode: 0o700 });
  try {
    const starts = await thumbnails(film, source, dir, signal);
    return await Promise.all(
      starts.map(
        async (_, i) =>
          "data:image/jpeg;base64," +
          (await readFile(join(dir, i + ".jpg"), "base64")),
      ),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Generate only from the approved MP4, including when chapters straddle source edits.
// Nothing is addressable until the caller commits the grant.
export async function prepare(
  root: string,
  input: Publish,
  expires: number,
  signal: AbortSignal,
  notify?: (frame: number, frames: number) => void,
): Promise<Publication> {
  const { project, revision, artifactId, sha256, title, subtitles, cover } =
    input;
  const film = current(input);
  const {
    source,
    candidate: { frames, playbackOnly },
  } = film;
  if (playbackOnly && (input.chapters.length !== 0 || cover !== 0))
    throw Error("Comprueba los capítulos de la película.");
  const id = randomUUID(),
    dir = join(root, id),
    video = join(dir, "film.mp4"),
    light = input.quality === "light",
    pinned = light ? join(dir, "source.mp4") : video;
  mkdirSync(dir, { mode: 0o700 });
  try {
    signal.throwIfAborted();
    await copyFile(
      source,
      pinned,
      constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL,
    );
    chmodSync(pinned, 0o400);
    if ((await fingerprint(pinned, signal)) !== sha256) throw Error();
    if (light) {
      await lightCopy(
        pinned,
        video,
        frames,
        signal,
        notify && ((frame) => notify(frame, frames)),
      );
      unlinkSync(pinned);
      chmodSync(video, 0o400);
    }
    const includeChapters = input.chapters.length === 3;
    const starts = await thumbnails(
      film,
      video,
      dir,
      signal,
      cover,
      includeChapters,
    );
    const moment = (i: number) => ({
      start: starts[i],
      title: input.chapters[i]!,
    });
    const chapters = includeChapters
      ? ([moment(0), moment(1), moment(2)] as const)
      : ([] as const);
    if (subtitles) {
      const dest = join(dir, "es.vtt");
      if (film.captionName) {
        const path = mediaFile(film.live, film.captionName);
        if (!path) throw Error();
        await copyFile(path, dest, constants.COPYFILE_EXCL);
        chmodSync(dest, 0o400);
      } else if (film.vtt) {
        writeFileSync(dest, film.vtt, { mode: 0o400, flag: "wx" });
      } else throw Error();
      if ((await fingerprint(dest, signal)) !== input.captionSha256)
        throw Error();
    }
    const rendition = light
      ? { kind: "light" as const, sha256: await fingerprint(video, signal) }
      : undefined;
    signal.throwIfAborted();
    const checked = current(input);
    if (checked.lengths.join() !== film.lengths.join()) throw Error();
    return {
      project,
      artifactId,
      sha256,
      revision,
      ...(input.captionSha256 ? { captionSha256: input.captionSha256 } : {}),
      ...(rendition ? { rendition } : {}),
      film: {
        id,
        title,
        revision,
        frames,
        chapters,
        cover,
        subtitles,
        ...(subtitles && film.captionLanguage
          ? { captionLanguage: film.captionLanguage }
          : {}),
        expires,
        position: 0,
      },
    };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}
