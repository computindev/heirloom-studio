import {
  canUseOriginalAudio,
  exchanges,
  interpretSpanish,
  interpretLines,
  reading,
} from "../../dialogue";
import { phrase } from "../../phrasing";
import { similar, type Sequence } from "../../arrange";
import { previewClock } from "../../clip-search";
import { ambientPassage } from "./ambience";
import type { Project, StoryOption } from "../../schemas/commands";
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

type Span = { inFrame: number; outFrame: number };
type Lines = NonNullable<Clip["transcript"]>;

// If both tracks exist, transcript-only cues may be a mistimed duplicate of
// a passage on the voice track. Do not present those tracks as alternatives.
function tracksAgree(voice: Clip["voice"], lines: Lines) {
  if (!lines.length) return true;
  if (!voice) return lines.every((line) => line.text.trim().length > 0);
  const ordered = [...voice].sort((a, b) => a.inFrame - b.inFrame);
  let at = 0;
  return lines.every((line) => {
    while (at < ordered.length && ordered[at].outFrame <= line.inFrame) at++;
    return at < ordered.length && ordered[at].inFrame < line.outFrame;
  });
}

function exchangeReading(lines: Lines) {
  const tones = new Set([
    interpretLines(lines),
    ...lines.flatMap((line) => [
      interpretSpanish(line.text),
      line.intent ?? "unknown",
    ]),
  ]);
  tones.delete("unknown");
  if (tones.has("delicate")) return "private";
  return tones.size > 1 ? "ambiguous" : "consistent";
}

// Check the whole recording before suggesting any excerpt. A privacy
// request in a different turn of the same recording still counts.
export function eligibleExchanges(
  clip: Clip,
  cues: Span[],
  checkTiming = true,
) {
  const lines = clip.transcript ?? [];
  if (
    clip.reservedVoice?.length ||
    lines.some((l) => l.omissionBefore || l.omissionAfter) ||
    [...(clip.voice ?? []), ...lines].some(
      (e) =>
        !Number.isSafeInteger(e.inFrame) ||
        !Number.isSafeInteger(e.outFrame) ||
        e.inFrame < 0 ||
        e.inFrame >= e.outFrame ||
        e.outFrame > clip.frames,
    )
  )
    return null;
  // Only join words inside one exchange. A line ending in "no" must not
  // change the meaning of a different conversation minutes later.
  const ordered = [...lines].sort((a, b) => a.inFrame - b.inFrame);
  if (checkTiming && !tracksAgree(clip.voice, ordered)) return null;

  let lineAt = 0;
  const consistent = new Set<Span>();
  for (const cue of cues) {
    const firstLine = lineAt;
    while (lineAt < ordered.length && ordered[lineAt].inFrame < cue.outFrame)
      lineAt++;
    const reading = exchangeReading(ordered.slice(firstLine, lineAt));
    if (reading === "private") return null;
    if (reading === "consistent") consistent.add(cue);
    else if (cues.length === 1) return null;
  }
  return consistent;
}

function singleRecordingVoices(cat: Catalog, cues: Span[]) {
  const clip = cat.clips[0];
  const eligible = eligibleExchanges(clip, cues, cues.length > 1);
  if (!eligible) return null;
  // A whole recording has no alternate window. It still needs the same
  // privacy decision as a cut one frame shorter.
  if (clip.frames === cat.targetFrames)
    return eligible.size === cues.length ? [] : null;
  const windows: NonNullable<ReturnType<typeof voiceWindow>>[] = [];
  for (const [i, cue] of cues.entries()) {
    if (!eligible.has(cue)) continue;
    const window = voiceWindow(cat, cue, cues.length > 1);
    if (
      !window ||
      (i > 0 && cues[i - 1].outFrame > window.start) ||
      (i + 1 < cues.length && cues[i + 1].inFrame < window.end) ||
      (windows.at(-1)?.end ?? 0) > window.start
    )
      continue;
    windows.push(window);
  }
  return spanning(windows, 3).filter((window) =>
    canUseOriginalAudio(clip, { inFrame: window.start, outFrame: window.end }),
  );
}

