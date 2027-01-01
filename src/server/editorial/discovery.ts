import {
  canUseOriginalAudio,
  exchanges,
  interpretSpanish,
  interpretLines,
  reading,
} from "../../dialogue";
import { phrase } from "../../phrasing";
import { similar, type Sequence } from "../../arrange";
import type { StoryOption } from "../../schemas/commands";
import type { BeatGrid, Catalog, Edl } from "../../schemas/contracts";
import { hash, validate } from "./bounds";
import { fit, snapToBeat } from "./direct";
import { storyDraft } from "./story";

type Clip = Catalog["clips"][number];
const capacity = (clips: readonly Clip[]) =>
  clips.reduce((s, c) => s + c.frames, 0);
function spanning<T>(items: readonly T[], count: number) {
  if (count >= items.length) return [...items];
  if (count < 1) return [];
  if (count === 1) return [items[0]];
  return Array.from(
    { length: count },
    (_, i) => items[Math.round((i * (items.length - 1)) / (count - 1))],
  );
}

// Keep the source order. A useful selection spans the collection. A near
// duplicate is eligible only when the film would otherwise run out of material.
function pick(
  pool: readonly Clip[],
  photoCount: number,
  videoCount: number,
  frames: number,
) {
  const distinct: Clip[] = [];
  for (const item of pool) {
    if (!distinct.some((p) => !!p.photo === !!item.photo && similar(p, item)))
      distinct.push(item);
  }
  const selected = new Set([
    ...spanning(
      distinct.filter((c) => c.photo),
      photoCount,
    ),
    ...spanning(
      distinct.filter((c) => !c.photo),
      videoCount,
    ),
  ]);
  let remaining = frames - capacity([...selected]);
  for (const clip of [...distinct, ...pool]) {
    if (
      (remaining <= 0 && selected.size >= 3) ||
      selected.size >= Math.floor(frames / 15)
    )
      break;
    if (!selected.has(clip)) {
      selected.add(clip);
      remaining -= clip.frames;
    }
  }
  return pool.filter((c) => selected.has(c));
}

function anchorFor(cat: Catalog) {
  const options = cat.clips.flatMap((clip) =>
    exchanges(clip).flatMap((moment) => {
      const length = moment.outFrame - moment.inFrame;
      if (length < 36 || length > Math.min(cat.targetFrames - 45, 900))
        return [];
      const span = {
        inFrame: Math.max(moment.inFrame - 12, 0),
        outFrame: Math.min(moment.outFrame + 18, clip.frames),
      };
      if (
        !canUseOriginalAudio(clip, span) ||
        span.outFrame - span.inFrame > cat.targetFrames - 45
      )
        return [];
      const note = reading(clip, moment);
      const weight =
        (note?.weight ?? 1) * 10 +
        (note?.quote ? 4 : 0) +
        Math.min(length, 240) / 120;
      return [{ clip, span, weight }];
    }),
  );
  return options.sort((a, b) => b.weight - a.weight)[0];
}

