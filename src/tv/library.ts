import { momentAt } from "../kept-moment";
import { exchangeContext } from "../dialogue";
import { matchesAudioDelivery, mixIdentity } from "../server/render/identity";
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
import { copyFile, readFile, writeFile, chmod } from "node:fs/promises";
import { join } from "node:path";
import { captionFile, captionsFor } from "../captions";
import type { Project } from "../schemas/commands";
import { portableOutput } from "../server/archive/format";
import {
  enoughSpace,
  newDirectory,
  sha256 as fileDigest,
  textHash,
} from "../server/archive/files";
import {
  artifact,
  get,
  inside,
  projects,
  root,
  mediaFile,
  matchesCurrentPublishedEdit,
} from "../server/jobs/db";
import { published, verify } from "../server/chapters/films";
import { readOwnerCaptionTrack } from "../server/owner-captions";
import { fingerprint } from "../server/media/ingest";
import { ff } from "../server/media/process";
import { viewingMovie } from "../server/media/delivery";
import { privateTags } from "../server/media/metadata";
import { CaptionReviewChanged } from "./contract";
import type {
  Candidate,
  Edition,
  Publication,
  Publish,
  ReviewedCaptions,
  VoiceReplay,
} from "./contract";
import { sameVoiceReplay } from "./selection";
import { lightCopy } from "./rendition";
import {
  index,
  localDirectory,
  payloadNames,
  type ViewingCopy,
} from "./viewing-copy";

export { StudioPairs } from "./studio-pairs";

type Output = NonNullable<Project["output"]>;
type Retained = {
  output: Output;
  origin: "studio" | "ledger" | "archive" | "chapter";
};
type Selection = Pick<
  Publish,
  "project" | "revision" | "artifactId" | "sha256" | "captionSha256"
> & {
  subtitles?: boolean;
  ownerCaptionGeneration?: number;
};
const key = (o: Pick<Output, "revision" | "id">) =>
  "r" + o.revision + "-" + o.id;
