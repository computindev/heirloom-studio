import { checkCarriedSound } from "../../closing-sound";
import { checkWind } from "../../wind";
import { archivalSilence, completeSilentSamples } from "../../archival-silence";
import type { Project } from "../../schemas/commands";
import type { Edl, QaReport, RenderPlan } from "../../schemas/contracts";
import { hash } from "../editorial/bounds";

// A voice-note recording can use the same zero WAV as an archival film.
export function mixIdentity(
  score: string | undefined,
  trackHash: string,
  acts: Edl["acts"],
) {
  return hash(
    score === archivalSilence
      ? [archivalSilence, trackHash, acts]
      : [trackHash, acts],
  );
}

// Both engines can return a cached movie before rendering any media.
export function validateAudioPlan(p: Project, plan: RenderPlan) {
  checkWind(p, plan.edl);
  checkCarriedSound(p, plan.edl);
  const archival = p.musicId === archivalSilence;
  if (!archival && !plan.archivalSilence) return;
  if (
    !archival ||
    !plan.archivalSilence ||
    !p.localOnly ||
    p.mode !== "manual" ||
    p.consent ||
    p.limitedUse ||
    p.voiceNote ||
    p.protectVoices ||
    p.interpretDialogue ||
    plan.musicId !== p.grid?.musicHash ||
    !p.catalog ||
    p.catalog.clips.some((c) => c.hasAudio) ||
    plan.edl.acts.some((act) => act.some((cut) => cut.keepOriginalAudio)) ||
    plan.mixId !== mixIdentity(p.musicId, plan.musicId, plan.edl.acts)
  )
    throw Error(
      "El montaje no corresponde a una selección de originales sin audio.",
    );
}

export function matchesAudioDelivery(
  score: string | undefined,
  final: NonNullable<QaReport["final"]>,
) {
  if (score !== archivalSilence) return !final.archivalSilence;
  const check = final.archivalSilence;
  return (
    check?.digitalZero === true &&
    completeSilentSamples(check.samplesPerChannel, final.frames) &&
    final.lufs === null &&
    final.peakDbtp === null
  );
}

// The same plan can produce different bytes across hardware encoders. Keep
// the key for lookup, but bind a new artifact to the actual encoded bytes.
export const movieId = (
  key: string,
  backend: string | undefined,
  digest: string,
) => hash([key, backend, digest]) + ".mp4";

export function matchesMovie(
  id: string,
  key: string,
  backend: string | undefined,
  digest: string,
) {
  if (!/^[a-f0-9]{64}$/.test(key) || !/^[a-f0-9]{64}$/.test(digest))
    return false;
  return (
    id === movieId(key, backend, digest) || id === hash([key, backend]) + ".mp4"
  ); // Existing approved exports.
}
