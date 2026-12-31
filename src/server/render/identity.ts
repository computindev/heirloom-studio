import { hash } from "../editorial/bounds";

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