// A timestamp is evidence for an audition, not for a speaker's identity.
function singleRecordingVoice(cat: Catalog) {
  const clip = cat.clips[0];
  if (
    clip.photo ||
    !clip.hasAudio ||
    clip.frames <= cat.targetFrames ||
    clip.reservedVoice?.length
  )
    return;
  const lines = clip.transcript ?? [];
  // exchanges() ignores unusable intervals. Losing one could leave an
  // apparently unambiguous cue and open the microphone on the wrong take.
  if (
    [...(clip.voice ?? []), ...lines].some(
      (e) => e.inFrame >= e.outFrame || e.outFrame > clip.frames,
    )
  )
    return;
  const cues = exchanges(clip);
  if (cues.length !== 1) return;
  const cue = cues[0];
  const duration = cue.outFrame - cue.inFrame;
  if (
    duration < 36 ||
    duration > 900 ||
    cat.targetFrames < duration + 30 ||
    cue.inFrame < 15 ||
    clip.frames - cue.outFrame < 15 ||
    !canUseOriginalAudio(clip, cue)
  )
    return;

  // Older transcripts may have no intent annotations. Check the words for
  // privacy as well as the labels, including a request split across lines.
  if (lines.some((l) => l.omissionBefore || l.omissionAfter)) return;
  const tones = new Set([
    interpretLines(lines),
    ...lines.flatMap((line) => [
      interpretSpanish(line.text),
      line.intent ?? "unknown",
    ]),
  ]);
  tones.delete("unknown");
  if (tones.has("delicate") || tones.size > 1) return;

  const start = Math.max(
    0,
    Math.min(
      clip.frames - cat.targetFrames,
      cue.inFrame - Math.floor((cat.targetFrames - duration) / 2),
    ),
  );
  const end = start + cat.targetFrames;
  const quietStart = Math.max(start + 15, cue.inFrame - 8);
  const quietEnd = Math.min(end - 15, cue.outFrame + 27);
  const shot = (inFrame: number, outFrame: number, muteMusic = false) => ({
    clipId: clip.clipId,
    inFrame,
    outFrame,
    keepOriginalAudio: true,
    ...(muteMusic ? { muteMusic: true } : {}),
  });
  // A couple of isolated piano notes read like a false start. Give a
  // musical phrase room on either side, or stay with the microphone.
  const minimumPhrase = 3 * cat.fps;
  const quietOpen = quietStart - start < minimumPhrase;
  const quietClose = end - quietEnd < minimumPhrase;
  const seconds = Math.floor(cue.inFrame / cat.fps);
  const timestamp =
    Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  const length = (duration / cat.fps).toLocaleString("es", {
    maximumFractionDigits: 1,
  });
  return {
    detail: `En el minuto ${timestamp} de la grabación original se detectó voz durante unos ${length} s. ${quietOpen && quietClose ? "Escucha solo el sonido original durante todo el montaje." : "Escucha ese tramo sin música, con el sonido ambiente antes y después."}`,
    draft: {
      acts: [
        [shot(start, quietStart, quietOpen)],
        [shot(quietStart, quietEnd, true)],
        [shot(quietEnd, end, quietClose)],
      ],
    },
  };
}

