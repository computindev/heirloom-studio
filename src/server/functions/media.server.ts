import { createReadStream, statSync } from "node:fs";
import { Readable } from "node:stream";
import { mediaFile, get } from "../jobs/db";
import { local } from "./local.server";
export function stream(req: Request, projectId: string, id: string) {
  try {
    local(req);
    const path = mediaFile(get(projectId), id);
    if (!path) throw Error();
    const size = statSync(path).size,
      range = req.headers.get("range");
    const headers = new Headers({
      "X-Content-Type-Options": "nosniff",
      "Content-Type": id.endsWith(".vtt")
        ? "text/vtt; charset=utf-8"
        : id.endsWith(".srt")
          ? "application/x-subrip"
          : id.endsWith(".wav")
            ? "audio/wav"
            : id.endsWith(".mp3")
              ? "audio/mpeg"
              : id.endsWith(".mp4")
                ? "video/mp4"
                : "image/jpeg",
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=86400",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    let start = 0,
      end = size - 1;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m) {
        start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
        if (m[1] && m[2]) end = Math.min(end, Number(m[2]));
      }
      if (!m || start > end || start >= size)
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": "bytes */" + size },
        });
      headers.set("Content-Range", "bytes " + start + "-" + end + "/" + size);
    }
    headers.set("Content-Length", String(end - start + 1));
    return new Response(
      req.method === "HEAD"
        ? null
        : (Readable.toWeb(
            createReadStream(path, { start, end }),
          ) as ReadableStream),
      { headers, status: range ? 206 : 200 },
    );
  } catch {
    return new Response(null, { status: 404 });
  }
}
