import { carried, recordingCuts, sameCarry } from "./closing-sound";
import { lengthOf, type Piece, type Sequence } from "./arrange";
import { previewClock } from "./clip-search";
import { indexTimeline } from "./comparison";
import { creditTiming, finalImageFrames } from "./credit";
import {
  answerAudioCuts,
  endingRamp,
  hasScoredEnding,
  musicPauses,
  sameMusicPause,
} from "./mix";
import type { Catalog, KeptMoment } from "./schemas/contracts";
import {
  bridgeAudition,
  photoRuns,
  closingMix,
  closingCue,
} from "./music-bridge";
import type { Project } from "./schemas/commands";

type Look = NonNullable<Project["finish"]>;
const natural: Look = {
  color: "natural",
  dissolve: false,
  title: "",
  credit: "",
};

export function reviewVersion(
  acts: Sequence,
  catalog: Catalog,
  finish: Look = natural,
  mark?: KeptMoment,
) {
  const clips = new Map(catalog.clips.map((c) => [c.clipId, c]));
  const cuts = acts.flat();
  const timeline = indexTimeline(
    cuts,
    new Map(
      catalog.clips.filter((c) => c.photo).map((c) => [c.clipId, c.frames]),
    ),
  );
  const microphones = recordingCuts(cuts);
  const audio = (
    microphones === cuts ? timeline : indexTimeline(microphones)
  ).shots.filter((s) => s.cut.keepOriginalAudio);
  const overlays = timeline.shots.filter((s) => s.overlay);
  const pauses = musicPauses(cuts);
  // A photograph over a recording adds a picture source, not another cut.
  const source = (id: string) => clips.get(id)?.sourceHash ?? id;
  const sources = new Set([
    ...cuts.map((c) => source(c.clipId)),
    ...overlays.map((s) => source(s.cut.cutawayPhotoId!)),
  ]);
  return {
    acts,
    clips,
    timeline,
    recordings: answerAudioCuts(microphones, mark),
    finish,
    audio,
    pauseWindows: pauses,
    overlayShots: overlays,
    shots: cuts.length,
    frames: timeline.frames,
    overlays: overlays.length,
    photos: cuts.filter((c) => clips.get(c.clipId)?.photo).length,
    sourceIds: sources,
    sources: sources.size,
    audioSources: new Set(audio.map((s) => source(s.cut.clipId))).size,
    audioFrames: audio.reduce((n, s) => n + lengthOf(s.cut), 0),
    audioShots: audio.length,
    pauses: pauses.length,
    pausedFrames: pauses.reduce((n, p) => n + p.end - p.start, 0),
  };
}
type Version = ReturnType<typeof reviewVersion>;

type PhotoReplacement = {
  shot: number;
  beforePhoto: number;
  afterPhoto: number;
  startFrame: number;
  endFrame: number;
  muteMusic: boolean;
};

function sameShotSettings(a: Piece, b: Piece) {
  return (
    a.inFrame === b.inFrame &&
    a.outFrame === b.outFrame &&
    a.keepOriginalAudio === b.keepOriginalAudio &&
    a.originalReduction === b.originalReduction &&
    !!a.muteMusic === !!b.muteMusic &&
    sameMusicPause(a, b) &&
    sameCarry(a.closingSound, b.closingSound) &&
    a.cutawayPhotoId === b.cutawayPhotoId
  );
}

// Catalogue numbers are shared by the album picker and the agent catalogue.
// Describe one substitution only when the picture is the sole shot edit.
export function reviewPhotoReplacement(
  saved: Version["timeline"],
  proposal: Version["timeline"],
  clips: Iterable<Catalog["clips"][number]>,
): PhotoReplacement | undefined {
  if (saved.shots.length !== proposal.shots.length) return;
  let changed: number | undefined;
  for (const { cut, index } of saved.shots) {
    const next = proposal.shots[index].cut;
    if (!sameShotSettings(cut, next)) return;
    if (cut.clipId === next.clipId) continue;
    if (
      changed !== undefined ||
      cut.keepOriginalAudio ||
      cut.cutawayPhotoId ||
      cut.musicPause
    )
      return;
    changed = index;
  }
  if (changed === undefined) return;
  const { cut, start, end } = saved.shots[changed];
  const album = [...clips];
  const number = (id: string) =>
    album.findIndex((c) => c.clipId === id && c.photo && !c.hasAudio) + 1;
  const beforePhoto = number(cut.clipId),
    afterPhoto = number(proposal.shots[changed].cut.clipId);
  if (
    !beforePhoto ||
    !afterPhoto ||
    album[beforePhoto - 1].sourceHash === album[afterPhoto - 1].sourceHash
  )
    return;
  return {
    shot: changed + 1,
    beforePhoto,
    afterPhoto,
    startFrame: start,
    endFrame: end,
    muteMusic: !!cut.muteMusic,
  };
}

