import {
  canAuditionRecording,
  canReduceWind,
  windOption,
  fieldMix,
} from "../../wind";
import { verifiedTake } from "../media/verified-take";
import { delivery } from "../media/delivery";
import { unchangedFile, sha256 } from "../archive/files";
import { createReadStream, existsSync, statSync } from "node:fs";
import { Readable } from "node:stream";
import { basename } from "node:path";
import {
  artifact,
  inside,
  mediaFile,
  get,
  matchesCurrentPublishedEdit,
} from "../jobs/db";
import { hash } from "../editorial/bounds";
import { scoreFor } from "../../scores";
import { range } from "../../tv/stream";
import { previewNeedsReview, previewRange } from "../../clip-search";
import type { PassageInput } from "../media/passage";
import type { Project } from "../../schemas/commands";
import { local } from "./local.server";
import { currentVoicePassage } from "./unheard.server";
import { currentMarkedFilm, currentYearPassage } from "./finder.server";
// Return the audibility or ordinary-ambience decision for a catalogued proxy. The stereo
// source WAV stays local, including when the shot is a user's temporary trim.
export async function measureMic(
  req: Request,
  projectId: string,
  proxyId: string,
) {
  try {
    local(req);
    const p = get(projectId),
      clip = p.catalog?.clips.find((c) => c.proxyId === proxyId);
    const params = new URL(req.url).searchParams;
    const start = params.get("micIn"),
      end = params.get("micOut");
    if (
      !clip?.hasAudio ||
      !/^[a-f0-9]{64}$/.test(clip.clipId) ||
      !start ||
      !end ||
      !/^\d+$/.test(start) ||
      !/^\d+$/.test(end) ||
      Number(end) <= Number(start) ||
      Number(end) > clip.frames ||
      Number(end) - Number(start) > 18000
    )
      throw Error("Intervalo no válido.");
    const wav = inside(artifact(p, ""), artifact(p, clip.clipId + ".wav"));
    const { measureAudibleCut } = await import("../render/ffmpeg");
    const audible = await measureAudibleCut(
      wav,
      Number(start),
      Number(end),
      req.signal,
      params.get("ordinaryAmbience") === "1",
    );
    return Response.json(
      { audible },
      { headers: { "Cache-Control": "private, max-age=86400" } },
    );
  } catch {
    return new Response(null, { status: 404 });
  }
}

const noStore = { "Cache-Control": "private, no-store" };
function recordingAudio(p: Project, clipId: string, proxy: string) {
  if (/^[a-f0-9]{64}$/.test(clipId)) {
    const wav = artifact(p, clipId + ".wav");
    if (existsSync(wav)) return inside(artifact(p, ""), wav);
  }
  return proxy;
}

let preparing = 0;
async function preparePassage(
  req: Request,
  media: PassageInput,
  current: () => boolean,
  selection?: string,
  master?: () => Promise<Uint8Array>,
  verifySource?: () => ReturnType<typeof verifiedTake>,
) {
  if (preparing >= 4)
    return new Response(null, { status: 429, headers: noStore });
  preparing++;
  try {
    const { renderPassage } = await import("../media/passage");
    const take = await verifySource?.();
    const input = take
      ? { ...media, video: take.proxy, audio: take.audio }
      : media;
    const bytes = master
      ? await master()
      : await renderPassage(input, req.signal);
    if (!current() || req.signal.aborted) throw Error();
    take?.check();
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": media.video ? "video/mp4" : "audio/mp4",
        ...noStore,
        "X-Heirloom-Passage": "1",
        ...(selection && { "X-Heirloom-Selection": selection }),
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } finally {
    preparing--;
  }
}

