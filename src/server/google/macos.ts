import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { promisify } from "node:util";
import type { GoogleAction } from "../../schemas/google";
import {
  agentSetting,
  parseAgentKey,
  geminiSetting,
  keychain,
  oauthClient,
  parseGeminiKey,
  photosSetting,
  SetupError,
  type Vault,
} from "./credentials";

type EditAction = Exclude<GoogleAction, "testGemini">;

const dialogs = {
  setAgentGoogle:
    'return text returned of (display dialog "Pega la clave de Gemini para el chat. Se guarda separada de la clave de análisis." default answer "" with hidden answer buttons {"Cancelar", "Guardar"} default button "Guardar" cancel button "Cancelar" with title "Heirloom Studio · Chat con Gemini")',
  setAgentOpenAI:
    'return text returned of (display dialog "Pega la clave de API de OpenAI para el chat. Se guardará en el Llavero de este Mac." default answer "" with hidden answer buttons {"Cancelar", "Guardar"} default button "Guardar" cancel button "Cancelar" with title "Heirloom Studio · Chat con OpenAI")',
  removeAgentGoogle:
    'display dialog "¿Quitar la clave de Gemini del chat? La del análisis se conserva." buttons {"Cancelar", "Quitar"} default button "Cancelar" cancel button "Cancelar" with title "Heirloom Studio"\nreturn "ok"',
  removeAgentOpenAI:
    'display dialog "¿Quitar la clave de OpenAI del chat en este Mac?" buttons {"Cancelar", "Quitar"} default button "Cancelar" cancel button "Cancelar" with title "Heirloom Studio"\nreturn "ok"',
  setPhotos:
    'return POSIX path of (choose file with prompt "Heirloom Studio · Elige el JSON de Google Cloud para Fotos. Se guardará en el Llavero." of type {"public.json", "json"})',
  setGemini:
    'return text returned of (display dialog "Pega tu clave de Google AI Studio. Se guardará en el Llavero de este Mac." default answer "" with hidden answer buttons {"Cancelar", "Guardar"} default button "Guardar" cancel button "Cancelar" with title "Heirloom Studio · Gemini")',
  removePhotos:
    'display dialog "¿Quitar el cliente de Google Fotos del Llavero? Las copias locales se conservarán." buttons {"Cancelar", "Quitar"} default button "Cancelar" cancel button "Cancelar" with title "Heirloom Studio"\nreturn "ok"',
  removeGemini:
    'display dialog "¿Quitar la clave de Gemini del Llavero? Esto no revoca la clave en Google." buttons {"Cancelar", "Quitar"} default button "Cancelar" cancel button "Cancelar" with title "Heirloom Studio"\nreturn "ok"',
};
export const scriptFor = (action: EditAction) =>
  "activate\ntry\n" +
  dialogs[action] +
  '\non error number -128\nreturn ""\nend try';

// Only a fixed action crosses the web boundary. No file path or secret from
// the browser, arguments, shell, clipboard API, or a temporary file.
async function prompt(action: EditAction) {
  let answer;
  try {
    const { stdout } = await promisify(execFile)(
      "/usr/bin/osascript",
      ["-e", scriptFor(action)],
      { timeout: 180000, maxBuffer: 8192 },
    );
    answer = stdout.replace(/\r?\n$/, "");
  } catch {
    throw new SetupError(
      "No se pudo abrir el diálogo de macOS. Vuelve a intentarlo desde tu Mac.",
    );
  }
  if (!answer || action !== "setPhotos") return answer;
  try {
    const info = await stat(answer);
    if (info.isFile() && info.size > 0 && info.size <= 32768)
      return await readFile(answer, "utf8");
  } catch {
    /* A dialog error must not include a path or the file contents. */
  }
  throw new SetupError(
    "No se pudo leer el JSON. Elige el archivo descargado de Google Cloud.",
  );
}

export async function editGoogle(
  action: EditAction,
  redirect: string,
  vault: Vault = keychain,
  ask = prompt,
) {
  const photos = action === "setPhotos" || action === "removePhotos";
  const agent = action.endsWith("AgentOpenAI")
    ? "openai"
    : action.endsWith("AgentGoogle")
      ? "gemini"
      : undefined;
  const service =
    agent === "gemini"
      ? "agent-gemini"
      : agent === "openai"
        ? "agent-openai"
        : photos
          ? "photos"
          : "gemini";
  const { source } = agent
    ? agentSetting(agent, vault)
    : photos
      ? photosSetting(vault)
      : geminiSetting(vault);
  if (source === "environment" || source === "incomplete")
    throw new SetupError(
      "Esta conexión se configura en el entorno. Quita sus variables y reinicia para usar el Llavero.",
    );
  const answer = await ask(action);
  if (!answer)
    return "Operación cancelada. Se conserva la configuración anterior.";
  if (action.startsWith("remove")) {
    if (answer !== "ok") throw new SetupError("Operación cancelada.");
    vault(service).deletePassword();
    return "Se quitó del Llavero de este Mac.";
  }
  if (agent) {
    vault(service).setPassword(parseAgentKey(answer, agent));
    return "Clave del asistente guardada en este Mac. Elige el proveedor en el chat del proyecto.";
  }
  let data;
  if (photos) {
    const client = oauthClient(answer);
    if (client.redirects && !client.redirects.includes(redirect))
      throw new SetupError(
        "Registra " +
          redirect +
          " en tu cliente web y descarga de nuevo el JSON.",
      );
    data = JSON.stringify({
      [client.kind]: {
        client_id: client.clientId,
        client_secret: client.secret,
        redirect_uris: client.redirects,
      },
    });
  } else {
    data = parseGeminiKey(answer);
  }
  vault(service).setPassword(data);
  return photos
    ? "Cliente guardado. Para autorizar una selección abre Google Fotos desde Nuevo proyecto."
    : "Clave guardada. Prueba Gemini antes de crear tu montaje.";
}
