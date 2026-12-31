import { useMemo } from "react";
import { MessageCircle, ArrowUpRight } from "lucide-react";
import type { Project } from "./schemas/commands";
import type { Piece, Sequence } from "./arrange";
import { scoreFor } from "./scores";
import { completeAudioAt, highlights } from "./dialogue";

export function DialoguePanel({
  p,
  acts,
  at,
  jump,
}: {
  p: Project;
  acts: Sequence;
  at: number;
  jump: (i: number) => void;
}) {
  const moments = useMemo(() => {
    const cuts = acts.flat();
    return p
      .catalog!.clips.flatMap((clip) =>
        highlights(clip).flatMap((cue) => {
          const includes = (c: Piece) =>
            c.clipId === clip.clipId &&
            c.inFrame < cue.outFrame &&
            c.outFrame > cue.inFrame;
          const i = cuts.findIndex(includes);
          if (i < 0) return [];
          const interrupted =
            completeAudioAt(cuts, clip.clipId, cue) < 0 &&
            cuts.some((c) => c.keepOriginalAudio && includes(c));
          return [{ ...cue, at: i, cut: cuts[i], interrupted }];
        }),
      )
      .sort((a, b) => b.weight - a.weight || a.at - b.at);
  }, [p.catalog, acts]);
  const note = moments.find((x) => x.at === at) ?? moments[0];
  if (!note) return null;
  const score = scoreFor(p.musicId);
  const track = score?.label.split(" · ")[0] ?? "Pista propia";
  return (
    <section className="dialoguePanel" aria-label="Lectura de la conversación">
      <div className="cueHeading">
        <MessageCircle size={16} /> <b>{note.label}</b>{" "}
        <span>· Toma {note.at + 1}</span>
        <span className="cueMix">
          {note.interrupted
            ? "Voz interrumpida"
            : note.cut.keepOriginalAudio
              ? note.cut.muteMusic
                ? "Solo voz y ambiente"
                : "Voz + " + track
              : note.cut.muteMusic
                ? "Silencio"
                : track + " · voz apagada"}
        </span>
      </div>
      {note.tone !== "delicate" && (
        <blockquote>
          «{note.quote.slice(0, 200)}
          {note.quote.length > 200 ? "…" : ""}»
        </blockquote>
      )}
      <small>{note.reason}</small>
      <div className="cueLinks">
        {moments
          .filter((x, i) => moments.findIndex((v) => v.at === x.at) === i)
          .sort((a, b) => a.at - b.at)
          .map((x) => (
            <button
              key={x.at}
              aria-pressed={x.at === at}
              onClick={() => jump(x.at)}
            >
              {x.at + 1} · {x.label}
              <ArrowUpRight size={13} />
            </button>
          ))}
      </div>
    </section>
  );
}
