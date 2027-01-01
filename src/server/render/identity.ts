import { archivalSilence, completeSilentSamples } from "../../archival-silence";
import type { Edl, QaReport } from "../../schemas/contracts";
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
