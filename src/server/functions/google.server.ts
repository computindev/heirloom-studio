import type { GoogleAction } from "../../schemas/google";
import { macKeychain, SetupError } from "../google/credentials";
import { editGoogle } from "../google/macos";
import { local, photosRedirect } from "./local.server";

let active = false;

export async function manageGoogle(req: Request, action: GoogleAction) {
  local(req);
  if (req.method !== "POST" || !req.headers.get("origin"))
    throw Error("Se requiere una acción en el estudio local.");
  if (active)
    return { ok: false, message: "Hay otra operación de Google en curso." };
  active = true;
  try {
    if (action === "testGemini") {
      const { checkGemini } = await import("../google/check");
      return { ok: true, message: await checkGemini(req.signal) };
    }
    if (
      !macKeychain() ||
      ![
        "setPhotos",
        "setGemini",
        "removePhotos",
        "removeGemini",
        "setAgentGoogle",
        "setAgentOpenAI",
        "removeAgentGoogle",
        "removeAgentOpenAI",
      ].includes(action)
    )
      throw new SetupError("Configura las credenciales locales desde tu Mac.");
    return { ok: true, message: await editGoogle(action, photosRedirect(req)) };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof SetupError
          ? error.message
          : "No se pudo acceder al Llavero. Desbloquéalo y vuelve a intentarlo.",
    };
  } finally {
    active = false;
  }
}
