// Owner-selected project identity. A quiet track never selects this policy.
export const archivalSilence = "heirloom-archival-silence";

export const archivalSoundNotice =
  "Esta película conserva el silencio original en todas sus tomas. Para añadir música, crea otro proyecto.";

// AAC-LC uses 1024-sample access units. A decoder may expose the final
// padded unit or honour the edit list. Verify all samples it returns.
export function completeSilentSamples(decoded: number, frames: number) {
  const samples = frames * 1600;
  return decoded === samples || decoded === Math.ceil(samples / 1024) * 1024;
}
