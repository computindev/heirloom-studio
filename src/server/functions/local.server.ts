import { googleStatus } from "../google/credentials";
import { whisperSetup } from "../media/transcribe";
import { getRequest } from "@tanstack/react-start/server";
import { Effect } from "effect";
import { bloodshotAvailability } from "../render/runtime";
import { command, projects, sources } from "../jobs/db";
export function local(request: Request) {
  const host = request.headers.get("host") || new URL(request.url).host;
  const origin = request.headers.get("origin");
  if (
    !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ||
    (origin && origin !== "http://" + host) ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    throw Error("Solo acceso local");
}
export function photosRedirect(req: Request) {
  const host = req.headers.get("host") || new URL(req.url).host;
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return "";
  return "http://" + host + "/api/google-photos";
}
export async function list() {
  local(getRequest());
  const bloodshotIssue = await bloodshotAvailability();
  return {
    whisper: !!whisperSetup(),
    macScreen: process.platform === "darwin",
    bloodshotIssue: bloodshotIssue ?? null,
    google: googleStatus(photosRedirect(getRequest())),
    bloodshot: !bloodshotIssue,
    projects: projects(),
    ...sources(),
  };
}
export async function submit(raw: unknown) {
  local(getRequest());
  try {
    return {
      ok: true as const,
      ...(await Effect.runPromise(Effect.sync(() => command(raw)))),
    };
  } catch (e) {
    const reason =
      e instanceof Error && "reason" in e
        ? String(e.reason)
        : e instanceof Error
          ? e.message
          : "";
    return {
      ok: false as const,
      error:
        reason.length && reason.length < 150 && !reason.includes("/")
          ? reason
          : "Orden no válida. Revisa los campos.",
    };
  }
}