// Bind the response to the exact clip snapshot seen by the owner, range and
// consent choice. An old search or delayed response cannot load another cue.
export async function listenMoment(
  req: Request,
  projectId: string,
  proxyId: string,
) {
  try {
    local(req);
    if (req.method !== "GET")
      return new Response(null, { status: 405, headers: noStore });
    const url = new URL(req.url);
    const params = url.searchParams;
    const clipId = params.get("moment");
    const start = params.get("from") ?? "",
      end = params.get("to") ?? "";
    const frame = Number(start),
      outFrame = Number(end);
    const reviewed = params.get("reviewed");
    const still = params.get("still");
    const home = params.get("homeVoice");
    const years = params.get("yearReview");
    const run = params.get("recording");
    const wind = params.get("wind");
    const mastered = run !== null || wind !== null;
    if (
      basename(projectId) !== projectId ||
      projectId === "." ||
      projectId === ".." ||
      !/^\d{1,10}$/.test(start) ||
      !/^\d{1,10}$/.test(end) ||
      (reviewed !== null && reviewed !== "1") ||
      (still !== null && (still !== "1" || reviewed || outFrame !== frame + 1))
    )
      throw Error();
    function snapshot(p: Project) {
      if (
        p.id !== projectId ||
        p.catalog?.projectId !== projectId ||
        p.catalog.fps !== 30 ||
        !clipId ||
        Object.hasOwn(p.indexErrors ?? {}, clipId)
      )
        throw Error();
      const clip = p.catalog.clips.find(
        (c) => c.clipId === clipId && c.proxyId === proxyId,
      );
      if (
        !clip ||
        (years !== null &&
          (still ||
            reviewed ||
            mastered ||
            home !== null ||
            params.getAll("yearReview").length !== 1 ||
            !currentYearPassage(
              years,
              projectId,
              clipId,
              frame,
              outFrame,
              !!p.editingDigests?.[clipId],
            ))) ||
        (home !== null &&
          (still ||
            reviewed ||
            !currentVoicePassage(home, projectId, clipId, frame, outFrame))) ||
        !Number.isSafeInteger(clip.frames) ||
        frame >= outFrame ||
        outFrame > clip.frames
      )
        throw Error();
      let edl, finish;
      if (mastered) {
        if (
          still ||
          reviewed ||
          home !== null ||
          (wind !== "0" && wind !== "1") ||
          run !== p.run.id ||
          !canAuditionRecording(p) ||
          (p.run.status === "failed" && !matchesCurrentPublishedEdit(p)) ||
          frame !== 0 ||
          outFrame !== p.targetFrames ||
          params.getAll("wind").length !== 1 ||
          params.getAll("recording").length !== 1 ||
          params.has("score") ||
          params.has("listen") ||
          params.has("continuous")
        )
          throw Error();
        const story = p.stories?.find(
          (s) =>
            windOption(p, s) && s.soundExcerpt?.clipSnapshot === hash(clip),
        );
        const candidate = fieldMix(p);
        edl = candidate?.edl ?? story?.edl;
        finish = candidate ? candidate.finish : p.finish;
        if (
          !edl ||
          edl.durationFrames !== outFrame ||
          edl.catalogHash !== hash(p.catalog) ||
          !canReduceWind(p, edl.acts, finish, !!edl.keptMoment)
        )
          throw Error();
      }
      return {
        clip,
        edl,
        finish,
        selection: hash([url.pathname + url.search, hash(clip)]),
      };
    }
    const p = get(projectId);
    const { clip, selection, edl, finish } = snapshot(p);
    const range = still
      ? { inFrame: frame, outFrame }
      : previewRange(clip, frame, outFrame);
    if (
      selection !== req.headers.get("X-Heirloom-Selection") ||
      range.outFrame - range.inFrame > 18000 ||
      (!still && !reviewed && previewNeedsReview(clip, frame, outFrame))
    )
      throw Error();
    const proxy = mediaFile(p, proxyId);
    if (!proxy?.endsWith(".mp4") || !statSync(proxy).isFile()) throw Error();
    const audio =
      !still && clip.hasAudio && !clip.photo
        ? recordingAudio(p, clip.clipId, proxy)
        : undefined;
    const pin = years && p.editingDigests?.[clip.clipId];
    return await preparePassage(
      req,
      {
        audio,
        video: proxy,
        from: range.inFrame,
        to: range.outFrame,
        photo: clip.photo,
      },
      () => snapshot(get(projectId)).selection === selection,
      selection,
      edl
        ? async () => {
            const { auditionRecording } = await import("../media/recording");
            return auditionRecording(
              { ...p, finish },
              edl,
              wind === "1",
              req.signal,
            );
          }
        : undefined,
      pin ? () => verifiedTake(p, clip, pin, req.signal) : undefined,
    );
  } catch {
    return new Response(null, { status: 404, headers: noStore });
  }
}

