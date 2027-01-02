import type { WorkspaceShortfall } from "../workspace-space";
import type { PhotoDetail } from "../voice-note";
import { familyLimit } from "../family-contribution";
import { Schema as S } from "effect";
import {
  Draft,
  KeptMoment,
  type BeatGrid,
  type Catalog,
  type Edl,
  type QaReport,
} from "./contracts";
const Id = S.NonEmptyString.check(S.isMaxLength(100));
const base = { projectId: Id, commandId: Id, expectedRevision: S.Natural };
export const Finish = S.Struct({
  color: S.Literals(["natural", "sun", "silver"]),
  dissolve: S.Boolean,
  crossfade: S.optional(S.Boolean),
  softenAmbience: S.optional(S.Boolean),
  reduceWind: S.optionalKey(S.Literal(true)),
  largeCards: S.optional(S.Boolean),
  lowerTitle: S.optional(S.Boolean),
  quietEnding: S.optional(S.Boolean),
  // Earlier quiet endings retain their original release on replay.
  photoEnding: S.optional(S.Literal(true)),
  musicBridge: S.optional(S.Boolean),
  quietReturn: S.optional(S.Boolean),
  sourceReduction: S.optional(S.Literals([0, 6, 12, 18])),
  duckDb: S.optional(S.Int.check(S.isBetween({ minimum: 0, maximum: 24 }))),
  title: S.String.check(S.isMaxLength(44)),
  credit: S.String.check(S.isMaxLength(44)),
});
const restoreVersion = S.Struct({
  ...base,
  action: S.Literal("restoreVersion"),
  revision: S.Int.check(S.isGreaterThan(0)),
});
const propose = S.Struct({
  ...base,
  action: S.Literal("propose"),
  reviewAnswerFor: S.optionalKey(Id),
  draft: Draft,
  finish: S.optional(Finish),
  expectedCatalogHash: Id,
  expectedEditHash: S.optionalKey(Id),
});
export const ProposalCommand = S.Union([propose, restoreVersion]);
export const AgentCommand = S.Union([
  S.Struct({
    action: S.Literal("create"),
    protectVoices: S.optional(S.Boolean),
    discover: S.optional(S.Boolean),
    speechLanguage: S.optional(S.Literals(["es", "en"])),
    interpretDialogue: S.optional(S.Boolean),
    adaptScore: S.optional(S.Boolean),
    commandId: Id,
    mode: S.optional(S.Literals(["manual", "automatic", "fixture"])),
    consent: S.optional(S.Boolean),
    limitedUse: S.optional(S.Boolean),
    tempo: S.optional(
      S.Struct({
        bpm: S.Finite.check(S.isBetween({ minimum: 40, maximum: 240 })),
        first: S.Finite.check(S.isBetween({ minimum: 0, maximum: 600 })),
      }),
    ),
    finish: S.optional(Finish),
    style: S.optional(S.Literals(["classic", "intimate", "lively"])),
    photos: S.optional(S.Boolean),
    format: S.optional(S.Literals(["wide", "portrait", "uhd"])),
    name: Id,
    folderId: Id,
    familyCreditReview: S.optionalKey(
      S.Array(S.String.check(S.isPattern(/^[a-f0-9]{64}$/))).check(
        S.isBetweenLength(1, familyLimit),
      ),
    ),
    familySelection: S.optionalKey(
      S.Array(S.String.check(S.isPattern(/^[a-f0-9]{64}$/))).check(
        S.isBetweenLength(1, familyLimit),
      ),
    ),
    musicId: Id,
    targetFrames: S.Int.check(S.isBetween({ minimum: 45, maximum: 18000 })),
  }),
  restoreVersion,
  S.Struct({
    ...base,
    action: S.Literal("chooseStory"),
    reduceWind: S.optionalKey(S.Literal(true)),
    storyId: Id,
    photoChoices: S.optionalKey(
      S.Array(S.Struct({ cutId: Id, clipId: Id })).check(
        S.isBetweenLength(1, 1200),
      ),
    ),
    runId: Id,
  }),
  S.Struct({
    ...base,
    action: S.Literal("shorterTarget"),
    targetFrames: S.Int.check(S.isBetween({ minimum: 45, maximum: 18000 })),
  }),
  S.Struct({
    ...base,
    action: S.Literal("scene"),
    cutId: Id,
    instruction: S.NonEmptyString.check(S.isMaxLength(240)),
  }),
  S.Struct({ ...base, action: S.Literal("retryClip"), clipId: Id }),
  S.Struct({ ...base, action: S.Literal("music"), musicId: Id }),
  propose,
  S.Struct({
    ...base,
    action: S.Literal("save"),
    closingReview: S.optionalKey(S.String.check(S.isPattern(/^[0-9a-f]{64}$/))),
    expectedCatalogHash: S.optionalKey(Id),
    // A source-anchored answer can span several shots in the submitted draft.
    keepAnswer: S.optionalKey(KeptMoment),
    // One-based in the submitted draft. Omit both fields to retain the choice.
    keepShot: S.optionalKey(S.NullOr(S.Int.check(S.isGreaterThan(0)))),
    draft: Draft,
    finish: S.optional(Finish),
  }),
  S.Struct({
    ...base,
    action: S.Literal("edit"),
    cutId: Id,
    change: S.Union([
      S.Struct({
        op: S.Literal("shorten"),
        frames: S.Int.check(S.isGreaterThan(0)),
      }),
      S.Struct({ op: S.Literal("replace"), clipId: Id, start: S.Natural }),
      S.Struct({ op: S.Literal("audio"), keep: S.Boolean }),
    ]),
  }),
  S.Struct({
    ...base,
    action: S.Literals(["accept", "discard"]),
    proposalId: Id,
  }),
  S.Struct({
    ...base,
    action: S.Literals(["cancel", "retry", "reopenStories"]),
    runId: Id,
  }),
  S.Struct({
    ...base,
    engine: S.optional(S.Literals(["ffmpeg", "bloodshot"])),
    action: S.Literals([
      "render",
      "ingest",
      "index",
      "localAssembly",
      "direct",
      "qa",
    ]),
  }),
]);
export type AgentCommand = typeof AgentCommand.Type;
// These decisions belong to the project owner in Studio.
export const Command = S.Union([
  ...AgentCommand.members,
  S.Struct({
    ...base,
    action: S.Literal("accept"),
    proposalId: Id,
    expectedCatalogHash: Id,
    keepAnswer: KeptMoment,
  }),
  S.Struct({ ...base, action: S.Literal("finishHere"), runId: Id }),
]);
export type Command = typeof Command.Type;
export type Source = {
  id: string;
  label: string;
  fromGoogle?: boolean;
  familyLocal?: boolean;
};
export type Status =
  "queued" | "running" | "failed" | "cancelled" | "succeeded";