const snapshots = new DatabaseSync(join(root, "jobs.sqlite"), {
  readOnly: true,
});
const savedGeneration = snapshots.prepare(
  `SELECT generation FROM owner_captions
   WHERE project=? AND revision=? AND artifact=? AND sha256=? AND track IS NOT NULL`,
);
const previous = snapshots.prepare(
  "SELECT data FROM revisions WHERE project=? AND rev=?",
);
const completedRevision = snapshots.prepare(
  "SELECT 1 FROM revisions WHERE project=? AND rev=? AND json_extract(data,'$.run.status')='succeeded'",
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
    !matchesAudioDelivery(p.musicId, output.receipt.final) ||
    output.receipt.mixId !== mixIdentity(p.musicId, grid.musicHash, edl.acts) ||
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
  const edit = origin === "chapter" ? undefined : checkpoint(live, output);
  if (!edit && origin === "studio") return;
  // A retained publication is already scoped by this project's read-only
  // ledger. Use Studio's usual path/realpath checks even after menu eviction.
  const source =
    origin === "ledger" || origin === "chapter"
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
  const generation = savedGeneration.get(
    live.id,
    revision,
    artifactId,
    receipt.final.sha256,
  )?.generation;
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
    ...(typeof generation === "number" && generation > 0
      ? { ownerCaptionGeneration: generation }
      : {}),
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

// Only a completed current edit can supply a new shortcut. Returning just
// film frames keeps the source, words, and editorial mark inside Studio.
function voiceReplay(
  live: Project,
  selection: Selection,
): VoiceReplay | undefined {
  const edl = live.edl;
  const mark = edl?.keptMoment;
  if (
    !edl ||
    !mark?.answer ||
    live.run.status !== "succeeded" ||
    live.id !== selection.project ||
    live.revision !== selection.revision ||
    live.output?.id !== selection.artifactId ||
    live.output?.receipt?.final.sha256 !== selection.sha256 ||
    !completedRevision.get(live.id, live.revision) ||
    !matchesCurrentPublishedEdit(live)
  )
    return;
  const film = published(snapshots, {
    projectId: live.id,
    revision: selection.revision,
    movieId: selection.artifactId,
    sha256: selection.sha256,
  });
  if (
    film.receipt.mixId !== live.output.receipt.mixId ||
    film.frames !== edl.durationFrames
  )
    return;
  const cuts = edl.acts.flat();
  const at = momentAt(cuts, mark);
  if (at < 0) return;
  const offset = cuts
    .slice(0, at)
    .reduce(
      (frames, cut) => frames + cut.outFrame - cut.inFrame,
      -cuts[at].inFrame,
    );
  return {
    start: Math.max(0, offset + mark.answer.inFrame - exchangeContext.lead),
    end: offset + mark.outFrame,
  };
}

export async function verifyVoiceReplay(
  selection: Selection,
  expected: VoiceReplay,
) {
  const check = () => {
    const range = voiceReplay(get(selection.project), selection);
    if (!sameVoiceReplay(expected, range))
      throw Error("La respuesta de esta edición cambió.");
    return range;
  };
  check();
  const checkFile = await verify(root, [
    {
      projectId: selection.project,
      revision: selection.revision,
      movieId: selection.artifactId,
      sha256: selection.sha256,
    },
  ]);
  return () => {
    checkFile();
    return check();
  };
}

export function candidates() {
  const list: Candidate[] = [];
  for (const live of projects())
    for (const entry of retained(live).values()) {
      try {
        const film = resolveFilm(live, entry);
        if (film) {
          // A missing replay checkpoint must not hide an ordinary TV export.
          list.push(film.candidate);
          const range = voiceReplay(live, film.candidate);
          if (range) film.candidate.voiceReplay = range;
        }
      } catch {
        /* Skip an incomplete historical entry without blocking other films. */
      }
    }
  return list;
}

type Use = "screen" | "story";
function current(input: Selection, use: Use = "screen") {
  const live = get(input.project);
  // The approved chapter identity can predate the TV menu and the ledger.
  // Request only that verified output, never media or words from a newer edit.
  const entry: Retained | undefined =
    use === "story"
      ? {
          origin: "chapter",
          output: published(snapshots, {
            projectId: input.project,
            revision: input.revision,
            movieId: input.artifactId,
            sha256: input.sha256,
          }),
        }
      : retained(live).get(
          key({ revision: input.revision, id: input.artifactId }),
        );
  const film = entry && resolveFilm(live, entry);
  if (
    !film ||
    film.candidate.project !== input.project ||
    film.candidate.sha256 !== input.sha256
  )
    throw Error("La edición cambió.");
  if (input.ownerCaptionGeneration !== undefined) {
    if (
      !input.subtitles ||
      !input.captionSha256 ||
      input.ownerCaptionGeneration !== film.candidate.ownerCaptionGeneration
    )
      throw new CaptionReviewChanged();
  } else if (
    input.subtitles
      ? !input.captionSha256 ||
        input.captionSha256 !== film.candidate.captionSha256
      : input.captionSha256 !== undefined
  )
    throw Error("La edición cambió.");
  return { ...film, live };
}

function readLocal(input: Selection) {
  return readOwnerCaptionTrack({
    projectId: input.project,
    revision: input.revision,
    artifactId: input.artifactId,
    sha256: input.sha256,
  });
}

export async function reviewCaptions(
  input: Selection,
  use: Use = "screen",
): Promise<ReviewedCaptions | null> {
  current(input, use);
  const { generation, track } = await readLocal(input);
  return track
    ? {
        generation,
        track,
        captionSha256: textHash(captionFile(track.cues, "vtt")),
      }
    : null;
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
        "-map",
        "0:V:0",
        "-frames:v",
        "1",
        ...privateTags,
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
export async function prepare<T extends Edition>(
  root: string,
  input: T,
  expires: number,
  signal: AbortSignal,
  notify?: (frame: number, frames: number) => void,
  use: Use = "screen",
): Promise<Publication> {
  const { project, revision, artifactId, sha256, title, subtitles, cover } =
    input;
  const film = current(input, use);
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
    let captionLanguage = film.captionLanguage;
    if (subtitles) {
      const dest = join(dir, "es.vtt");
      if (input.ownerCaptionGeneration !== undefined) {
        const { generation, track } = await readLocal(input);
        if (!track || generation !== input.ownerCaptionGeneration)
          throw new CaptionReviewChanged();
        writeFileSync(dest, captionFile(track.cues, "vtt"), {
          mode: 0o400,
          flag: "wx",
        });
        captionLanguage = track.language;
      } else if (film.captionName) {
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
    const checked = current(input, use);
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
        ...(subtitles && captionLanguage ? { captionLanguage } : {}),
        expires,
        position: 0,
      },
    };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

export { root as studioRoot };
export { delivery } from "../server/media/delivery";
export const outbox = join(root, "Para otra casa");

// Prepare against the same verified Studio checkpoint as an ordinary TV grant.
// The private working copy, including rendition inputs, stays in the TV store.
export async function entrust(
  work: string,
  input: Edition,
  signal: AbortSignal,
  notify: (frame: number, frames: number) => void,
) {
  const folder = await localDirectory(outbox);
  const name =
    input.title
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "Pelicula";
  const id = randomUUID();
  const target = join(folder, name + "-" + id.slice(0, 8));
  await writeViewingCopy(work, input, target, signal, {
    kind: "screen",
    id,
    notify,
  });
  return { folder: target };
}

// Also used by the local owner's offline collection. The target and private
// staging directory are always chosen by the server, never by a request.
export async function writeViewingCopy(
  work: string,
  input: Edition,
  target: string,
  signal: AbortSignal,
  context:
    | {
        kind: "screen";
        id: string;
        notify: (frame: number, frames: number) => void;
      }
    | { kind: "story" },
) {
  if (!input.title.trim() || input.chapters.some((title) => !title.trim()))
    throw Error();
  const grant = await prepare(
    work,
    input,
    0,
    signal,
    context.kind === "screen" ? context.notify : undefined,
    context.kind,
  );
  const dir = join(work, grant.film.id);
  const id = context.kind === "screen" ? context.id : randomUUID();
  try {
    return await newDirectory(target, async (stage) => {
      const video = join(dir, "film.mp4");
      await enoughSpace(stage, statSync(video).size);
      // Preserve encoded picture and sound, omit other tracks, container tags
      // and chapter metadata. Only the separately chosen labels travel.
      const dest = join(stage, "film.mp4");
      await viewingMovie(video, dest, signal);
      await chmod(dest, 0o600);
      const files = [];
      for (const name of payloadNames(grant.film)) {
        const path = join(stage, name);
        if (name !== "film.mp4") {
          const src = join(dir, name === "captions.vtt" ? "es.vtt" : name);
          await copyFile(src, path, constants.COPYFILE_EXCL);
          await chmod(path, 0o600);
        }
        const sha256 = await fileDigest(path, signal);
        if (name === "captions.vtt" && sha256 !== grant.captionSha256)
          throw Error();
        files.push({ name, bytes: statSync(path).size, sha256 });
      }
      const {
        title,
        revision,
        frames,
        cover,
        chapters,
        subtitles,
        captionLanguage,
      } = grant.film;
      const manifest: ViewingCopy = {
        format: "heirloom-viewing-copy",
        version: 1,
        id,
        title,
        revision,
        frames,
        quality: input.quality ?? "original",
        cover,
        chapters,
        subtitles,
        ...(captionLanguage ? { captionLanguage } : {}),
        files,
      };
      await writeFile(
        join(stage, index),
        JSON.stringify(manifest, null, 2) + "\n",
        { mode: 0o600, flag: "wx" },
      );
      signal.throwIfAborted();
      return manifest;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