// Resolve the score position for the current pending review on the server.
export async function listen(req: Request, projectId: string, proxyId: string) {
  try {
    local(req);
    if (req.method !== "GET")
      return new Response(null, { status: 405, headers: noStore });
    const p = get(projectId);
    const params = new URL(req.url).searchParams;
    if (
      basename(projectId) !== projectId ||
      projectId === "." ||
      projectId === ".." ||
      p.id !== projectId ||
      p.catalog?.projectId !== projectId ||
      p.catalog.fps !== 30 ||
      p.edl?.fps !== 30 ||
      p.proposal?.fps !== 30 ||
      p.proposal.catalogHash !== p.edl.catalogHash ||
      p.edl.catalogHash !== hash(p.catalog) ||
      !p.proposalId ||
      p.proposalId !== params.get("listen")
    )
      throw Error();
    const clip = p.catalog?.clips.find(
      (c) =>
        c.proxyId === proxyId &&
        c.clipId === params.get("clip") &&
        !c.photo &&
        c.hasAudio === true,
    );
    const from = params.get("from") ?? "",
      to = params.get("to") ?? "";
    const start = Number(from),
      end = Number(to);
    const score = params.get("score");
    if (
      !clip ||
      !Number.isSafeInteger(clip.frames) ||
      !/^\d{1,10}$/.test(from) ||
      !/^\d{1,10}$/.test(to) ||
      start >= end ||
      end > clip.frames ||
      end - start > 18000 ||
      (score !== null && score !== "saved" && score !== "proposal")
    )
      throw Error();
    const { indexTimeline } = await import("../../comparison");
    const { recordingLevelChanges } = await import("../../proposal-review");
    const passage = recordingLevelChanges(
      indexTimeline(p.edl.acts.flat()),
      indexTimeline(p.proposal.acts.flat()),
    ).find(
      (change) =>
        change.clipId === clip.clipId &&
        change.sourceInFrame === start &&
        change.sourceOutFrame === end,
    );
    if (!passage) throw Error();
    const proxy = mediaFile(p, proxyId);
    if (!proxy || !proxy.endsWith(".mp4") || !statSync(proxy).isFile())
      throw Error();
    let audio = proxy,
      first = start;
    if (score) {
      const version = score === "saved" ? p.edl : p.proposal;
      if (
        !p.grid ||
        !/^[a-f0-9]{64}\.(wav|mp3)$/.test(p.grid.musicHash) ||
        version.acts.flat()[passage[score].shot - 1].muteMusic ||
        passage[score].frame + end - start > version.durationFrames
      )
        throw Error();
      const track = mediaFile(p, p.grid.musicHash);
      if (!track) throw Error();
      audio = track;
      first = passage[score].frame;
    } else audio = recordingAudio(p, clip.clipId, proxy);
    if (!Number.isSafeInteger(first) || first < 0 || !statSync(audio).isFile())
      throw Error();
    return await preparePassage(
      req,
      {
        audio,
        video: score ? undefined : proxy,
        from: first,
        to: first + end - start,
        importedScoreEnd:
          score && !scoreFor(p.musicId) ? p.musicFrames : undefined,
      },
      () => get(projectId).proposalId === p.proposalId,
    );
  } catch {
    return new Response(null, { status: 404, headers: noStore });
  }
}

export async function stream(req: Request, projectId: string, id: string) {
  try {
    local(req);
    const p = get(projectId),
      params = new URL(req.url).searchParams;
    const marked = params.get("markedFilm");
    const clipNumber = Number(params.get("source"));
    if (
      marked !== null &&
      (params.size !== 2 ||
        !Number.isSafeInteger(clipNumber) ||
        clipNumber <= 0 ||
        !currentMarkedFilm(p, id, clipNumber, marked))
    )
      throw Error();
    const full = params.get("continuous");
    if (full !== null) {
      const clip = p.catalog?.clips.find(
        (c) => c.clipId === full && c.proxyId === id,
      );
      if (
        p.catalog?.projectId !== projectId ||
        !clip ||
        Object.hasOwn(p.indexErrors ?? {}, full) ||
        hash(clip) !== params.get("snapshot") ||
        (previewNeedsReview(clip, 0) && params.get("reviewed") !== "1")
      )
        throw Error();
    }
    const path = mediaFile(p, id);
    if (!path) throw Error();
    const approved = (project: Project) =>
      [
        project.output,
        ...(project.history ?? []),
        ...(project.archive?.films ?? []),
      ].find((f) => f?.id === id);
    const movie = approved(p);
    if (movie) {
      // Projects from before publication receipts retain local playback.
      // Pin this read only. Never grant an old file a durable approval.
      const same = unchangedFile(path);
      const digest = movie.receipt
        ? movie.receipt.final.sha256
        : await sha256(path, req.signal);
      const checked = await delivery(path, digest, req.signal);
      const current = get(projectId);
      if (
        marked !== null &&
        !currentMarkedFilm(current, id, clipNumber, marked)
      )
        throw Error();
      const now = approved(current);
      if (
        !now ||
        now.revision !== movie.revision ||
        now.receipt?.final.sha256 !== movie.receipt?.final.sha256
      )
        throw Error();
      same();
      return sendMedia(req, checked, noStore);
    }
    return sendMedia(req, path, full !== null ? noStore : {});
  } catch {
    return new Response(null, { status: 404, headers: noStore });
  }
}

