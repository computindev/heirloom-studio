export type GoogleSource =
  "missing" | "keychain" | "environment" | "locked" | "incomplete";

export type GoogleStatus = {
  mac: boolean;
  photos: GoogleSource;
  kind?: "web" | "installed";
  redirect?: string;
  gemini: GoogleSource;
  models: { vision: string; audio: string; director: string };
  migratedModels?: boolean;
};
export type GoogleAction =
  | "setPhotos"
  | "setGemini"
  | "removePhotos"
  | "removeGemini"
  | "testGemini"
  | "setAgentGoogle"
  | "removeAgentGoogle"
  | "setAgentOpenAI"
  | "removeAgentOpenAI";

export const configured = (source: GoogleSource) =>
  source === "keychain" || source === "environment";
