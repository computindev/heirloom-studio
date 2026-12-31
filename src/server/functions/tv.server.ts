import { spawn } from "node:child_process";
import { get, mediaFile } from "../jobs/db";
import { fingerprint } from "../media/ingest";
import { local } from "./local.server";

type Selection = {
  projectId: string;
  artifactId: string;
  revision: number;
  seconds: number;
};

export async function verifiedFilm(data: Selection) {
  const p = get(data.projectId),
    output = p.output;
  if (
    !output?.receipt?.final.passed ||
    output.id !== data.artifactId ||
    output.revision !== data.revision ||
    p.revision !== output.revision ||
    !Number.isFinite(data.seconds) ||
    data.seconds < 0 ||
    data.seconds > output.frames / 30
  )
    throw Error("Versión no disponible.");
  const file = mediaFile(p, output.id);
  if (!file || (await fingerprint(file)) !== output.receipt.final.sha256)
    throw Error("Comprueba la exportación.");
  const current = get(data.projectId);
  if (
    current.revision !== data.revision ||
    current.output?.id !== data.artifactId
  )
    throw Error("La versión cambió.");
  return file;
}
export async function present(request: Request, data: Selection) {
  local(request);
  try {
    const file = await verifiedFilm(data);
    if (process.platform !== "darwin") return "browser" as const;
    const helper = process.env.HEIRLOOM_TV_PLAYER;
    const app = helper || "/usr/bin/open";
    const args = helper
      ? [file, String(data.seconds)]
      : ["-a", "QuickTime Player", file];
    await new Promise<void>((resolve, reject) => {
      const child = spawn(app, args, { stdio: "ignore", detached: true });
      child.once("error", reject);
      if (helper)
        child.once("spawn", () => {
          child.unref();
          resolve();
        });
      else child.once("exit", (code) => (code === 0 ? resolve() : reject()));
    });
    return helper ? ("airplay" as const) : ("quicktime" as const);
  } catch {
    return "unavailable" as const;
  }
}
