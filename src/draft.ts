import { Schema as S } from "effect";
import { Finish, type Project } from "./schemas/commands";
import { Draft } from "./schemas/contracts";
import { lengthOf, type Sequence } from "./arrange";

// A tab-local recovery point contains only edit decisions and captions.
// Never apply it automatically or transfer decisions to another source set.
export const recoveryKey = (p: Project) => "heirloom:edit:" + p.id;
const Checkpoint = S.Struct({
  revision: S.Natural,
  catalogHash: S.String,
  acts: Draft.fields.acts,
  finish: Finish,
});
export function recover(p: Project, raw: string) {
  try {
    const value = S.decodeUnknownSync(Checkpoint)(JSON.parse(raw));
    if (
      !p.edl ||
      !p.catalog ||
      value.revision !== p.revision ||
      value.catalogHash !== p.edl.catalogHash
    )
      return;
    const acts: Sequence = value.acts.map((a) => [...a]);
    const cuts = acts.flat();
    if (
      cuts.length > p.edl.durationFrames / 15 ||
      cuts.reduce((t, c) => t + lengthOf(c), 0) !== p.edl.durationFrames
    )
      return;
    for (const c of cuts) {
      const source = p.catalog.clips.find((x) => x.clipId === c.clipId);
      if (
        !source ||
        lengthOf(c) < 15 ||
        c.outFrame > source.frames ||
        (c.keepOriginalAudio && !source.hasAudio)
      )
        return;
      if (
        cuts.some(
          (x) =>
            x !== c &&
            x.clipId === c.clipId &&
            x.inFrame < c.outFrame &&
            x.outFrame > c.inFrame,
        )
      )
        return;
    }
    return {
      acts,
      finish: value.finish,
      name: "Borrador recuperado",
      missing: [],
    };
  } catch {
    return;
  }
}