export function photoReplacementLabel(change: PhotoReplacement) {
  const { shot, beforePhoto, afterPhoto, startFrame, endFrame, muteMusic } =
    change;
  return `Toma ${shot} · De la foto ${beforePhoto} a la foto ${afterPhoto}. ${previewClock(startFrame, endFrame)} · ${muteMusic ? "Sigue sin música." : "Se conserva el sonido de la toma."}`;
}

export function selectionChange(saved: Version, proposal: Version) {
  const beforeSound = carried(saved.acts.flat()),
    afterSound = carried(proposal.acts.flat());
  if (!sameCarry(beforeSound, afterSound))
    return afterSound
      ? "La grabación continúa sobre la última foto sin música durante " +
          ((afterSound.outFrame - afterSound.inFrame) / 30)
            .toFixed(2)
            .replace(".", ",") +
          " s."
      : "La grabación termina antes de la última foto.";
  const photo = reviewPhotoReplacement(
    saved.timeline,
    proposal.timeline,
    saved.clips.values(),
  );
  if (photo) return photoReplacementLabel(photo);
  const added = [...proposal.sourceIds].filter(
    (id) => !saved.sourceIds.has(id),
  ).length;
  const removed = [...saved.sourceIds].filter(
    (id) => !proposal.sourceIds.has(id),
  ).length;
  if (added || removed) {
    const count = (n: number) => n + (n === 1 ? " archivo" : " archivos");
    return (
      [
        added && count(added) + (added === 1 ? " nuevo" : " nuevos"),
        removed && count(removed) + " fuera del montaje",
      ]
        .filter(Boolean)
        .join(" · ") + "."
    );
  }
  const picture = (v: Version) =>
    v.timeline.shots.map(({ cut }) =>
      JSON.stringify([cut.clipId, cut.inFrame, cut.outFrame]),
    );
  const before = picture(saved),
    after = picture(proposal);
  const equal = (a: string[], b: string[]) =>
    a.length === b.length && a.every((v, i) => v === b[i]);
  if (before.length === after.length && before[0] !== after[0]) {
    const changed = saved.timeline.shots.flatMap(({ cut }, i) =>
      cut.clipId === proposal.timeline.shots[i].cut.clipId ? [] : [i],
    );
    const other = changed[1];
    const shots = saved.timeline.shots;
    const sameTiming = shots.every(({ cut }, i) =>
      sameShotSettings(cut, proposal.timeline.shots[i].cut),
    );
    if (
      sameTiming &&
      changed.length === 2 &&
      changed[0] === 0 &&
      other < before.length - 1 &&
      changed.every(
        (i, j) =>
          saved.clips.get(shots[i].cut.clipId)?.photo &&
          shots[i].cut.clipId ===
            proposal.timeline.shots[changed[1 - j]].cut.clipId,
      )
    ) {
      const sound = saved.audio.length
        ? "Las grabaciones empiezan en el mismo instante. "
        : "";
      return (
        "La primera foto cambia de lugar con la de la toma " +
        (other + 1) +
        ". " +
        sound +
        "Se conserva la imagen final."
      );
    }
  }
  if (!equal(before, after))
    return equal(before.sort(), after.sort())
      ? "Cambia el orden de las tomas."
      : "Cambia la selección de fragmentos de los mismos archivos.";
  if (
    saved.timeline.shots.some(
      ({ cut }, i) =>
        cut.cutawayPhotoId !== proposal.timeline.shots[i].cut.cutawayPhotoId,
    )
  )
    return "Cambian las fotos superpuestas a las grabaciones.";
  if (
    saved.timeline.shots.some(({ cut }, i) => {
      const other = proposal.timeline.shots[i].cut;
      return (
        !sameMusicPause(cut, other) ||
        cut.keepOriginalAudio !== other.keepOriginalAudio ||
        !!cut.muteMusic !== !!other.muteMusic ||
        (cut.keepOriginalAudio &&
          cut.originalReduction !== other.originalReduction)
      );
    })
  )
    return "Se mantiene la imagen y cambia la mezcla de las tomas.";
  if (saved.acts.some((a, i) => a.length !== proposal.acts[i]?.length))
    return "Cambia la distribución de las tomas entre actos.";
  return "Se conservan los cortes y los ajustes de sonido por toma.";
}

