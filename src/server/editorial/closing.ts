import { clean } from "../../arrange";
import {
  carrySound,
  carried,
  sameCarry,
  ownerCarry,
  checkCarriedSound,
} from "../../closing-sound";
import type { Project } from "../../schemas/commands";
import type { Edl } from "../../schemas/contracts";
import { hash, compile, withMoment } from "./bounds";

// Present only this saved film with one optional change. The browser
// supplies neither media paths nor a start or end time for the microphone.
export function closingChoice(p: Project) {
  const { edl, catalog, output, grid } = p;
  if (
    !edl ||
    !catalog ||
    edl.revision !== p.revision ||
    edl.catalogHash !== hash(catalog) ||
    !grid ||
    !output ||
    output.revision !== p.revision ||
    output.frames !== edl.durationFrames ||
    !output.receipt?.final.passed ||
    p.run.status !== "succeeded" ||
    p.proposal ||
    p.proposalId ||
    edl.durationFrames > 1800 ||
    edl.acts.flat().length > 40
  )
    throw Error(ownerCarry);
  const acts = carrySound(p, clean(edl), edl.keptMoment);
  if (!acts) throw Error(ownerCarry);
  const trial = withMoment(
    compile({ acts }, catalog, edl.revision),
    catalog,
    edl.keptMoment,
  );
  const sound = carried(acts.flat())!;
  return {
    trial,
    sound,
    token: hash([
      "closing-1",
      p.id,
      p.revision,
      p.run.id,
      output,
      grid,
      edl,
      p.finish,
      p.editingDigests,
      sound,
    ]),
  };
}

// A chat or file can keep an approved sound. Only the owner can add
// recording time, after hearing this exact saved edition in Studio.
export function approveClosing(
  p: Project,
  next: Edl,
  agent: boolean,
  token?: string,
) {
  const before = carried(p.edl?.acts.flat() ?? []);
  const after = carried(next.acts.flat());
  if (!before && !after) return;
  if (!sameCarry(before, after)) {
    if (agent) throw Error(ownerCarry);
    if (after) {
      const choice = closingChoice(p);
      if (!token || choice.token !== token || !sameCarry(after, choice.sound))
        throw Error(ownerCarry);
    }
  }
  checkCarriedSound(p, next);
}
