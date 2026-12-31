import type { Project } from "../src/schemas/commands";
import type { Catalog } from "../src/schemas/contracts";

type Clip = Catalog["clips"][number];

export function captionProject(
  transcript: Clip["transcript"] = [
    { inFrame: 40, outFrame: 74, text: "¿Cómo estás, mamá?" },
    { inFrame: 80, outFrame: 105, text: "¡Muy bien!" },
  ],
  clip: Partial<Clip> = {},
  intro: Clip["transcript"] = null,
): Project {
  const source: Clip = {
    clipId: "voice",
    sourceHash: "original",
    frames: 300,
    hasAudio: true,
    proxyId: "proxy",
    keyframeIds: ["a", "b", "c"],
    description: "Toma",
    transcript,
    voice: null,
    laughter: null,
    emotionScore: null,
    visualQuality: null,
  };
  const cut = (
    cutId: string,
    inFrame: number,
    outFrame: number,
    clipId = "voice",
  ) => ({
    cutId,
    inFrame,
    outFrame,
    clipId,
    locked: true,
    keepOriginalAudio: true,
  });
  return {
    id: "demo",
    mode: "manual",
    name: "Diálogo",
    folderId: "folder",
    musicId: "music",
    targetFrames: 120,
    revision: 3,
    updated: 0,
    run: { id: "r", stage: "Listo", status: "succeeded", progress: 100 },
    excluded: [],
    catalog: {
      projectId: "demo",
      version: 1,
      fps: 30,
      targetFrames: 120,
      clips: [
        { ...source, ...clip },
        { ...source, clipId: "intro", transcript: intro },
      ],
    },
    edl: {
      version: 1,
      revision: 3,
      fps: 30,
      durationFrames: 120,
      catalogHash: "catalog",
      beatsHash: "beats",
      acts: [
        [cut("A", 53, 98, "intro")],
        [cut("B", 35, 75)],
        [cut("C", 75, 110)],
      ],
    },
    output: {
      revision: 3,
      frames: 120,
      id: "final.mp4",
      receipt: {
        requested: "ffmpeg",
        effective: "ffmpeg",
        version: "test",
        mixId: "mix",
        elapsed: 0,
        final: {
          passed: true,
          decoded: true,
          hasAudio: true,
          fps: 30,
          frames: 120,
          codec: "h264",
          width: 1920,
          height: 1080,
          sha256: "verified",
          lufs: -16,
          peakDbtp: -1,
        },
      },
    },
  };
}