export const recordingDb = (reduction: number) =>
  (reduction ? "−" + reduction : "0") + " dB";

type Timeline = Version["timeline"];
type Shot = Timeline["shots"][number];
type LevelPosition = { shot: number; frame: number; reduction: number };
export type RecordingLevelChange = {
  clipId: string;
  sourceInFrame: number;
  sourceOutFrame: number;
  saved: LevelPosition;
  proposal: LevelPosition;
};

// Cut IDs are assigned by position on compile. The shared coordinate for a
// microphone is its selected audio stream (clipId) and a frame in that source.
export function reviewRecordingLevels(saved: Timeline, proposal: Timeline) {
  type Edge = {
    frame: number;
    side: "saved" | "proposal";
    shot: Shot;
    opens: boolean;
  };
  const sources = new Map<string, Edge[]>();
  for (const [side, timeline] of [
    ["saved", saved],
    ["proposal", proposal],
  ] as const) {
    for (const shot of timeline.shots) {
      const { clipId, inFrame, outFrame } = shot.cut;
      const edges = sources.get(clipId) ?? [];
      edges.push(
        { frame: inFrame, side, shot, opens: true },
        { frame: outFrame, side, shot, opens: false },
      );
      sources.set(clipId, edges);
    }
  }
  function position(shot: Shot, sourceFrame: number): LevelPosition {
    return {
      shot: shot.index + 1,
      frame: shot.start + sourceFrame - shot.cut.inFrame,
      reduction: shot.cut.originalReduction ?? 0,
    };
  }
  const changes: RecordingLevelChange[] = [];
  type Separate = LevelPosition & {
    side: "saved" | "proposal";
    clipId: string;
    sourceInFrame: number;
    sourceOutFrame: number;
  };
  const separateRecordingLevels: Separate[] = [];
  for (const [clipId, edges] of sources) {
    const active = { saved: new Set<Shot>(), proposal: new Set<Shot>() };
    const shared = { saved: new Set<Shot>(), proposal: new Set<Shot>() };
    let start = 0;
    for (const { frame, side, shot, opens } of edges.sort(
      (a, b) => a.frame - b.frame,
    )) {
      // Only report a change that belongs to exactly one occurrence on
      // each side. Overlapping duplicates have no unambiguous counterpart.
      if (
        start < frame &&
        active.saved.size === 1 &&
        active.proposal.size === 1
      ) {
        const [before] = active.saved,
          [after] = active.proposal;
        if (before.cut.keepOriginalAudio && after.cut.keepOriginalAudio) {
          shared.saved.add(before);
          shared.proposal.add(after);
          if (
            (before.cut.originalReduction ?? 0) !==
            (after.cut.originalReduction ?? 0)
          )
            changes.push({
              clipId,
              sourceInFrame: start,
              sourceOutFrame: frame,
              saved: position(before, start),
              proposal: position(after, start),
            });
        }
      }
      if (opens) active[side].add(shot);
      else active[side].delete(shot);
      start = frame;
    }
    // A slip can replace every source frame. Expose the actual controls
    // separately instead of linking two unrelated instants by shot number.
    const unpaired = edges.filter(
      ({ side, shot, opens }) =>
        opens && shot.cut.keepOriginalAudio && !shared[side].has(shot),
    );
    const hasBothSides =
      unpaired.some(({ side }) => side === "saved") &&
      unpaired.some(({ side }) => side === "proposal");
    if (unpaired.some(({ shot }) => shot.cut.originalReduction)) {
      for (const { side, shot } of unpaired) {
        if (!hasBothSides && !shot.cut.originalReduction) continue;
        separateRecordingLevels.push({
          side,
          clipId,
          ...position(shot, shot.cut.inFrame),
          sourceInFrame: shot.cut.inFrame,
          sourceOutFrame: shot.cut.outFrame,
        });
      }
    }
  }
  separateRecordingLevels.sort((a, b) =>
    a.side === b.side ? a.frame - b.frame : a.side === "saved" ? -1 : 1,
  );
  return {
    recordingLevelChanges: changes.sort(
      (a, b) => a.proposal.frame - b.proposal.frame,
    ),
    separateRecordingLevels,
  };
}

export function recordingLevelChanges(saved: Timeline, proposal: Timeline) {
  return reviewRecordingLevels(saved, proposal).recordingLevelChanges;
}

