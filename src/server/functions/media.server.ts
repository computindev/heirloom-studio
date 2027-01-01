import { createReadStream, existsSync, statSync } from "node:fs";
import { Readable } from "node:stream";
import { basename } from "node:path";
import { artifact, inside, mediaFile, get } from "../jobs/db";
import { hash } from "../editorial/bounds";
import { scoreFor } from "../../scores";
import { range } from "../../tv/stream";
import { local } from "./local.server";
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

// A listening request names an interval from the current pending review.
// Resolve the score's movie time on the server too: it can move between sides.
const noStore = { "Cache-Control": "private, no-store" };
let preparing = 0;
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
    } else if (/^[a-f0-9]{64}$/.test(clip.clipId)) {
      const wav = artifact(p, clip.clipId + ".wav");
      if (existsSync(wav)) audio = inside(artifact(p, ""), wav);
    }
    if (!Number.isSafeInteger(first) || first < 0 || !statSync(audio).isFile())
      throw Error();
    if (preparing >= 4)
      return new Response(null, { status: 429, headers: noStore });
    preparing++;
    try {
      const { renderPassage } = await import("../media/passage");
      const bytes = await renderPassage(
        audio,
        score ? undefined : proxy,
        first,
        first + end - start,
        req.signal,
        score && !scoreFor(p.musicId) ? p.musicFrames : undefined,
      );
      if (get(projectId).proposalId !== p.proposalId) throw Error();
      return new Response(new Uint8Array(bytes), {
        headers: {
          "Content-Type": score ? "audio/mp4" : "video/mp4",
          ...noStore,
          "X-Heirloom-Passage": "1",
          "Cross-Origin-Resource-Policy": "same-origin",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } finally {
      preparing--;
    }
  } catch {
    return new Response(null, { status: 404, headers: noStore });
  }
}

export function stream(req: Request, projectId: string, id: string) {
  try {
    local(req);
    const path = mediaFile(get(projectId), id);
    if (!path) throw Error();
    return sendMedia(req, path);
  } catch {
    return new Response(null, { status: 404 });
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
