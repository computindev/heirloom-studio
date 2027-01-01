import { editableFrames, longPhotoFrames } from "./photo-time";
import { scoreFor } from "./scores";
import { momentAt, momentConflict } from "./kept-moment";
import type { Project } from "./schemas/commands";
import { clean, type Sequence } from "./arrange";

// A private connection can be the first film if discovery has finished and
// the owner has not chosen another story or published an earlier edit.
export function choosingFirstFilm(p: Project) {
  return (
    !!p.discover &&
    p.mode === "manual" &&
    !p.output &&
    !p.edl &&
    !p.proposal &&
    p.run.status === "succeeded" &&
    !!p.stories?.length &&
    p.stories[0].edl.revision === p.revision &&
    !!p.catalog &&
    !!p.grid
  );
}

// The final two acts of a photo pair are the same silent picture. Collapse
// that storage seam only in this viewer, never in the editable timeline.
export function savedPhotoPreview(p: Project): Sequence {
  const original = clean(p.edl!);
  const cuts = original.flat();
  if (cuts.length !== 3) return original;
  const [a, b, c] = cuts;
  if (
    b.clipId !== c.clipId ||
    b.outFrame !== c.inFrame ||
    b.keepOriginalAudio ||
    c.keepOriginalAudio ||
    b.muteMusic ||
    c.muteMusic ||
    b.cutawayPhotoId ||
    c.cutawayPhotoId ||
    !p.catalog?.clips.find((x) => x.clipId === b.clipId)?.photo
  )
    return original;
  return [[a, { ...b, outFrame: c.outFrame }]];
}

// The public edit contains only ordered source intervals and a neutral finish.
// Rebuild this on approval from the current notebook, never from browser cuts.
export function photoFilm(
  p: Project,
  sources: readonly string[],
  slow = false,
) {
  const clips = sources.map((source) =>
    p.catalog?.clips.find((c) => c.sourceHash === source),
  );
  if (
    clips.length < 2 ||
    new Set(sources).size !== clips.length ||
    clips.some((c) => !c)
  )
    return { error: "El catálogo cambió. Recarga el proyecto." };
  if (clips.some((c) => !c?.photo || c.hasAudio))
    return {
      error:
        "Esta idea incluye vídeo o sonido original. Puedes verla aquí. Solo las ideas formadas por fotos se pueden exportar desde esta sección.",
    };
  if (p.proposal)
    return {
      error:
        "Revisa o descarta la propuesta pendiente antes de preparar otra versión.",
    };
  if (
    p.run.status !== "succeeded" ||
    (!choosingFirstFilm(p) &&
      (!p.edl ||
        p.edl.revision !== p.revision ||
        p.output?.revision !== p.revision ||
        !p.output.receipt?.final.passed)) ||
    !p.grid ||
    !p.musicFrames ||
    Object.keys(p.indexErrors ?? {}).length
  )
    return {
      error:
        "Termina de exportar la película actual antes de comparar otra versión.",
    };
  // Whole tenths of a second keep the duration displayed in Studio exact.
  const frames =
    3 *
    Math.floor(
      Math.min(
        slow ? longPhotoFrames : 108,
        (scoreFor(p.musicId) ? 18000 : Math.min(p.musicFrames, 18000)) /
          clips.length,
        ...clips.map((c) => editableFrames(c!)),
      ) / 3,
    );
  if (slow && frames !== longPhotoFrames)
    return {
      error:
        "Esta selección o la pista actual no permiten seis segundos por foto.",
    };
  if (frames < 30)
    return {
      error:
        "No cabe un segundo por foto con la pista y los originales actuales. Reduce la selección de fotos o elige una pista más larga.",
    };
  const shots = clips.map((c) => ({
    clipId: c!.clipId,
    inFrame: 0,
    outFrame: frames,
    keepOriginalAudio: false,
  }));
  let acts: Sequence;
  if (shots.length === 2) {
    // The last act holds the second still. No restarted frames or effects.
    const [first, last] = shots;
    const seam = Math.floor(frames / 2);
    acts = [
      [first],
      [{ ...last, outFrame: seam }],
      [{ ...last, inFrame: seam }],
    ];
  } else {
    const a = Math.ceil(shots.length / 3),
      b = Math.ceil((shots.length * 2) / 3);
    acts = [shots.slice(0, a), shots.slice(a, b), shots.slice(b)];
  }
  const saved = p.edl ? savedPhotoPreview(p).flat() : [];
  if (p.edl?.keptMoment && momentAt(acts.flat(), p.edl.keptMoment) < 0)
    return { error: momentConflict };
  const same =
    saved.length === shots.length &&
    shots.every((s, i) => {
      const old = saved[i];
      return (
        old.clipId === s.clipId &&
        old.inFrame === s.inFrame &&
        old.outFrame === s.outFrame &&
        !old.keepOriginalAudio &&
        !old.cutawayPhotoId &&
        !old.muteMusic
      );
    }) &&
    (!p.finish ||
      (p.finish.color === "natural" &&
        !p.finish.dissolve &&
        !p.finish.crossfade &&
        !p.finish.quietEnding &&
        !p.finish.title &&
        !p.finish.credit));
  return {
    same,
    acts,
    // Present each photo once. The two-photo split is only needed for the stored edit.
    preview: [shots],
    frames: frames * shots.length,
    finish: {
      color: "natural" as const,
      dissolve: false,
      title: "",
      credit: "",
    },
  };
}