export function finishChanges(saved: Version, proposal: Version) {
  function settings(v: Version) {
    const f = v.finish;
    const yes = (on?: boolean) => (on ? "Sí" : "No");
    return {
      Título: f.title || "Sin título",
      Créditos: f.credit || "Sin créditos",
      Color: { natural: "Natural", sun: "Cálido", silver: "Blanco y negro" }[
        f.color
      ],
      Transición: f.crossfade
        ? "Encadenado suave"
        : f.dissolve
          ? "Fundido a negro"
          : "Corte directo",
      "Rótulos grandes": yes(f.largeCards),
      "Título abajo": yes(!!f.title.trim() && f.lowerTitle),
      "Música bajo el original": recordingDb(f.duckDb ?? 14),
      "Nivel del original": recordingDb(f.sourceReduction ?? 0),
      "Ambiente suave": yes(f.softenAmbience),
      "Reducir viento": yes(f.reduceWind),
      "Cierre tranquilo": closingMix(f, v.recordings, [...v.clips.values()])
        ? "Sí, también al pasar a las fotos"
        : yes(f.quietEnding),
      "Vuelta suave de la música": yes(f.quietReturn),
      "Música suave entre las tomas": yes(f.musicBridge),
    };
  }
  const before = settings(saved),
    after = settings(proposal);
  return (Object.keys(before) as (keyof typeof before)[])
    .filter((k) => before[k] !== after[k])
    .map((label) => ({ label, saved: before[label], proposal: after[label] }));
}

// Locate a saved source frame that is no longer heard anywhere in the
// proposal. Reordering or splitting the same recording cannot lose sound.
function removedAudioFrame(saved: Version, proposal: Version) {
  const coverage = new Map<string, { start: number; end: number }[]>();
  for (const { cut } of proposal.audio) {
    const key = proposal.clips.get(cut.clipId)?.sourceHash ?? cut.clipId;
    const intervals = coverage.get(key) ?? [];
    intervals.push({ start: cut.inFrame, end: cut.outFrame });
    coverage.set(key, intervals);
  }
  for (const intervals of coverage.values())
    intervals.sort((a, b) => a.start - b.start);
  for (const { cut, start } of saved.audio) {
    let frame = cut.inFrame;
    for (const range of coverage.get(
      saved.clips.get(cut.clipId)?.sourceHash ?? cut.clipId,
    ) ?? []) {
      if (range.start > frame || frame >= cut.outFrame) break;
      frame = Math.max(frame, range.end);
    }
    if (frame < cut.outFrame) return start + frame - cut.inFrame;
  }
}

type CueWindow = { start: number; end: number; value: string };

// Pauses and pictures may share an opening or overlap for only part of a
// shot. Their states can change only at one of these movie-time boundaries.
function firstWindowChange(before: CueWindow[], after: CueWindow[]) {
  const boundaries = new Set(
    [...before, ...after].flatMap((w) => [w.start, w.end]),
  );
  let left = 0,
    right = 0;
  for (const frame of [...boundaries].sort((a, b) => a - b)) {
    while (before[left]?.end <= frame) left++;
    while (after[right]?.end <= frame) right++;
    const previous =
      before[left]?.start <= frame ? before[left].value : undefined;
    const next = after[right]?.start <= frame ? after[right].value : undefined;
    if (previous !== next)
      return { frame, proposed: next !== undefined, example: false };
  }
  if (after.length)
    return { frame: after[0].start, proposed: true, example: true };
}

function pictureWindows(v: Version): CueWindow[] {
  return v.overlayShots.map(({ cut, start, overlay }) => ({
    start: start + overlay!.start,
    end: start + overlay!.end,
    value: v.clips.get(cut.cutawayPhotoId!)?.sourceHash ?? cut.cutawayPhotoId!,
  }));
}

