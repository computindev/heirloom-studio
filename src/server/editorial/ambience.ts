import type { Project } from "../../schemas/commands";
import type { Catalog } from "../../schemas/contracts";

// Level steps are ~3.6 dB, sampled three frames at a time in envelope().
// They can suggest a steady passage for the owner to hear. They don't
// identify the sound or establish that a recording is safe to share.
function steadyStart(levels: string, frames: number, duration: number) {
  const bins = Math.ceil(duration / 3);
  const values = Uint8Array.from(levels, (hex) => Number.parseInt(hex, 16));
  let best: { at: number; rank: number[] } | undefined;
  // Keep a second clear at either end and try every half second. Bounded
  // windows of at most 900 measurements need just one small histogram.
  const counts = new Uint16Array(16);
  for (let at = 10; at * 3 + duration <= frames - 30; at += 5) {
    counts.fill(0);
    let peak = 0,
      jump = 0,
      energyChange = 0,
      edge = 0,
      edgeLevel = 0,
      side = 0;
    for (let j = 0; j < bins; j++) {
      const n = values[at + j];
      counts[n]++;
      peak = Math.max(peak, n);
      if (j < 5 || j >= bins - 5) edge = Math.max(edge, n);
      if (j < 4 || j >= bins - 4) edgeLevel += n;
      if (j) {
        const change = Math.abs(n - values[at + j - 1]);
        jump = Math.max(jump, change);
        energyChange += change;
      }
    }
    if (peak > 9 || counts[0] * 2 >= bins || jump > 3) continue;
    let typical = 0,
      total = counts[0];
    while (total <= Math.floor(bins / 2)) total += counts[++typical];
    if (typical < 1 || typical > 7 || peak > typical + 3 || edge > typical + 1)
      continue;
    for (let j = 0; j < 5; j++)
      side = Math.max(side, values[at - 1 - j], values[at + bins + j]);
    if (side > typical + 4) continue;
    // A zero is the floor of the meter, not proof of silence. Prefer
    // sustained passages, then small peaks and gentle changes. Seek
    // softer edges (400 ms per side) within the same half-second band
    // of time spent at the floor. Keep ties in original order.
    const rank = [
      Number(counts[0] * 4 > bins),
      peak - typical,
      jump,
      Math.floor(counts[0] / 5),
      edgeLevel,
      counts[0],
      energyChange,
    ];
    const last = best?.rank;
    const first = last ? rank.findIndex((v, k) => v !== last[k]) : -1;
    if (!last || (first >= 0 && rank[first] < last[first])) best = { at, rank };
  }
  return best && best.at * 3;
}

export function ambientPassage(cat: Catalog, evidence: Project["evidence"]) {
  const clip = cat.clips[0];
  const { targetFrames: n, fps } = cat;
  if (
    cat.clips.length !== 1 ||
    clip.photo ||
    !clip.hasAudio ||
    clip.voice?.length !== 0 ||
    clip.transcript?.length ||
    clip.reservedVoice?.length ||
    clip.laughter?.length ||
    // Limit a single on-demand audition to 90 s. The passage service
    // holds the result in memory and bounds the file at 48 MiB.
    n < 45 ||
    n > 90 * fps ||
    n > clip.frames
  )
    return;
  const scan = evidence?.[clip.clipId];
  if (
    scan?.provider !== "local" ||
    scan.audioModel !== "Silero VAD v6 · local" ||
    scan.localTranscriptionIssue ||
    typeof scan.levels !== "string" ||
    scan.levels.length !== Math.ceil(clip.frames / 3) ||
    /[^0-9a-f]/.test(scan.levels)
  )
    return;
  // When most of a short recording is already in the picture, compare
  // that exact take with and without its sound. This makes no claim that
  // the microphone is clean. An isolated spike or a sound after the cut
  // is insufficient. Only count full 100 ms measurements in the picture.
  let start: number | undefined;
  if (clip.frames <= 30 * fps && 3 * n >= 2 * clip.frames) {
    const body = scan.levels.slice(0, Math.floor(n / 3));
    const audible = body.replaceAll("0", "").length;
    // A few spikes can pass an energy floor yet fail the final mix's
    // peak and loudness checks. Require a sustained, non-saturated bed.
    if (
      audible * 2 <= body.length ||
      !/[^0]{5}/.test(body) ||
      /^f+$/.test(body)
    )
      return;
    start = 0;
  } else if (clip.frames >= Math.max(30 * fps, n * 2)) {
    start = steadyStart(scan.levels, clip.frames, n);
  }
  if (start === undefined) return;
  const shot = (i: number) => [
    {
      clipId: clip.clipId,
      inFrame: start + Math.floor((i * n) / 3),
      outFrame: start + Math.floor(((i + 1) * n) / 3),
      keepOriginalAudio: true,
      muteMusic: true,
    },
  ];
  return {
    inFrame: start,
    outFrame: start + n,
    draft: { acts: [shot(0), shot(1), shot(2)] },
  };
}
