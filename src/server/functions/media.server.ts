import { createReadStream, statSync } from "node:fs";
import { Readable } from "node:stream";
import { mediaFile, get } from "../jobs/db";
import { range } from "../../tv/stream";
import { local } from "./local.server";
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