export type Run = {
  otherCutNotice?: "continuous" | "exhausted" | "repeated";
  operation?: string;
  retryClipId?: string;
  availableFrames?: number;
  space?: WorkspaceShortfall;
  completedClips?: number;
  totalClips?: number;
  fallback?: string;
  effective?: "ffmpeg" | "bloodshot";
  engineVersion?: string;
  backend?: string;
  id: string;
  status: Status;
  stage: string;
  progress: number;
  error?: string;
  elapsed?: number;
  started?: number;
  frameProgress?: { done: number; total: number };
  reuse?: boolean;
  pictureReuse?: boolean;
  stillHits?: number;
  stillCount?: number;
  renderKey?: string;
  attempt?: string;
  lease?: number;
};
type StoryExcerpt = {
  clipId: string;
  inFrame: number;
  outFrame: number;
  clipSnapshot: string;
};
export type StoryOption = {
  id: string;
  kind: "sequence" | "voice" | "ambience" | "photos" | "pulse" | "years";
  title: string;
  detail: string;
  edl: Edl;
  voiceExcerpt?: StoryExcerpt;
  soundExcerpt?: StoryExcerpt;
};
export type Project = {
  voiceNote?: {
    detail?: PhotoDetail & { sourceHash: string };
    photos: number;
    original?: string;
    cuts?: readonly number[];
  };
  familyLocal?: boolean;
  familyFiles?: readonly string[];
  discover?: boolean;
  speechLanguage?: "es" | "en";
  stories?: StoryOption[];
  firstStoryExport?: { runId: string; edlHash: string; options: StoryOption[] };
  chosenStory?: StoryOption["kind"];
  // Verified preview and microphone of the single, reviewed field take.
  fieldRecording?: string;
  fromGooglePhotos?: boolean;
  localAssembly?: boolean;
  localOnly?: true;
  protectVoices?: boolean;
  interpretDialogue?: boolean;
  adaptScore?: boolean;
  transcriptionWarnings?: number;
  finish?: typeof Finish.Type;
  style?: "classic" | "intimate" | "lively";
  photos?: boolean;
  format?: import("./formats").Format;
  history?: NonNullable<Project["output"]>[];
  archive?: {
    // Local provenance of a Studio recovery. Portable archives omit this field.
    sourceProjectHash?: string;
    originals: boolean;
    originalHashes?: string[];
    films: NonNullable<Project["output"]>[];
    captionFilms: string[];
    captionHashes?: Record<string, string>;
  };
  indexErrors?: Record<string, string>;
  editingDigests?: Record<string, string>;
  evidence?: Record<
    string,
    {
      vertical?: boolean;
      transfer?: string;
      encoder?: string;
      audioStream?: number;
      levels?: string;
      sampleFrames: readonly number[];
      sampling: string;
      audioOffsetSamples: number;
      provider: "fixture" | "google" | "local";
      promptVersion?: string;
      visionModel?: string;
      audioModel?: string;
      localTranscriptionIssue?: "unavailable" | "failed";
    }
  >;
  otherCuts?: { revision: number; seen: string[] };
  proposalChanges?: Project["changes"];
  proposal?: Edl;
  proposalId?: string;
  proposalEditHash?: string;
  proposalSource?: "scene" | "director" | "agent" | "history";
  proposalFinish?: typeof Finish.Type;
  proposalFromRevision?: number;
  proposalReviewAnswerFor?: string;
  engine?: "bloodshot" | "ffmpeg";
  mode?: "manual" | "automatic" | "fixture";
  consent?: boolean;
  limitedUse?: boolean;
  tempo?: { bpm: number; first: number };
  grid?: typeof BeatGrid.Type;
  changes?: {
    cutId: string;
    requested: number;
    actual: number;
    reason?: string;
  }[];
  usage?: {
    stage?: "audio" | "vision" | "director";
    model: string;
    input: number;
    output: number;
    total?: number;
    cost: number | null;
  }[];
  timings?: Record<string, number>;
  id: string;
  name: string;
  folderId: string;
  musicId: string;
  targetFrames: number;
  revision: number;
  updated: number;
  run: Run;
  catalog?: Catalog;
  edl?: Edl;
  qa?: QaReport;
  excluded: string[];
  // Source-hash keyed stream pins also carry withheld audio timings for local-only projects.
  refreshAudio?: Record<
    string,
    {
      clipId: string;
      audioStream?: number;
      reservedVoice?: NonNullable<Catalog["clips"][number]["reservedVoice"]>;
    }
  >;
  selectionSummary?: {
    files: number;
    distinct: number;
    duplicates: number;
    excluded: number;
  };
  output?: {
    revision: number;
    id: string;
    frames: number;
    // Older projects only persisted the artifact reference.
    receipt?: {
      requested: "ffmpeg" | "bloodshot";
      effective: "ffmpeg" | "bloodshot";
      version: string;
      backend?: string;
      fallback?: string;
      renderKey?: string;
      reuse?: boolean;
      pictureReuse?: boolean;
      stillHits?: number;
      stillCount?: number;
      mixId: string;
      elapsed: number;
      final: NonNullable<QaReport["final"]>;
    };
  };
  musicFrames?: number;
};
export type Library = {
  macScreen?: boolean;
  whisper?: boolean;
  bloodshot: boolean;
  bloodshotIssue: string | null;
  google: import("./google").GoogleStatus;
  projects: Project[];
  folders: Source[];
  music: Source[];
};
