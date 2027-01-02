import { closingMix, photoRuns } from "../../music-bridge";
import { answerAudioCuts, hasScoredEnding, musicPauses } from "../../mix";
import {
  movieId,
  matchesMovie,
  mixIdentity,
  validateAudioPlan,
} from "./identity";
import { existsSync, readFileSync, linkSync } from "node:fs";
import type { Project } from "../../schemas/commands";
import type { RenderPlan } from "../../schemas/contracts";
import { artifact, atomic, lastPublishedEdit, mediaFile } from "../jobs/db";
import { fingerprint } from "../media/ingest";
import { ff, probe } from "../media/process";
import { viewingTags } from "../media/metadata";
import { hash } from "../editorial/bounds";
import { stamp } from "../archive/files";

// A rejected attempt may have left frames or blur scores from a changed
// movie. Use the current local file identity for these disposable samples.
export function sampleInput(p: Project, clipId: string, source: string) {
  const pin = p.editingDigests?.[clipId];
  return pin ? [pin, stamp(artifact(p, source))] : [];
}

export function sampleHit(p: Project, cached: boolean) {
  p.run.stillCount = (p.run.stillCount ?? 0) + 1;
  if (cached) p.run.stillHits = (p.run.stillHits ?? 0) + 1;
  return cached;
}

function renderKey(p: Project, plan: RenderPlan, version: string) {
  // Keep approved render receipts reusable, including after turning the
  // option back off or when the final pause runs through the credits.
  const { quietReturn, musicBridge, lowerTitle, photoEnding, ...look } =
    p.finish ?? {};
  const mark = plan.edl.keptMoment;
  const shots = plan.edl.acts.flat();
  const cuts = answerAudioCuts(shots, mark);
  const pauses = musicPauses(shots);
  // Older renders could use a replaced microphone and still pass final
  // container checks. Rebuild once when the selected sources carry pins.
  const receipts = plan.sources.map((x) => p.editingDigests?.[x.clipId]);
  const reducedMic = cuts.some(
    (c) => c.originalReduction && c.keepOriginalAudio,
  );
  const returnChangesMix =
    quietReturn && pauses.some((w) => w.end < plan.edl.durationFrames);
  return hash([
    "export-9",
    ...(mark?.answer
      ? [["answer-audio-1", mark.clipId, mark.inFrame, mark.outFrame]]
      : []),
    ...(receipts.some(Boolean) ? [["checked-media-1", receipts]] : []),
    ...(plan.archivalSilence ? ["archival-silence-1"] : []),
    ...(reducedMic ? ["relative-mic-1"] : []),
    ...(p.finish ? ["finish-4", look] : []),
    ...(lowerTitle && p.finish?.title.trim() ? ["lower-title-1"] : []),
    ...(musicBridge &&
    p.finish?.duckDb !== 0 &&
    photoRuns(cuts, p.catalog?.clips ?? []).length
      ? ["music-bridge-1", plan.edl.catalogHash]
      : []),
    ...(photoEnding && closingMix(p.finish, cuts, p.catalog?.clips ?? [])
      ? ["closing-photos-1", plan.edl.catalogHash]
      : []),
    ...(returnChangesMix
      ? [reducedMic ? "quiet-return-1" : "quiet-return-2"]
      : []),
    ...(p.finish?.quietEnding &&
    pauses.at(-1)?.end === plan.edl.durationFrames &&
    hasScoredEnding(plan.edl.durationFrames, pauses)
      ? ["score-ending-2"]
      : []),
    ...(p.finish?.credit.trim() ? ["credit-3"] : []),
    ...(p.finish?.softenAmbience ? ["ambience-2", plan.edl.catalogHash] : []),
    plan.edl.acts,
    plan.musicId,
    plan.mixId,
    plan.width,
    plan.height,
    p.run.effective,
    p.run.engineVersion,
    version,
    plan.sources.map((x) => [x, p.evidence?.[x.clipId]?.encoder]),
  ]);
}

function renderKeys(p: Project, plan: RenderPlan, version: string) {
  const primary = renderKey(p, plan, version);
  const f = p.finish;
  // A project with no stored finish acquires the four default fields on
  // its first manual edit. Try its old receipt only after an explicit switch off.
  if (
    !f ||
    (f.quietReturn !== false &&
      f.musicBridge !== false &&
      f.lowerTitle === undefined) ||
    f.quietReturn ||
    f.musicBridge ||
    f.title !== "" ||
    f.credit !== "" ||
    f.color !== "natural" ||
    f.dissolve !== false ||
    Object.keys(f).some(
      (k) =>
        ![
          "title",
          "credit",
          "color",
          "dissolve",
          "quietReturn",
          "musicBridge",
          "lowerTitle",
        ].includes(k),
    )
  )
    return [primary];
  return [primary, renderKey({ ...p, finish: undefined }, plan, version)];
}

