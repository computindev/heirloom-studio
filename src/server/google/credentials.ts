import "dotenv/config";
import { createRequire } from "node:module";
import type { GoogleSource, GoogleStatus } from "../../schemas/google";

export type PhotosClient = {
  kind: "web" | "installed";
  clientId: string;
  secret: string;
  redirects?: string[];
};

export class SetupError extends Error {}
const clean = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const loopback =
  /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/api\/google-photos$/;

// Whitelist fields from Cloud Console. Neither OAuth endpoints nor filesystem
// locations are taken from a client file.
export function oauthClient(raw: string): PhotosClient {
  const invalid = new SetupError(
    "Elige el JSON de un cliente OAuth de escritorio o web de Google Cloud. No sirve una cuenta de servicio.",
  );
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch {
    throw invalid;
  }
  if (!!doc?.installed === !!doc?.web) throw invalid;
  const kind = doc.installed ? "installed" : "web";
  const entry = doc[kind];
  const clientId = clean(entry.client_id);
  const secret = clean(entry.client_secret);
  if (secret.includes("*"))
    throw new SetupError(
      "El cliente OAuth tiene el secreto oculto. Elige el JSON original descargado al crear el cliente.",
    );
  if (
    !/^[a-z\d-]+\.apps\.googleusercontent\.com$/i.test(clientId) ||
    (kind === "web" && !secret) ||
    /\s/.test(secret)
  )
    throw invalid;
  if (kind === "installed") return { kind, clientId, secret };
  const redirects = Array.isArray(entry.redirect_uris)
    ? entry.redirect_uris.filter(
        (x: unknown) => typeof x === "string" && loopback.test(x),
      )
    : [];
  if (!redirects.length)
    throw new SetupError(
      "Falta la URL local de retorno en el cliente web. Regístrala en Google Cloud y vuelve a descargar el JSON.",
    );
  return { kind, clientId, secret, redirects };
}

export function parseGeminiKey(input: string) {
  const key = input.trim();
  if (
    !/^[a-zA-Z0-9_.-]{20,512}$/.test(key) ||
    key.endsWith(".apps.googleusercontent.com") ||
    key.startsWith("GOCSPX-") ||
    key.startsWith("sk-")
  )
    throw new SetupError(
      "Pega solo la clave de Gemini API creada en Google AI Studio.",
    );
  return key;
}

// Keep macOS Keychain out of normal tests, CI, and other platforms. Both Vite
// and the independent worker read the same entries, including after rotation.
export function macKeychain() {
  return (
    process.platform === "darwin" &&
    !process.env.CI &&
    !process.env.HS_TEST_ENV &&
    (!process.env.VITEST || process.env.HS_ALLOW_LIVE_GEMINI === "true")
  );
}
type Entry = Pick<
  import("@napi-rs/keyring").Entry,
  "getPassword" | "setPassword" | "deletePassword"
>;
export type Service = "photos" | "gemini" | "agent-gemini" | "agent-openai";
export type Vault = (service: Service) => Entry;
export const keychain: Vault = (service) => {
  if (!macKeychain())
    throw new SetupError("El Llavero solo está disponible en tu Mac.");
  const { Entry } = createRequire(import.meta.url)(
    "@napi-rs/keyring",
  ) as typeof import("@napi-rs/keyring");
  return new Entry("dev.computin.heirloomstudio.google", service);
};

type Setting<T> = { source: GoogleSource; value?: T };
const currentVault = () => (macKeychain() ? keychain : undefined);
function saved<T>(
  vault: Vault | undefined,
  service: Service,
  parse: (raw: string) => T,
): Setting<T> {
  if (vault) {
    try {
      const data = vault(service).getPassword();
      if (data) return { source: "keychain", value: parse(data) };
    } catch {
      return { source: "locked" };
    }
  }
  return { source: "missing" };
}

// Never mix a client ID from one source with a secret from another.
export function photosSetting(vault = currentVault()): Setting<PhotosClient> {
  const clientId = clean(process.env.GOOGLE_PHOTOS_CLIENT_ID);
  const secret = clean(process.env.GOOGLE_PHOTOS_CLIENT_SECRET);
  const kind = clean(process.env.GOOGLE_PHOTOS_CLIENT_TYPE) || "web";
  if (clientId || secret)
    return clientId && (kind === "installed" || (kind === "web" && secret))
      ? { source: "environment", value: { kind, clientId, secret } }
      : { source: "incomplete" };
  return saved(vault, "photos", oauthClient);
}
export function geminiSetting(vault = currentVault()): Setting<string> {
  const value =
    clean(process.env.GOOGLE_GENERATIVE_AI_API_KEY) ||
    clean(process.env.GEMINI_API_KEY);
  if (value) return { source: "environment", value };
  return saved(vault, "gemini", parseGeminiKey);
}

export function parseAgentKey(input: string, provider: "openai" | "gemini") {
  if (provider === "gemini") return parseGeminiKey(input);
  const value = input.trim();
  if (!/^sk-[a-zA-Z0-9_.-]{16,508}$/.test(value))
    throw new SetupError(
      "Pega solo la clave de API de OpenAI para el asistente.",
    );
  return value;
}

export function agentSetting(
  provider: "openai" | "gemini",
  vault = currentVault(),
): Setting<string> {
  const value = clean(
    provider === "openai"
      ? process.env.HEIRLOOM_AGENT_OPENAI_API_KEY
      : process.env.HEIRLOOM_AGENT_GEMINI_API_KEY,
  );
  return value
    ? { source: "environment", value }
    : saved(
        vault,
        provider === "openai" ? "agent-openai" : "agent-gemini",
        (raw) => parseAgentKey(raw, provider),
      );
}

// These two retired endpoints already redirect to the replacements below.
// Resolve the old .env defaults in both processes without touching the file
// or changing any other explicitly selected model (including 2.5 Flash-Lite).
const replacements = new Map([
  ["gemini-2.5-flash", "gemini-3.5-flash-lite"],
  ["gemini-2.5-pro", "gemini-3.8-flash"],
]);
export function geminiModels() {
  const select = (value: string | undefined, fallback: string) => {
    const id = clean(value) || fallback;
    return replacements.get(id) ?? id;
  };
  const vision = select(process.env.VISION_MODEL, "gemini-3.5-flash-lite");
  return {
    vision,
    audio: select(process.env.TRANSCRIPTION_MODEL, vision),
    director: select(process.env.DIRECTOR_MODEL, "gemini-3.8-flash"),
  };
}
export function googleStatus(
  redirect: string,
  vault = currentVault(),
): GoogleStatus {
  const photos = photosSetting(vault);
  return {
    mac: !!vault,
    photos: photos.source,
    kind: photos.value?.kind,
    redirect,
    gemini: geminiSetting(vault).source,
    models: geminiModels(),
    migratedModels: [
      process.env.VISION_MODEL,
      process.env.TRANSCRIPTION_MODEL,
      process.env.DIRECTOR_MODEL,
    ].some((value) => replacements.has(clean(value))),
  };
}