type Stop = {
  kind: string;
  label: string;
  side: "saved" | "proposal";
  frame: number;
  level?: RecordingLevelChange;
};
export function reviewStops(
  saved: Version,
  proposal: Version,
  levels = recordingLevelChanges(saved.timeline, proposal.timeline),
) {
  const stops: Stop[] = [],
    examples: Stop[] = [];
  const add = (
    kind: string,
    label: string,
    version: Version,
    frame: number,
    example = false,
  ) =>
    (example ? examples : stops).push({
      kind,
      label: example ? "Ejemplo · " + label : label,
      side: version === proposal ? "proposal" : "saved",
      frame,
    });
  const photo = reviewPhotoReplacement(
    saved.timeline,
    proposal.timeline,
    saved.clips.values(),
  );
  if (photo)
    add(
      "photo",
      `Toma ${photo.shot} · Foto ${photo.beforePhoto} a foto ${photo.afterPhoto}`,
      proposal,
      photo.startFrame,
    );
  const missing = removedAudioFrame(saved, proposal);
  if (missing !== undefined)
    add("removedAudio", "Original que se retira", saved, missing);
  const pauseWindows = (v: Version) =>
    v.pauseWindows.map((w) => ({ ...w, value: "pause" }));
  const pause = firstWindowChange(pauseWindows(saved), pauseWindows(proposal));
  if (pause)
    add(
      "pause",
      pause.example
        ? "Pausa de la música"
        : pause.proposed
          ? "Pausa que se añade"
          : "Pausa que se retira",
      pause.proposed ? proposal : saved,
      pause.frame,
      pause.example,
    );
  for (const [i, level] of levels.entries()) {
    stops.push({
      kind: i === 0 ? "original" : "original-" + (i + 1),
      label: `Toma ${level.proposal.shot} · Original de ${recordingDb(level.saved.reduction)} a ${recordingDb(level.proposal.reduction)}`,
      side: "proposal",
      frame: level.proposal.frame,
      level,
    });
  }
  const addedAudio = removedAudioFrame(proposal, saved);
  if (addedAudio !== undefined) {
    add(
      levels.length ? "addedAudio" : "original",
      "Original que se añade",
      proposal,
      addedAudio,
    );
  } else if (!levels.length) {
    const original =
      proposal.audio.find((s) => !s.cut.muteMusic) ?? proposal.audio[0];
    if (original)
      add(
        "original",
        original.cut.muteMusic ? "Sonido original" : "Original con música",
        proposal,
        original.start,
        (saved.finish.sourceReduction ?? 0) ===
          (proposal.finish.sourceReduction ?? 0) &&
          (original.cut.muteMusic ||
            (saved.finish.duckDb ?? 14) === (proposal.finish.duckDb ?? 14)),
      );
  }
  const overlay = firstWindowChange(
    pictureWindows(saved),
    pictureWindows(proposal),
  );
  if (overlay)
    add(
      "overlay",
      overlay.example
        ? "Foto sobre la grabación"
        : overlay.proposed
          ? "Cambio de foto superpuesta"
          : "Foto superpuesta que se retira",
      overlay.proposed ? proposal : saved,
      overlay.frame,
      overlay.example,
    );
  for (const key of ["title", "credit"] as const) {
    if (
      saved.finish[key] === proposal.finish[key] &&
      !!saved.finish.largeCards === !!proposal.finish.largeCards &&
      (key !== "title" ||
        !!saved.finish.lowerTitle === !!proposal.finish.lowerTitle)
    )
      continue;
    const version = proposal.finish[key] ? proposal : saved;
    if (!version.finish[key]) continue;
    if (key === "title") add(key, "Título de apertura", version, 0);
    else {
      const finalFrames = finalImageFrames(
        version.acts.flat(),
        (id) => version.clips.get(id)?.frames,
      );
      const timing = creditTiming(version.frames, finalFrames);
      add(
        key,
        "Créditos del cierre",
        version,
        Math.min(version.frames - 1, timing.start + timing.fade),
      );
    }
  }
  if (
    !!saved.finish.quietEnding !== !!proposal.finish.quietEnding ||
    !!saved.finish.photoEnding !== !!proposal.finish.photoEnding
  ) {
    const version =
      proposal.finish.quietEnding &&
      (!saved.finish.quietEnding || proposal.finish.photoEnding)
        ? proposal
        : saved;
    if (hasScoredEnding(version.frames, version.pauseWindows)) {
      const ramp = endingRamp(version.frames, version.pauseWindows).start;
      const scored = version.timeline.shots.find(
        (s) => s.end > ramp && !s.cut.muteMusic,
      );
      if (scored)
        add(
          "ending",
          "Música del cierre",
          version,
          closingCue(version.finish, version.recordings, [
            ...version.clips.values(),
          ]) ?? Math.max(scored.start, ramp),
        );
    }
  }
  if (!!saved.finish.musicBridge !== !!proposal.finish.musicBridge) {
    const version = proposal.finish.musicBridge ? proposal : saved;
    const cuts = version.recordings;
    const cue = bridgeAudition(
      cuts,
      photoRuns(cuts, [...version.clips.values()]),
    );
    if (cue) add("bridge", "Música entre las tomas", version, cue.frame);
  }
  if (!!saved.finish.quietReturn !== !!proposal.finish.quietReturn) {
    const version = proposal.finish.quietReturn ? proposal : saved;
    const pause = version.pauseWindows.find((p) => p.end < version.frames);
    if (pause)
      add(
        "return",
        "Vuelta suave de la música",
        version,
        Math.max(pause.start, pause.end - 30),
      );
  }
  return [...stops, ...examples];
}