// Check the published artifact before starting an expensive picture render.
// The stored backend describes the bytes on disk, not a newly probed GPU.
export async function findRender(
  p: Project,
  plan: RenderPlan,
  signal: AbortSignal,
) {
  validateAudioPlan(p, plan);
  const version = (await ff(["-version"], signal)).out.match(
    /^ffmpeg version (\S+)/,
  )?.[1];
  if (!version) throw Error("Versión de FFmpeg desconocida.");
  if (p.run.effective === "ffmpeg") p.run.engineVersion = version;
  const keys = renderKeys(p, plan, version);
  p.run.renderKey = keys[0];
  p.run.reuse = false;
  p.run.pictureReuse = false;
  for (const key of keys) {
    const path = artifact(p, key + ".export.json");
    if (!existsSync(path)) continue;
    let cached;
    try {
      cached = JSON.parse(readFileSync(path, "utf8"));
    } catch (error) {
      if (error instanceof SyntaxError) continue;
      throw error;
    }
    if (
      !cached ||
      typeof cached.id !== "string" ||
      !matchesMovie(cached.id, key, cached.backend, cached.sha256)
    )
      continue;
    const file = artifact(p, cached.id);
    if (
      !existsSync(file) ||
      (await fingerprint(file, signal)) !== cached.sha256
    )
      continue;
    // A legacy hit may include the first phone's GPS even with a valid
    // digest. Keep the old publication intact and remux on the next export.
    if (!viewingTags(await probe(file, signal))) continue;
    p.run.renderKey = key;
    p.run.reuse = true;
    p.run.backend = cached.backend;
    return cached.id as string;
  }
}

// A remix may only change sound. Preserve title cards, act boundaries,
// in/out points and photographic inserts, including the final frame.
export function pictureKey(edl: RenderPlan["edl"], finish: Project["finish"]) {
  return hash([
    edl.catalogHash,
    edl.durationFrames,
    edl.acts.map((act) =>
      act.map(({ clipId, inFrame, outFrame, cutawayPhotoId }) => [
        clipId,
        inFrame,
        outFrame,
        cutawayPhotoId,
      ]),
    ),
    finish?.color ?? "natural",
    !!finish?.dissolve,
    !!finish?.crossfade,
    finish?.title ?? "",
    finish?.credit ?? "",
    ...(finish?.lowerTitle && finish.title.trim() ? ["lower-title-1"] : []),
    ...(finish?.largeCards && (finish.title.trim() || finish.credit.trim())
      ? ["large-cards-1"]
      : []),
  ]);
}

export async function previousPicture(
  p: Project,
  plan: RenderPlan,
  signal: AbortSignal,
) {
  const { output } = p;
  const r = output?.receipt;
  if (
    !output ||
    p.run.effective !== "ffmpeg" ||
    r?.effective !== "ffmpeg" ||
    r.version !== p.run.engineVersion ||
    !r.renderKey ||
    !r.final.passed ||
    r.final.frames !== plan.edl.durationFrames ||
    r.final.width !== plan.width ||
    r.final.height !== plan.height ||
    movieId(r.renderKey, r.backend, r.final.sha256) !== output.id
  )
    return;
  const saved = lastPublishedEdit(p);
  if (
    !saved ||
    pictureKey(saved.edl, saved.finish) !== pictureKey(plan.edl, p.finish)
  )
    return;
  // Rebuild the old key with today's renderer, sources and encoder choices.
  // This keeps an older implementation or a differently prepared asset from
  // being mistaken for the current finish.
  const mixId = mixIdentity(saved.score, saved.musicId, saved.edl.acts);
  if (
    mixId !== r.mixId ||
    !renderKeys(
      { ...p, finish: saved.finish },
      { ...plan, edl: saved.edl, musicId: saved.musicId, mixId },
      r.version,
    ).includes(r.renderKey)
  )
    return;
  if (!existsSync(artifact(p, output.id))) return;
  const file = mediaFile(p, output.id);
  if (file && (await fingerprint(file, signal)) === r.final.sha256) return file;
}
export async function keepMovie(p: Project, path: string, signal: AbortSignal) {
  if (!p.run.renderKey) throw Error("Falta la referencia de la exportación.");
  const digest = await fingerprint(path, signal);
  const id = movieId(p.run.renderKey, p.run.backend, digest);
  const dest = artifact(p, id);
  try {
    // The worker's staging directory and the film archive share a volume.
    // An existing cut remains intact even if a later verification fails.
    linkSync(path, dest);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    if ((await fingerprint(dest, signal)) !== digest)
      throw Error(
        "El archivo guardado no coincide con la película. Revisa la copia de seguridad.",
      );
  }
  return id;
}

export function publishRender(p: Project, id: string, sha256: string) {
  if (p.run.renderKey)
    atomic(artifact(p, p.run.renderKey + ".export.json"), {
      id,
      sha256,
      backend: p.run.backend,
    });
}
