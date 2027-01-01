import { createReadStream, statSync } from "node:fs";
import { Readable } from "node:stream";
import { artifact, inside, mediaFile, get } from "../jobs/db";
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
