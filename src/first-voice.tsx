import { archivalSilence } from "./archival-silence";
import { clipTime, validClipRange } from "./clip-search";
import type { Project } from "./schemas/commands";

type VoiceCue = {
  clipNumber: number;
  at: number;
  inFrame: number;
  outFrame: number;
  evidence: "omission" | "voice" | "transcript";
};

// An omission marks an edge of surviving text, not the missing words or their
// duration. Audition a few seconds on either side in the original's clock.
export function firstVoiceCue(p: Project, story = 1): VoiceCue | undefined {
  const catalog = p.catalog;
  const edl = p.edl ?? p.stories?.[story - 1]?.edl;
  if (
    !edl ||
    !catalog ||
    catalog.projectId !== p.id ||
    edl.revision !== p.revision ||
    p.mode !== "manual" ||
    !p.protectVoices ||
    p.run.status !== "succeeded" ||
    p.musicId === archivalSilence ||
    p.voiceNote ||
    p.archive ||
    p.history?.length ||
    p.proposal ||
    (p.edl &&
      (story !== 1 ||
        p.output?.revision !== p.revision ||
        !p.output.receipt?.final.passed))
  )
    return;
  const withSound = new Set(
    catalog.clips.filter((c) => c.hasAudio && !c.photo).map((c) => c.clipId),
  );
  if (
    edl.acts
      .flat()
      .some((cut) => cut.keepOriginalAudio && withSound.has(cut.clipId))
  )
    return;

  let first: VoiceCue | undefined;
  for (const [index, clip] of catalog.clips.entries()) {
    if (
      !withSound.has(clip.clipId) ||
      Object.hasOwn(p.indexErrors ?? {}, clip.clipId) ||
      p.evidence?.[clip.clipId]?.provider === "fixture"
    )
      continue;
    const lines = clip.transcript?.filter(
      (s) => validClipRange(clip, s) && s.text.trim(),
    );
    const gap = lines?.find((l) => l.omissionBefore || l.omissionAfter);
    const voice = clip.voice?.find((s) => validClipRange(clip, s));
    const line = lines?.find((l) => !/[()[\]♪♫]/u.test(l.text));
    const span = gap ?? voice ?? line;
    if (!span || (first && !gap)) continue;
    const at =
      gap?.omissionAfter && !gap.omissionBefore ? gap.outFrame : span.inFrame;
    const cue: VoiceCue = {
      clipNumber: index + 1,
      at,
      inFrame: Math.max(0, at - 60),
      outFrame: Math.min(
        clip.frames,
        gap ? at + 60 : Math.min(span.outFrame + 30, at + 300),
      ),
      evidence: gap ? "omission" : voice ? "voice" : "transcript",
    };
    if (gap) return cue;
    first = cue;
  }
  return first;
}

// A transcript may survive only at the end of a recording. When the
// highlighted gap and the earliest other voice are disjoint, offer both.
// Never infer that a detector located the missing words or a new speaker.
export function earlierVoice(
  clip: NonNullable<Project["catalog"]>["clips"][number],
  gap: VoiceCue,
) {
  if (gap.evidence !== "omission") return;
  const voice = clip.voice
    ?.filter((v) => validClipRange(clip, v) && v.outFrame <= gap.inFrame)
    .sort((a, b) => a.inFrame - b.inFrame)[0];
  if (!voice) return;
  return {
    inFrame: Math.max(0, voice.inFrame - 30),
    outFrame: Math.min(voice.outFrame + 27, voice.inFrame + 300, gap.inFrame),
  };
}

export function voiceEvidence(cue: VoiceCue) {
  const evidence = {
    omission: "La transcripción tiene un salto",
    voice: "El detector señaló una posible voz",
    transcript: "Hay una frase transcrita",
  }[cue.evidence];
  return (
    evidence +
    " cerca de " +
    clipTime(cue.at) +
    " en el clip " +
    cue.clipNumber +
    "."
  );
}

export function FirstVoiceNotice({
  cue,
  id,
  story = 1,
  keepStoryOpen = false,
}: {
  cue: VoiceCue;
  id: string;
  story?: number;
  keepStoryOpen?: boolean;
}) {
  return (
    <div className="stack">
      <p>Este montaje deja fuera el sonido original. {voiceEvidence(cue)}</p>
      <a
        className="btn"
        href={`/projects/${id}/catalog?voz=${story}#voz-original`}
        target={keepStoryOpen ? "_blank" : undefined}
        rel={keepStoryOpen ? "noopener" : undefined}
      >
        Revisar el original en Clips{keepStoryOpen && " (otra pestaña)"}
      </a>
    </div>
  );
}
