import { delivery } from "../media/delivery";
import { local } from "./local.server";
import { root } from "../jobs/db";
import { resolveChapter } from "../chapters";
import { sendMedia } from "./media.server";

export async function chapterStream(
  request: Request,
  projectId: string,
  position: string,
) {
  const headers = {
    "Cache-Control": "private, no-store",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "no-referrer",
  };
  try {
    local(request);
    const params = new URL(request.url).searchParams;
    const pending = params.getAll("propuesta");
    if (
      !/^(0|[1-9]\d*)$/.test(position) ||
      params.size !== pending.length ||
      pending.length > 1 ||
      (pending.length && !/^[a-f\d]{64}$/.test(pending[0]))
    )
      throw Error();
    const path = await resolveChapter(
      root,
      projectId,
      Number(position),
      pending[0],
      (file, sha) => delivery(file, sha, request.signal),
    );
    return sendMedia(request, path, headers);
  } catch {
    return new Response(null, { status: 404, headers });
  }
}
