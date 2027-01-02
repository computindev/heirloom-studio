import { archivalSilence } from "./archival-silence";
import { clipTime, validClipRange } from "./clip-search";
import type { Project } from "./schemas/commands";

type VoiceCue = {
  clipNumber: number;
  outside?: true;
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
  const cuts = edl.acts.flat();
  if (cuts.some((cut) => cut.keepOriginalAudio && withSound.has(cut.clipId)))
    return;
  const pictured = new Set(cuts.map((cut) => cut.clipId));

  let first: VoiceCue | undefined;
  let best = -1;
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
    if (!span) continue;
    const outside = !pictured.has(clip.clipId);
    // An unused recording may help when there is no lead in the edit.
    // Never displace a visible recording just because another has a gap.
    const rank = (outside ? 0 : 2) + (gap ? 1 : 0);
    if (rank <= best) continue;
    best = rank;
    const at =
      gap?.omissionAfter && !gap.omissionBefore ? gap.outFrame : span.inFrame;
    const cue: VoiceCue = {
      clipNumber: index + 1,
      ...(outside && { outside: true as const }),
      at,
      inFrame: Math.max(0, at - 60),
      outFrame: Math.min(
        clip.frames,
        gap ? at + 60 : Math.min(span.outFrame + 30, at + 300),
      ),
      evidence: gap ? "omission" : voice ? "voice" : "transcript",
    };
    if (gap && !outside) return cue;
    first = cue;
  }
  return first;
}

// A transcript may survive only at the end of a recording. When the
// onset precedes the gap by at least a second, offer both, even when
// continuous speech extends into the gap.
// Never infer that a detector located the missing words or a new speaker.
export function earlierVoice(
  clip: NonNullable<Project["catalog"]>["clips"][number],
  gap: VoiceCue,
) {
  if (gap.evidence !== "omission") return;
  const voice = clip.voice
    ?.filter((v) => validClipRange(clip, v) && v.inFrame <= gap.inFrame - 30)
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
    (cue.outside ? ", que no aparece en este montaje." : ".")
  );
}

// Scope owner navigation to the version actually on screen. Do not put
// transcript words, filenames or the private search query in this link.
export function voiceScope(p: Project, story: number) {
  const origin = p.edl
    ? "film-" + p.output?.receipt?.final.sha256
    : "story-" + p.stories?.[story - 1]?.id;
  return [p.run.id, p.revision, origin].join(".");
}

export function FirstVoiceNotice({
  cue,
  p,
  story = 1,
  keepStoryOpen = false,
}: {
  cue: VoiceCue;
  p: Project;
  story?: number;
  keepStoryOpen?: boolean;
}) {
  const query = new URLSearchParams({
    voz: String(story),
    origen: voiceScope(p, story),
  });
  return (
    <div className="stack">
      <p>Este montaje deja fuera el sonido original. {voiceEvidence(cue)}</p>
      <a
        className="btn"
        href={`/projects/${p.id}/catalog?${query}#voz-original`}
        target={keepStoryOpen ? "_blank" : undefined}
        rel={keepStoryOpen ? "noopener" : undefined}
      >
        Revisar el original en Clips{keepStoryOpen && " (otra pestaña)"}
      </a>
    </div>
  );
}