export function sendMedia(
  req: Request,
  path: string,
  policy: Record<string, string> = {},
) {
  const size = statSync(path).size,
    requested = req.headers.get("range");
  const headers = new Headers({
    "X-Content-Type-Options": "nosniff",
    "Content-Type": path.endsWith(".vtt")
      ? "text/vtt; charset=utf-8"
      : path.endsWith(".srt")
        ? "application/x-subrip"
        : path.endsWith(".wav")
          ? "audio/wav"
          : path.endsWith(".mp3")
            ? "audio/mpeg"
            : path.endsWith(".mp4")
              ? "video/mp4"
              : "image/jpeg",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=86400",
    "Cross-Origin-Resource-Policy": "same-origin",
    ...policy,
  });
  const bytes = range(requested ?? undefined, size);
  if (!bytes) {
    headers.set("Content-Range", "bytes */" + size);
    return new Response(null, { status: 416, headers });
  }
  const { start, end } = bytes;
  if (requested !== null)
    headers.set("Content-Range", "bytes " + start + "-" + end + "/" + size);
  headers.set("Content-Length", String(end - start + 1));
  return new Response(
    req.method === "HEAD"
      ? null
      : (Readable.toWeb(
          createReadStream(path, { start, end }),
        ) as ReadableStream),
    { headers, status: requested !== null ? 206 : 200 },
  );
}

// The monitor can show another still from the same album. Only the current
// reviewed audio interval is eligible and no neighbouring footage is served.
export async function listenClosing(
  req: Request,
  projectId: string,
  proxyId: string,
) {
  try {
    local(req);
    if (req.method !== "GET") throw Error();
    const url = new URL(req.url);
    const { closingChoice } = await import("../editorial/closing");
    const { carried, checkCarriedSound, closingIdentity } =
      await import("../../closing-sound");
    const { closingPassage } = await import("../media/closing-passage");
    const read = () => {
      const p = get(projectId);
      if (
        p.id !== projectId ||
        !p.edl ||
        !p.catalog ||
        p.catalog.projectId !== p.id ||
        p.revision !== p.edl.revision ||
        hash(p.catalog) !== p.edl.catalogHash ||
        p.run.status !== "succeeded"
      )
        throw Error();
      const photo = p.catalog.clips.findIndex(
        (c) => c.photo && !c.hasAudio && c.proxyId === proxyId,
      );
      if (photo < 0) throw Error();
      const cuts = p.edl.acts.flat();
      checkCarriedSound(p, p.edl);
      checkCarriedSound(p, p.proposal);
      // A restored revision may have a different recording than the open
      // film. Use it only on its own side while this exact proposal is pending.
      const history = url.searchParams.get("restoring");
      let staged;
      if (history !== null) {
        if (
          !history ||
          history !== p.proposalId ||
          p.proposalSource !== "history" ||
          !p.proposal
        )
          throw Error();
        staged = p.proposal.acts.flat().at(-1);
        if (
          !staged?.closingSound ||
          staged.clipId !== p.catalog.clips[photo].clipId
        )
          throw Error();
      }
      const saved = staged?.closingSound ?? carried(cuts);
      const choice = saved ? undefined : closingChoice(p);
      const sound = saved ?? choice!.sound;
      if (
        sound.clipId !== url.searchParams.get("closing") ||
        String(sound.inFrame) !== url.searchParams.get("from") ||
        String(sound.outFrame) !== url.searchParams.get("to")
      )
        throw Error();
      const recording = p.catalog.clips.findIndex(
        (c) => c.clipId === sound.clipId,
      );
      const selection = hash([
        url.pathname + url.search,
        hash(
          JSON.parse(
            closingIdentity(
              p,
              p.catalog.clips[photo].clipId,
              sound,
              choice?.token,
            ),
          ),
        ),
      ]);
      if (selection !== req.headers.get("X-Heirloom-Selection")) throw Error();
      return { selection, p, sound, recording, photo };
    };
    const { p, sound, recording, photo, selection } = read();
    return await preparePassage(
      req,
      { video: proxyId, from: sound.inFrame, to: sound.outFrame },
      () => read().selection === selection,
      selection,
      () =>
        closingPassage(
          p,
          photo,
          recording,
          sound.inFrame,
          sound.outFrame,
          req.signal,
        ),
    );
  } catch {
    return new Response(null, { status: 404, headers: noStore });
  }
}
