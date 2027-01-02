import type { Project } from "../../schemas/commands";
import { sha256, unchangedFile } from "../archive/files";
import { portableOutput, projectId } from "../archive/format";
import { published } from "../chapters/films";
import { library } from "../chapters/store";
import { hash } from "../editorial/bounds";
import { matchesCurrentPublishedEdit, mediaFile, root } from "../jobs/db";
import { delivery } from "../media/delivery";
import { probe } from "../media/process";
import { local } from "./local.server";
import type { ScreeningCopy } from "./screening-copy";

// Job IDs are UUIDs. Older archive recoveries derived an ID from the edition.
const runIdPattern =
  /^(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|[a-f0-9]{64})$/;

export function currentCopy(id: string) {
  return library(root, false, (db) => {
    db.exec("BEGIN");
    const row = db
      .prepare(
        `SELECT p.data, json_extract(r.data, '$.editingDigests') AS pins
       FROM projects p JOIN revisions r ON r.project=p.id
       AND r.rev=json_extract(p.data, '$.revision')
       WHERE p.id=? AND json_extract(r.data, '$.run.status')='succeeded'`,
      )
      .get(id);
    if (!row) throw Error();
    const p = JSON.parse(String(row.data)) as Project;
    if (
      p.id !== id ||
      p.run.status !== "succeeded" ||
      typeof p.run.id !== "string" ||
      !runIdPattern.test(p.run.id) ||
      p.proposal ||
      p.proposalId ||
      !p.edl ||
      !matchesCurrentPublishedEdit(p)
    )
      throw Error();
    const output = portableOutput(p.output);
    const { id: movieId, frames, revision } = output;
    const masterSha256 = output.receipt.final.sha256;
    const recorded = published(db, {
      projectId: id,
      movieId,
      revision,
      sha256: masterSha256,
    });
    if (recorded.frames !== frames || frames !== p.edl.durationFrames)
      throw Error();
    const file = mediaFile(p, movieId);
    if (!file) throw Error();
    return {
      project: p,
      editionDigests: row.pins
        ? (JSON.parse(String(row.pins)) as Project["editingDigests"])
        : undefined,
      movieId,
      frames,
      revision,
      masterSha256,
      runId: p.run.id,
      file,
      snapshot: hash([p.run.id, output, p.edl, p.finish, p.grid]),
    };
  });
}

export async function readScreeningCopy(
  request: Request,
  id: string,
): Promise<ScreeningCopy | null> {
  local(request);
  try {
    projectId(id);
    const { signal } = request;
    const copy = currentCopy(id);
    const master = unchangedFile(copy.file);
    const file = await delivery(copy.file, copy.masterSha256, signal);
    const viewing = unchangedFile(file);
    const [info, digest] = await Promise.all([
      probe(file, signal),
      // delivery has already verified the bytes of a directly served master.
      file === copy.file ? copy.masterSha256 : sha256(file, signal),
    ]);
    const seconds = info.containerSeconds;
    if (
      info.video?.codec_name !== "h264" ||
      info.audio?.codec_name !== "aac" ||
      info.fps !== 30 ||
      Number(info.video.nb_frames) !== copy.frames ||
      !Number.isFinite(seconds) ||
      seconds <= 0
    )
      return null;

    // A legacy derivative can be replaced while its name stays the same.
    // Ask the ordinary delivery cache to recheck its own source/copy stamps.
    if (
      (await delivery(copy.file, copy.masterSha256, signal)) !== file ||
      currentCopy(id).snapshot !== copy.snapshot
    )
      return null;
    master();
    viewing();
    signal.throwIfAborted();
    return {
      movieId: copy.movieId,
      frames: copy.frames,
      revision: copy.revision,
      masterSha256: copy.masterSha256,
      runId: copy.runId,
      sha256: digest,
      seconds,
    };
  } catch {
    return null;
  }
}
