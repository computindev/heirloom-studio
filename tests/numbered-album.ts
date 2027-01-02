import { compile } from "../src/server/editorial/bounds";
import { captionProject } from "./caption-project";

export function numberedAlbum(p = captionProject(null)) {
  p.musicFrames = 120;
  const source = captionProject(null).catalog!.clips[0];
  const photo = (number: number) => ({
    ...source,
    clipId: "still-" + number,
    sourceHash: String(number).repeat(64),
    description: "Descripción privada " + number,
    keyframeIds: Array(3).fill(String(number).repeat(64) + ".jpg"),
    proxyId: String(number).repeat(64) + "-6.mp4",
    frames: 120,
    hasAudio: false,
    photo: true,
  });
  p.catalog = {
    ...p.catalog!,
    projectId: p.id,
    clips: [source, photo(2), photo(3), photo(4), photo(5)],
  };
  const shot = (
    clipId: string,
    outFrame: number,
    keepOriginalAudio = false,
  ) => ({
    clipId,
    inFrame: 0,
    outFrame,
    keepOriginalAudio,
  });
  p.edl = compile(
    {
      acts: [
        [shot(source.clipId, 60, true)],
        [shot("still-2", 30)],
        [{ ...shot("still-3", 30), muteMusic: true }],
      ],
    },
    p.catalog,
    p.revision,
  );
  return p;
}
