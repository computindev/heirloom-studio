import {
  canUseOriginalAudio,
  exchangeContext,
  exchanges,
} from "../../dialogue";
import type { Catalog, Edl } from "../../schemas/contracts";
import { eligibleExchanges } from "./discovery";

type Clip = Catalog["clips"][number];
type Cut = Edl["acts"][number][number];
export type DismissedPassage = {
  sourceHash: string;
  inFrame: number;
  outFrame: number;
};
export function unheard(
  clips: readonly Clip[],
  cuts: readonly Cut[],
  excluded: ReadonlySet<string> = new Set(),
  playable: (clip: Clip) => boolean = () => true,
  dismissed: readonly DismissedPassage[] = [],
) {
  const blocked = new Set(excluded);
  const seen = new Set<string>();
  // Different annotations or privacy decisions on copies of one original
  // are ambiguous. Leave the choice to the owner in Clips.
  for (const c of clips) {
    if (seen.has(c.sourceHash)) blocked.add(c.sourceHash);
    seen.add(c.sourceHash);
  }
  const used = new Map<string, Cut[]>();
  for (const c of cuts) {
    const parts = used.get(c.clipId) ?? [];
    parts.push(c);
    used.set(c.clipId, parts);
  }
  let best;
  let rank = -1;
  for (const clip of clips) {
    if (
      blocked.has(clip.sourceHash) ||
      !clip.voice?.length ||
      !clip.hasAudio ||
      clip.photo
    )
      continue;
    const parts = used.get(clip.clipId) ?? [];
    if (parts.length && !parts.some((part) => part.keepOriginalAudio)) continue;
    const unavailable = [
      ...parts,
      ...dismissed.filter((s) => s.sourceHash === clip.sourceHash),
    ];
    const cues = exchanges(clip);
    const eligible = eligibleExchanges(clip, cues);
    if (!eligible) continue;
    let ready: boolean | undefined;
    for (const cue of eligible) {
      const length = cue.outFrame - cue.inFrame;
      if (
        length < 36 ||
        length > 900 ||
        cue.inFrame < 15 ||
        cue.outFrame > clip.frames - 15
      )
        continue;
      // A detector often starts at the loudest word, especially in wind.
      // Keep the whole reply. Never re-open a section seen in the film,
      // including a deliberately muted take or its cutaway.
      const inFrame = Math.max(0, cue.inFrame - exchangeContext.lead),
        outFrame = Math.min(clip.frames, cue.outFrame + exchangeContext.tail);
      if (unavailable.some((p) => p.inFrame < outFrame && p.outFrame > inFrame))
        continue;
      const score = (parts.length ? 1000 : 0) + Math.min(length, 240);
      if (score <= rank || !canUseOriginalAudio(clip, { inFrame, outFrame }))
        continue;
      ready ??= playable(clip);
      if (!ready) break;
      best = { clipId: clip.clipId, inFrame, outFrame, at: cue.inFrame };
      rank = score;
    }
  }
  return best;
}
