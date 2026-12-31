import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  constants,
  statSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { copyFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { captionFile, captionsFor } from "../captions";
import type { Project } from "../schemas/commands";
import { verifiedFilm } from "../server/functions/tv.server";
import { get, projects, root, mediaFile } from "../server/jobs/db";
import { hash } from "../server/editorial/bounds";
import { fingerprint } from "../server/media/ingest";
import { ff } from "../server/media/process";
import type { Candidate, Publication, Publish } from "./contract";

function acts(p: Project) {
  return p.edl?.acts.map((act) =>
    act.reduce((sum, cut) => sum + cut.outFrame - cut.inFrame, 0),
  );
}

function candidate(p: Project): Candidate | undefined {
  const { edl, output } = p,
    final = output?.receipt?.final,
    lengths = acts(p);
  if (
    !edl ||
    !output ||
    !final?.passed ||
    !final.hasAudio ||
    !final.decoded ||
    final.codec !== "h264" ||
    final.fps !== 30 ||
    edl.fps !== 30 ||
    !/^[a-f\d]{64}$/.test(final.sha256) ||
    !/^[a-f\d]{64}\.mp4$/.test(output.id) ||
    output.revision !== p.revision ||
    edl.revision !== p.revision ||
    output.frames !== final.frames ||
    Math.abs(edl.durationFrames - final.frames) > 1 ||
    lengths?.length !== 3 ||
    lengths.some((n) => !Number.isSafeInteger(n) || n < 1) ||
    lengths.reduce((a, b) => a + b, 0) !== edl.durationFrames
  )
    return;
  return {
    project: p.id,
    title: p.finish?.title.trim() || p.name,
    revision: p.revision,
    frames: final.frames,
    sha256: final.sha256,
    subtitles: captionsFor(p).length > 0,
  };
}

// A live project can still point at v1 while v2 is rendering. Never infer
// v1 captions, title or chapter timing from v2's in-progress edit.
const snapshots = new DatabaseSync(join(root, "jobs.sqlite"), {
  readOnly: true,
});
const previous = snapshots.prepare(
  "SELECT data FROM revisions WHERE project=? AND rev=?",
);
function checkpoint(live: Project, output: NonNullable<Project["output"]>) {
  if (live.revision === output.revision && live.output?.id === output.id)
    return live;
  if (live.revision <= output.revision || !output.receipt?.final.passed) return;
  const row = previous.get(live.id, output.revision);
  if (!row) return;
  const saved: Project = JSON.parse(String(row.data));
  if (
    saved.id === live.id &&
    saved.revision === output.revision &&
    saved.output?.id === output.id &&
    saved.output.receipt?.final.sha256 === output.receipt.final.sha256 &&
    saved.edl &&
    saved.grid &&
    saved.output.receipt.mixId === hash([saved.grid.musicHash, saved.edl.acts])
  )
    return saved;
}

function retained(live: Project) {
  return [live.output, ...(live.history ?? [])].filter((o) => !!o);
}
export function candidates() {
  const list: Candidate[] = [];
  for (const live of projects())
    for (const output of retained(live)) {
      try {
        const saved = checkpoint(live, output);
        const c = saved && candidate(saved);
        if (c && mediaFile(live, output.id)) list.push(c);
      } catch {
        /* Skip an incomplete historical entry without blocking other films. */
      }
    }
  return list;
}

type Selection = Pick<Publish, "project" | "revision" | "sha256"> & {
  subtitles?: boolean;
};
function current(input: Selection) {
  const live = get(input.project);
  const entry = retained(live).find(
    (o) =>
      o.revision === input.revision && o.receipt?.final.sha256 === input.sha256,
  );
  const p = entry && checkpoint(live, entry),
    c = p && candidate(p);
  if (
    !p ||
    !c ||
    c.revision !== input.revision ||
    c.sha256 !== input.sha256 ||
    (input.subtitles && !c.subtitles)
  )
    throw Error("La edición cambió.");
  return { p, live };
}

async function thumbnails(
  p: Project,
  video: string,
  dir: string,
  signal: AbortSignal,
  cover?: number,
) {
  const frames = p.output!.frames,
    lengths = acts(p)!;
  const starts = [0, lengths[0], lengths[0] + lengths[1]] as const;
  for (const [i, start] of starts.entries()) {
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
  const { p, live } = current(input);
  const source = mediaFile(live, p.output!.id);
  if (!source || (await fingerprint(source, signal)) !== input.sha256)
    throw Error();
  const dir = join(root, randomUUID());
  mkdirSync(dir, { mode: 0o700 });
  try {
    const starts = await thumbnails(p, source, dir, signal);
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
): Promise<Publication> {
  const { project, revision, sha256, title, subtitles, cover } = input;
  const { p, live } = current(input);
  const source =
    p === live
      ? await verifiedFilm({
          projectId: project,
          revision,
          artifactId: p.output!.id,
          seconds: 0,
        })
      : mediaFile(live, p.output!.id);
  if (!source) throw Error();
  const id = randomUUID(),
    dir = join(root, id),
    video = join(dir, "film.mp4");
  mkdirSync(dir, { mode: 0o700 });
  try {
    signal.throwIfAborted();
    await copyFile(
      source,
      video,
      constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL,
    );
    chmodSync(video, 0o400);
    if ((await fingerprint(video, signal)) !== sha256) throw Error();
    const frames = p.output!.frames;
    const starts = await thumbnails(p, video, dir, signal, cover);
    const moment = (i: number) => ({
      start: starts[i],
      title: input.chapters[i],
    });
    const chapters = [moment(0), moment(1), moment(2)] as const;
    if (subtitles)
      writeFileSync(join(dir, "es.vtt"), captionFile(captionsFor(p), "vtt"), {
        mode: 0o400,
      });
    current(input);
    return {
      project,
      sha256,
      revision,
      film: {
        id,
        title,
        revision,
        frames,
        chapters,
        cover,
        subtitles,
        expires,
        position: 0,
      },
    };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}
