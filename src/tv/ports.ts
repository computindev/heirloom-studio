import { createHash } from "node:crypto";
import { statSync } from "node:fs";

export function port(value: string | undefined, fallback: number) {
  const n = value === undefined ? fallback : Number(value);
  if (!Number.isSafeInteger(n) || n < 1024 || n > 65535) throw Error();
  return n;
}

export function ownerAddress(value = process.env.TV_OWNER_PORT) {
  return "http://127.0.0.1:" + port(value, 3220);
}

export type Manager =
  { state: "ready"; address: string } | { state: "off" | "blocked" | "failed" };

// Both processes have already resolved the workspace to its real path.
// Identify the local directory even if a backup has the same films, database
// and permissions. Never put a path or a stable library ID on the wire.
export function libraryProof(root: string, session: string) {
  const { dev, ino } = statSync(root, { bigint: true });
  return createHash("sha256")
    .update([session, dev, ino, root].join("\0"))
    .digest("hex");
}

export const studioPath = (session: string) => "/studio/" + session + "/";

// Only an unused loopback port permits a new launch. Never follow a redirect
// or send the workspace, export selection or browser credentials to a probe.
export async function activeManager(
  root: string,
  value = process.env.TV_OWNER_PORT,
): Promise<Manager> {
  try {
    const address = ownerAddress(value);
    const response = await fetch(address, {
      method: "HEAD",
      redirect: "error",
      signal: AbortSignal.timeout(1500),
    });
    const session = response.headers.get("X-Heirloom-Session");
    if (
      response.status === 204 &&
      response.headers.get("X-Heirloom-TV") === "owner" &&
      session &&
      /^[a-f0-9]{64}$/.test(session) &&
      response.headers.get("X-Heirloom-Library") === libraryProof(root, session)
    )
      return { state: "ready", address: address + studioPath(session) };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.cause as NodeJS.ErrnoException)?.code === "ECONNREFUSED"
    )
      return { state: "off" };
  }
  return { state: "blocked" };
}
