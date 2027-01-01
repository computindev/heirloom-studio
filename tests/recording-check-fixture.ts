import { captionProject } from "./caption-project";
import type { Project } from "../src/schemas/commands";

export function recordingProject(): Project {
  const p = captionProject(null);
  const base = p.catalog!.clips[0];
  const clip = (clipId: string) => ({
    ...base,
    clipId,
    frames: 120,
    voice: [],
    laughter: [],
    transcript: [],
    description: clipId,
  });
  const cuts = ["reference", "before", "field", "after"].map((clipId, i) => ({
    clipId,
    cutId: String(i),
    locked: true,
    inFrame: 30,
    outFrame: 75,
    keepOriginalAudio: [0, 2].includes(i),
  }));
  p.catalog = {
    ...p.catalog!,
    clips: [
      { ...clip("reference"), voice: [{ inFrame: 36, outFrame: 69 }] },
      clip("before"),
      { ...clip("field"), voice: [{ inFrame: 43, outFrame: 58 }] },
      clip("after"),
    ],
  };
  p.edl = {
    ...p.edl!,
    durationFrames: 180,
    acts: [[{ ...cuts[0], muteMusic: true }], [cuts[1], cuts[2]], [cuts[3]]],
  };
  p.output = {
    ...p.output!,
    frames: 180,
    id: "a".repeat(64) + ".mp4",
    receipt: {
      ...p.output!.receipt!,
      final: { ...p.output!.receipt!.final, frames: 180 },
    },
  };
  const evidence = (levels: string) => ({
    levels,
    sampling: "local",
    sampleFrames: [],
    audioOffsetSamples: -1584,
    provider: "local" as const,
  });
  p.evidence = {
    reference: evidence("4".repeat(40)),
    field: evidence("0".repeat(10) + "a".repeat(15) + "0".repeat(15)),
  };
  return p;
}
