import { Schema as S } from "effect";
import type { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, stat, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { StoryProject } from "../../chapters";
import type { Project } from "../../schemas/commands";
import { Catalog } from "../../schemas/contracts";
import * as library from "../jobs/db";
import { copy, enoughSpace, sha256, unchangedFile } from "../archive/files";
import { beginRecovery, reclaimRecoveries } from "../archive/recovery-journal";
import { sourceFolder } from "../archive/format";
import { editingDigest, editingFiles } from "../media/editing-files";
import { readStore } from "../editorial/year-store";
import { NoteError } from "../editorial/years";
import { hash, compile } from "../editorial/bounds";
import {
  comparePair,
  filmSources,
  participatingAlbum,
  thirdSource,
} from "./album-traditions.server";

const digest = S.String.check(S.isPattern(/^[a-f0-9]{64}$/));
const Approval = S.Struct({
  projectId: StoryProject,
  peer: StoryProject,
  third: StoryProject,
  id: digest,
  review: digest,
  filmReview: digest,
  slow: S.Boolean,
});
export type Approval = typeof Approval.Type;
const parse = S.decodeUnknownSync(Approval, { onExcessProperty: "error" });
function changed(): never {
  throw new NoteError(
    "Cambió una de las tres fotos o su permiso. Vuelve a comparar los álbumes.",
  );
}

// Revisit the exact third notebook shown, even if the result came from page two.
function resolve(sql: DatabaseSync, a: Approval) {
  const ids = [a.projectId, a.peer, a.third];
  if (new Set(ids).size !== 3) changed();
  const [current, peer, third] = ids.map((id) => participatingAlbum(id, sql));
  if (!current || !peer || !third) changed();
  const pair = comparePair(current, peer, a.id);
  if (!pair || pair.review !== a.review) changed();
  const photo = thirdSource(current, peer, third, pair);
  if (!photo) changed();
  const group = filmSources([current, peer, third], pair, photo);
  if (!group || group.film.filmReview !== a.filmReview) changed();
  return group.photos;
}
function reading<R>(run: (sql: DatabaseSync) => R) {
  return readStore(library.root, (sql) => {
    if (!sql) changed();
    sql.exec("BEGIN");
    return run(sql);
  });
}
type Choices = ReturnType<typeof resolve>;
function filesFor(photos: Choices) {
  return photos.flatMap(({ clip, project: p }) =>
    editingFiles(clip).map((name) => {
      const path = library.inside(library.root, library.artifact(p, name));
      return {
        name,
        path,
        poster: name === clip.keyframeIds[1],
        check: unchangedFile(path),
      };
    }),
  );
}

function checked(photos: Choices, sums: Map<string, string>) {
  for (const { clip, pin } of photos)
    if (editingDigest(clip, (name) => sums.get(name)!) !== pin)
      throw new NoteError(
        "Una copia de edición cambió. Recupera esa foto antes de crear la película.",
      );
}

function explain(error: unknown): never {
  if (error instanceof NoteError) throw error;
  throw new NoteError(
    "No se pudo preparar la selección. Revisa el espacio y las copias de edición de las tres fotos antes de volver a intentarlo.",
  );
}

// Never display a JPEG fetched after the digest check. Return the exact bytes
// used in the verified bundle, in chronological order, for this review only.
export async function checkAlbumFilm(input: unknown, signal?: AbortSignal) {
  const a = parse(input);
  const photos = reading((sql) => resolve(sql, a));
  try {
    signal?.throwIfAborted();
    const files = filesFor(photos);
    const previews: string[] = [];
    const sums = new Map<string, string>();
    for (const file of files) {
      if (!file.poster) {
        sums.set(file.name, await sha256(file.path, signal));
        continue;
      }
      if ((await stat(file.path)).size > 2 * 1024 * 1024) changed();
      const bytes = await readFile(file.path, { signal });
      sums.set(file.name, createHash("sha256").update(bytes).digest("hex"));
      previews.push("data:image/jpeg;base64," + bytes.toString("base64"));
    }
    checked(photos, sums);
    signal?.throwIfAborted();
    for (const f of files) f.check();
    reading((sql) => resolve(sql, a));
    return previews;
  } catch (error) {
    return explain(error);
  }
}
function assemble(id: string, photos: Choices, slow: boolean): Project {
  const frames = slow ? 180 : 108;
  const targetFrames = frames * 3;
  const evidence: Project["evidence"] = {};
  const editingDigests: Project["editingDigests"] = {};
  const clips = photos.map(({ clip, pin }, i) => {
    const { clipId, sourceHash, proxyId, keyframeIds } = clip;
    editingDigests[clipId] = pin;
    evidence[clipId] = {
      provider: "local",
      sampling: "still",
      sampleFrames: [18, 60, 102],
      audioOffsetSamples: 0,
      encoder: "ffv1",
    };
    return {
      clipId,
      sourceHash,
      proxyId,
      keyframeIds,
      photo: true,
      hasAudio: false,
      frames: 120,
      description: "Fotografía " + (i + 1),
      transcript: null,
      voice: null,
      laughter: null,
      emotionScore: null,
      visualQuality: null,
    };
  });
  const catalog = S.decodeUnknownSync(Catalog)({
    version: 1,
    projectId: id,
    fps: 30,
    targetFrames,
    clips,
  });
  const edl = compile(
    {
      acts: clips.map(({ clipId }) => [
        { clipId, inFrame: 0, outFrame: frames, keepOriginalAudio: false },
      ]),
    },
    catalog,
    1,
  );
  return {
    id,
    name: slow ? "Tres años · 18 s" : "Tres años · 10,8 s",
    catalog,
    edl,
    editingDigests,
    evidence,
    photos: true,
    format: photos[0].project.format ?? "wide",
    targetFrames,
    mode: "manual",
    localOnly: true,
    consent: false,
    limitedUse: false,
    fromGooglePhotos: photos.some(
      ({ project }) => project.fromGooglePhotos !== false,
    ),
    musicId: "walzer-tender",
    folderId: hash(sourceFolder + " " + id),
    archive: { originals: false, films: [], captionFilms: [] },
    revision: 1,
    updated: Date.now(),
    engine: process.env.RENDER_ENGINE === "bloodshot" ? "bloodshot" : "ffmpeg",
    excluded: [],
    run: {
      id: randomUUID(),
      status: "queued",
      stage: "En espera",
      progress: 0,
    },
  };
}

export async function saveAlbumFilm(input: unknown, signal?: AbortSignal) {
  const a = parse(input);
  const key = hash(["three-stills-v1", a.filmReview, a.slow]);
  const { photos, previous } = reading((sql) => ({
    photos: resolve(sql, a),
    previous: library.albumFilmReceipt(key),
  }));
  if (previous) return previous;
  const id = randomUUID();
  const project = assemble(id, photos, a.slow);
  let stage: ReturnType<typeof beginRecovery> | undefined;
  try {
    // Copy only the 3 × 5 checked editing files. No notebook values, camera
    // originals or absolute paths go in the new edit.
    const files = filesFor(photos);
    const sizes = await Promise.all(
      files.map(async (f) => (await stat(f.path)).size),
    );
    await enoughSpace(
      library.root,
      sizes.reduce((sum, n) => sum + n, 0),
    );
    signal?.throwIfAborted();
    reclaimRecoveries(library);
    stage = beginRecovery(library, id);
    const work = join(stage.work, "project");
    const sources = join(stage.imports, "sources");
    await mkdir(sources, { mode: 0o700 });
    await writeFile(join(sources, ".heirloom-edits-only"), "", {
      flag: "wx",
      mode: 0o600,
    });
    if (project.fromGooglePhotos)
      await writeFile(join(sources, ".heirloom-google-photos"), "", {
        flag: "wx",
        mode: 0o600,
      });
    const digests = new Map<string, string>();
    for (const f of files) {
      const sum = await copy(
        f.path,
        join(work, "artifacts", f.name),
        undefined,
        signal,
      );
      digests.set(f.name, sum);
    }
    checked(photos, digests);
    library.writeProjectViews(project, work);
    const unchanged = await stage.publish([]);
    const protect = stage.protect;
    const receipt = reading((sql) =>
      library.registerAlbumFilm(
        project,
        key,
        () => {
          signal?.throwIfAborted();
          resolve(sql, a);
          for (const f of files) f.check();
          unchanged();
        },
        protect,
      ),
    );
    if (receipt.projectId === id) stage.complete();
    else stage.discard();
    return receipt;
  } catch (error) {
    stage?.discard();
    return explain(error);
  }
}
