import { execute } from "../media/process";

export const bloodshotVersion = "0.1.1";
export const bloodshotBin = () => process.env.BLOODSHOT_PATH || "bloodshot";

// Keep the web check short. The worker checks again on each real attempt.
export async function checkBloodshot(signal?: AbortSignal) {
  if (process.env.BLOODSHOT_ENABLED !== "true") return "Bloodshot desactivado.";
  const timeout = AbortSignal.timeout(4000);
  try {
    const result = await execute(
      bloodshotBin(),
      ["--version"],
      signal ? AbortSignal.any([signal, timeout]) : timeout,
    );
    if ((result.out || result.err).trim() !== "bloodshot " + bloodshotVersion)
      return "Se requiere Bloodshot " + bloodshotVersion + ".";
  } catch {
    signal?.throwIfAborted();
    return "Bloodshot no disponible. Revisa el ejecutable y sus bibliotecas.";
  }
}

let cached:
  | { key: string; until: number; result: ReturnType<typeof checkBloodshot> }
  | undefined;
export function bloodshotAvailability() {
  const key = JSON.stringify([process.env.BLOODSHOT_ENABLED, bloodshotBin()]);
  if (!cached || cached.key !== key || cached.until <= Date.now())
    cached = { key, until: Date.now() + 15000, result: checkBloodshot() };
  return cached.result;
}