function voiceWindow(cat: Catalog, cue: Span, compare: boolean) {
  const clip = cat.clips[0];
  const duration = cue.outFrame - cue.inFrame;
  if (
    duration < 36 ||
    duration > 900 ||
    cat.targetFrames < duration + 30 ||
    cue.inFrame < 15 ||
    clip.frames - cue.outFrame < 15
  )
    return;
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
    start,
    end,
    timestamp,
    excerpt: { clipId: clip.clipId, inFrame: quietStart, outFrame: quietEnd },
    detail: compare
      ? `Se detectaron unos ${length} s de voz. Esta prueba reproduce el fragmento original. ${quietOpen && quietClose ? "La película conserva solo el sonido de la grabación." : "En la película, la música deja paso a la voz."}`
      : `En el minuto ${timestamp} de la grabación original se detectó voz durante unos ${length} s. ${quietOpen && quietClose ? "Escucha solo el sonido original durante todo el montaje." : "Escucha ese tramo sin música, con el sonido ambiente antes y después."}`,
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
  evidence?: Project["evidence"],
) {
  const choices: StoryOption[] = [];
  const byId = new Map(cat.clips.map((c) => [c.clipId, c]));
  function offer(
    kind: StoryOption["kind"],
    title: string,
    detail: string,
    prepared: Edl,
    excerpt?: StoryOption["voiceExcerpt"],
  ) {
    const edl = snapToBeat(prepared, grid, cat).edl;
    const id = hash([edl.catalogHash, edl.beatsHash, edl.acts]);
    if (!choices.some((s) => s.id === id))
      choices.push({
        id,
        kind,
        title,
        detail,
        edl,
        ...(excerpt &&
          (kind === "ambience"
            ? { soundExcerpt: excerpt }
            : { voiceExcerpt: excerpt })),
      });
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
  const clip = cat.clips[0];
  const cues =
    listen &&
    cat.clips.length === 1 &&
    !clip.photo &&
    clip.frames >= cat.targetFrames
      ? exchanges(clip)
      : [];
  const voices = cues.length ? singleRecordingVoices(cat, cues) : [];
  const compareVoices = clip.frames > cat.targetFrames && cues.length > 1;
  const sound = listen && ambientPassage(cat, evidence);
  // null vetoes automatic audio. An empty list can simply mean that
  // a safe line fits the first cut but has too little room for a preview.
  if (compareVoices || voices === null || sound) {
    // Leave the microphone choice to the listener. Generic phrasing could
    // otherwise promote a different exchange on the arrival-order card.
    offer(
      "sequence",
      sound && sound.inFrame === 0 ? "Con música" : "Tal como llegó",
      sound && sound.inFrame === 0
        ? "Con música, sin el sonido original. Prueba el mismo tramo con su grabación antes de elegir."
        : "Desde el principio de la grabación, sin el sonido original.",
      fit(storyDraft(cat, "classic", false), cat, revision),
    );
  } else {
    add(
      "sequence",
      "Tal como llegó",
      "Sigue el orden de los archivos del álbum. Una forma de recorrer la selección sin suponer cuándo ocurrió cada momento.",
      storyDraft(cat, "classic", listen),
    );
  }
  if (sound) {
    const { inFrame, outFrame, draft } = sound;
    offer(
      "ambience",
      "Escuchar el ambiente",
      `${previewClock(inFrame, outFrame)} de la grabación original. Se mantiene el sonido de este tramo, sin música.`,
      fit(draft, cat, revision),
      { clipId: clip.clipId, inFrame, outFrame, clipSnapshot: hash(clip) },
    );
  }
  if (voices?.length) {
    const snapshot = compareVoices ? hash(clip) : undefined;
    for (const voice of voices) {
      // The cuts form a continuous take. Generic phrasing would change its mix.
      offer(
        "voice",
        compareVoices ? `Escuchar en ${voice.timestamp}` : "Escuchar la voz",
        voice.detail,
        fit(voice.draft, cat, revision),
        snapshot ? { ...voice.excerpt, clipSnapshot: snapshot } : undefined,
      );
    }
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