export function discoverStories(
  cat: Catalog,
  grid: typeof BeatGrid.Type,
  revision: number,
  listen: boolean,
) {
  const choices: StoryOption[] = [];
  const byId = new Map(cat.clips.map((c) => [c.clipId, c]));
  function offer(
    kind: StoryOption["kind"],
    title: string,
    detail: string,
    prepared: Edl,
  ) {
    const edl = snapToBeat(prepared, grid, cat).edl;
    const id = hash([edl.catalogHash, edl.beatsHash, edl.acts]);
    if (!choices.some((s) => s.id === id))
      choices.push({ id, kind, title, detail, edl });
  }
  function add(
    kind: StoryOption["kind"],
    title: string,
    detail: string,
    draft: ReturnType<typeof storyDraft>,
  ) {
    const raw = fit(draft, cat, revision);
    const protectedEdit = listen
      ? validate(
          {
            ...raw,
            acts: phrase(
              raw.acts.map((a) => [...a]),
              cat,
            ) as unknown as Edl["acts"],
          },
          cat,
        )
      : raw;
    // The voice-led promise overrides the generic treatment for a
    // celebration. Offer it only if the second shot still carries speech.
    let prepared = protectedEdit;
    if (kind === "voice") {
      const lead = protectedEdit.acts.flat()[1];
      const source = lead && byId.get(lead.clipId);
      if (
        !source ||
        !lead.keepOriginalAudio ||
        !canUseOriginalAudio(source, lead) ||
        !exchanges(source).some(
          (w) => lead.inFrame <= w.inFrame && w.outFrame <= lead.outFrame,
        )
      )
        return;
      const acts = protectedEdit.acts.map((a) =>
        a.map((c) => (c === lead ? { ...c, muteMusic: true } : c)),
      ) as unknown as Edl["acts"];
      prepared = validate({ ...protectedEdit, acts }, cat);
    }
    offer(kind, title, detail, prepared);
  }
  const first = storyDraft(cat, "classic", listen);
  add(
    "sequence",
    "Tal como llegó",
    "Sigue el orden de los archivos del álbum. Una forma de recorrer la selección sin suponer cuándo ocurrió cada momento.",
    first,
  );
  if (listen && cat.clips.length === 1) {
    const voice = singleRecordingVoice(cat);
    // The three cuts already form one intact, centred recording. Generic
    // phrasing would treat them as a single run and change its mix.
    if (voice)
      offer(
        "voice",
        "Escuchar la voz",
        voice.detail,
        fit(voice.draft, cat, revision),
      );
  }
  if (cat.clips.length < 3 || cat.targetFrames < 90) return choices;
  const photographs = cat.clips.filter((c) => c.photo);
  const movies = cat.clips.filter((c) => !c.photo);
  const anchor = listen && anchorFor(cat);
  if (anchor) {
    const rest =
      cat.targetFrames - (anchor.span.outFrame - anchor.span.inFrame);
    const pool = cat.clips.filter((c) => c !== anchor.clip);
    const maxCount = Math.floor(rest / 15);
    const selected = pick(
      pool,
      Math.min(Math.max(1, Math.round(rest / 235)), Math.floor(maxCount / 2)),
      Math.min(Math.max(2, Math.ceil(rest / 375)), Math.floor(maxCount / 2)),
      rest,
    );
    if (selected.length >= 2 && capacity(selected) >= rest) {
      const idea: { acts: Sequence } = storyDraft(
        {
          ...cat,
          targetFrames: rest,
          clips: selected as unknown as Catalog["clips"],
        },
        "classic",
        listen,
      );
      idea.acts = idea.acts.map((act) =>
        act.map((cut) => {
          const c = byId.get(cut.clipId)!;
          // Never open an unscanned microphone. Local VAD is fallible, so
          // disclose original field sound before the owner chooses the film.
          return c.hasAudio &&
            c.voice?.length === 0 &&
            !c.transcript?.length &&
            !c.reservedVoice?.length
            ? { ...cut, keepOriginalAudio: true }
            : cut;
        }),
      );
      idea.acts[0].splice(1, 0, {
        clipId: anchor.clip.clipId,
        ...anchor.span,
        keepOriginalAudio: true,
        muteMusic: true,
      });
      add(
        "voice",
        "Una voz para empezar",
        "Una voz detectada entra en la segunda toma, sin música. Oirás también sonido ambiente. Escucha la prueba antes de compartir.",
        idea,
      );
    }
  }
  if (photographs.length >= 2 && movies.length) {
    const wanted = Math.min(
      photographs.length,
      Math.max(2, Math.floor(cat.targetFrames / 100)),
      Math.floor(cat.targetFrames / 15) - 1,
    );
    const selected = pick(
      cat.clips,
      wanted,
      Math.max(1, Math.ceil((cat.targetFrames - 100 * wanted) / 215)),
      cat.targetFrames,
    );
    if (selected.length >= 3 && capacity(selected) >= cat.targetFrames) {
      const idea = storyDraft(
        { ...cat, clips: selected as unknown as Catalog["clips"] },
        "classic",
        listen,
      );
      if (idea.acts.flat().filter((x) => byId.get(x.clipId)?.photo).length >= 2)
        add(
          "photos",
          "Álbum en movimiento",
          "Una selección de fotografías con pausas para mirarlas. Los vídeos dan contexto entre las imágenes.",
          idea,
        );
    }
  }
  // Albums without speech may produce the same selection twice. Only
  // offer a rhythm study when the viewer will see a different sequence.
  if (choices.length === 1) {
    const rhythm = storyDraft(cat, "lively", listen);
    const baseline = choices[0].edl.acts.flat();
    const alternate = rhythm.acts.flat();
    if (
      alternate.length !== baseline.length ||
      alternate.some((c, i) => c.clipId !== baseline[i].clipId)
    )
      add(
        "pulse",
        "A otro ritmo",
        "Combina los planos por ritmo y movimiento. El orden puede cambiar. Compara el inicio y el final con la selección del álbum.",
        rhythm,
      );
  }
  return choices;
}
