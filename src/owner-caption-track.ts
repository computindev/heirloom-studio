import type { FilmCue } from "./captions";
import type { Project } from "./schemas/commands";

export type CaptionEdition = {
  projectId: string;
  revision: number;
  artifactId: string;
  sha256: string;
};
export type OwnerCaptionTrack = {
  cues: readonly FilmCue[];
  language?: "en" | "es";
};
export type OwnerCaptionState = {
  generation: number;
  track: OwnerCaptionTrack | null;
};
export type OwnerCaptionChange = OwnerCaptionState & {
  edition: CaptionEdition;
};

export const maxCaptionLines = 512;
export const maxCaptionText = 300;

export function editableCaptionEdition(p: Project): CaptionEdition | undefined {
  const o = p.output;
  const final = o?.receipt?.final;
  if (
    !o ||
    !final?.passed ||
    !final.decoded ||
    !final.hasAudio ||
    final.fps !== 30 ||
    final.codec !== "h264" ||
    final.frames !== o.frames ||
    !/^[a-f0-9]{64}$/.test(final.sha256) ||
    !/^[a-f0-9]{64}\.mp4$/.test(o.id) ||
    p.run.status !== "succeeded" ||
    p.revision !== o.revision ||
    p.edl?.revision !== p.revision ||
    p.edl.fps !== 30 ||
    Math.abs(p.edl.durationFrames - o.frames) > 1
  )
    return;
  return {
    projectId: p.id,
    revision: o.revision,
    artifactId: o.id,
    sha256: final.sha256,
  };
}

export function captionProblem(cues: readonly FilmCue[], frames: number) {
  if (!cues.length || cues.length > maxCaptionLines)
    return "La pista debe tener entre 1 y " + maxCaptionLines + " frases.";
  let end = 0;
  for (const cue of cues) {
    if (
      !Number.isSafeInteger(cue.inFrame) ||
      !Number.isSafeInteger(cue.outFrame) ||
      cue.inFrame < 0 ||
      cue.inFrame >= cue.outFrame ||
      cue.outFrame > frames
    )
      return "Revisa el inicio y el fin de la frase dentro de la película.";
    if (cue.inFrame < end)
      return "Ordena las frases por inicio y evita que se solapen.";
    if (
      !cue.text.trim() ||
      cue.text.length > maxCaptionText ||
      /[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(cue.text)
    )
      return (
        "Escribe una frase de hasta " +
        maxCaptionText +
        " caracteres en una sola línea."
      );
    end = cue.outFrame;
  }
}
