import type { Project } from "../schemas/commands";
import type { Sequence } from "../arrange";
import type { PlaceHistoryStep } from "./place-history";

export const operations = [
  "status",
  "review",
  "title",
  "credit",
  "color",
  "transition",
  "duck",
  "gain",
  "shotGain",
  "reduceWind",
  "scene",
  "intimate",
  "grandparents",
  "ending",
  "quietReturn",
  "musicBridge",
  "photos",
  "cutaway",
  "replacePhoto",
  "move",
  "shorten",
  "deduplicate",
  "shorterFilm",
  "hold",
  "passage",
  "slip",
  "roll",
  "arrange",
  "alternate",
  "fix",
] as const;
export type Operation = (typeof operations)[number];
export const providers = ["local", "gemini", "openai"] as const;
export type Provider = (typeof providers)[number];
export const agentModels = {
  local: "En este equipo",
  gemini: "gemini-3.5-flash-lite",
  openai: "gpt-6.1-terra",
} as const;
export type Action = {
  op: Operation;
  shot: number;
  amount: number;
  text: string;
};
export type Plan = { reply: string; actions: Action[] };
export type Look = NonNullable<Project["finish"]>;
export const plainLook: Look = {
  title: "",
  credit: "",
  color: "natural",
  dissolve: false,
};
export type Candidate = {
  expectedEditHash?: string;
  acts: Sequence;
  finish: Look;
  uncovered?: readonly Pick<
    Sequence[number][number],
    "clipId" | "inFrame" | "outFrame"
  >[];
};
export type Turn = {
  projectId: string;
  expectedRevision: number;
  expectedCatalogHash: string;
  provider: Provider;
  message: string;
  shot: number;
  previous?: Candidate;
  // Only text that was sent to this same provider in this session.
  context: string[];
  remote: boolean;
  useAnalysisKey: boolean;
};
export type AssistantReply = {
  answer: string;
  changes: string[];
  nextStep?: PlaceHistoryStep;
  candidate?: Candidate;
  restoredSaved?: true;
  hasUnconfirmedRequests?: boolean;
  tokens?: number;
  error?: boolean;
};
