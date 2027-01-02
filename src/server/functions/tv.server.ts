import { fork, spawn } from "node:child_process";
import { devNull } from "node:os";
import { activeManager, type Manager } from "../../tv/ports";
import { get, imports, mediaFile, root } from "../jobs/db";
import { delivery } from "../media/delivery";
import { local } from "./local.server";

type Selection = {
  projectId: string;
  artifactId: string;
  revision: number;
  seconds: number;
};

export async function verifiedFilm(
  data: Selection,
  signal = new AbortController().signal,
) {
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
  if (!file) throw Error("Comprueba la exportación.");
  const ready = await delivery(file, output.receipt.final.sha256, signal);
  const current = get(data.projectId);
  if (
    current.revision !== data.revision ||
    current.output?.id !== data.artifactId
  )
    throw Error("La versión cambió.");
  return ready;
}
export async function present(request: Request, data: Selection) {
  local(request);
  try {
    const file = await verifiedFilm(data, request.signal);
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

// The launcher resolves the library independently of the versioned code
// directory. Use those same real roots, even when starting from a checkout.
// Do not inherit credentials, dotenv settings or a standalone LAN listener.
export function tvEnvironment() {
  const { PATH, TMPDIR, FFMPEG_PATH, FFPROBE_PATH, TV_PORT, TV_OWNER_PORT } =
    process.env;
  return {
    PATH,
    TMPDIR,
    FFMPEG_PATH,
    FFPROBE_PATH,
    TV_PORT,
    TV_OWNER_PORT,
    TV_LAN_IPV4: "",
    DOTENV_CONFIG_PATH: devNull,
    WORKSPACE_ROOT: root,
    IMPORT_ROOT: imports,
  };
}

async function launch(): Promise<Manager> {
  const current = await activeManager(root);
  if (current.state !== "off") return current;

  const tv = fork("scripts/tv.ts", ["--studio"], {
    execArgv: ["--import", "tsx"],
    env: tvEnvironment(),
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  const started = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 30_000);
    function finish(ready: boolean) {
      clearTimeout(timer);
      resolve(ready);
    }
    tv.once("message", (message) => finish(message === "ready"));
    tv.once("error", () => finish(false));
    tv.once("exit", () => finish(false));
  });
  if (started) {
    const status = await activeManager(root);
    if (status.state === "ready") {
      // Let Studio exit naturally. The TV child closes its listeners on EOF.
      tv.unref();
      tv.channel?.unref();
      return status;
    }
  }
  tv.kill();
  return { state: "failed" };
}

let startup: Promise<Manager> | undefined;

export function checkManager(request: Request) {
  local(request);
  return startup ?? activeManager(root);
}

export function activateManager(request: Request) {
  local(request);
  if (request.method !== "POST" || !request.headers.get("origin"))
    throw Error("Se requiere una acción en el estudio local.");
  return (startup ??= launch().finally(() => {
    startup = undefined;
  }));
}
