import { Schema as S } from "effect";
import type { OwnerCaptionTrack } from "../owner-caption-track";

export const uuid = S.String.check(
  S.isPattern(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/),
);
export const digest = S.String.check(S.isPattern(/^[a-f0-9]{64}$/));
const code = S.String.check(S.isPattern(/^\d{6}$/));
export const label = S.NonEmptyString.check(S.isMaxLength(100));
const artifactId = S.String.check(S.isPattern(/^[a-f0-9]{64}\.mp4$/));
const selection = {
  artifactId,
  project: uuid,
  revision: S.Natural,
  sha256: digest,
};

export const chapter = S.Struct({ title: label, start: S.Natural });
export const quality = S.Literals(["original", "light"]);
const voiceReplay = S.Struct({ start: S.Natural, end: S.Natural });
export type VoiceReplay = typeof voiceReplay.Type;
const film = S.Struct({
  id: uuid,
  title: label,
  revision: S.Natural,
  frames: S.Natural,
  chapters: S.Union([S.Tuple([]), S.Tuple([chapter, chapter, chapter])]),
  cover: S.Literals([0, 1, 2]),
  subtitles: S.Boolean,
  captionLanguage: S.optionalKey(S.Literals(["en", "es"])),
  expires: S.Natural,
  position: S.Natural,
  voiceReplay: S.optionalKey(voiceReplay),
  order: S.optional(S.Natural),
});
const publication = S.Struct({
  ...selection,
  // Grants issued before artifact-specific selection still own their copied bytes.
  artifactId: S.optionalKey(artifactId),
  // A private grant uses project as the saved pair UUID. Only the manager sees the copy number.
  privatePair: S.optionalKey(S.Natural.check(S.isGreaterThan(0))),
  captionSha256: S.optionalKey(digest),
  replayRevision: S.optionalKey(S.Natural),
  rendition: S.optionalKey(
    S.Struct({ kind: S.Literal("light"), sha256: digest }),
  ),
  film,
});
const screen = S.Struct({
  id: uuid,
  digest,
  name: label,
  guest: S.Boolean,
  expires: S.Natural,
  grants: S.Array(publication),
});

export const household = S.Struct({
  version: S.Literal(1),
  screens: S.Array(screen),
});
const edition = {
  ...selection,
  title: label,
  captionSha256: S.optionalKey(digest),
  chapters: S.Union([S.Tuple([]), S.Tuple([label, label, label])]),
  cover: film.fields.cover,
  subtitles: S.Boolean,
  quality: S.optionalKey(quality),
};
const days = S.Literals([1, 7, 30]);
export const ownerAction = S.Union([
  S.Struct({ action: S.Literal("list") }),
  S.Struct({ action: S.Literal("preview"), ...selection }),
  S.Struct({ action: S.Literal("review-captions"), ...selection }),
  S.Struct({
    action: S.Literal("approve"),
    code,
    name: label,
    guest: S.Boolean,
  }),
  S.Struct({ action: S.Literal("revoke"), screen: uuid }),
  S.Struct({
    action: S.Literal("show-pair"),
    screen: uuid,
    choice: uuid,
    title: S.optionalKey(label),
  }),
  S.Struct({ action: S.Literal("withdraw"), screen: uuid, film: uuid }),
  S.Struct({
    action: S.Literal("voice-replay"),
    screen: uuid,
    film: uuid,
    replay: S.NullOr(voiceReplay),
    replayRevision: S.Natural,
  }),
  S.Struct({
    action: S.Literal("publish"),
    screen: uuid,
    ...edition,
    ownerCaptionGeneration: S.optionalKey(S.Natural.check(S.isGreaterThan(0))),
    days,
  }),
  S.Struct({
    action: S.Literal("entrust"),
    ...edition,
    permanent: S.Literal(true),
  }),
  S.Struct({
    action: S.Literal("admit"),
    screen: uuid,
    copy: uuid,
    manifest: digest,
    days,
  }),
]);
export const remoteAction = S.Union([
  S.Struct({ action: S.Literal("session") }),
  S.Struct({ action: S.Literal("request"), nonce: digest }),
  S.Struct({
    action: S.Literal("progress"),
    film: uuid,
    position: S.Natural,
    order: S.Natural,
  }),
  S.Struct({ action: S.Literal("forget") }),
]);

export type OwnerAction = typeof ownerAction.Type;
export type Publish = Extract<OwnerAction, { action: "publish" }>;
export type Entrust = Extract<OwnerAction, { action: "entrust" }>;
export type Edition = Omit<Publish, "action" | "screen" | "days">;
export type RemoteAction = typeof remoteAction.Type;
export type Film = typeof film.Type;
export type Screen = typeof screen.Type;
export type Publication = typeof publication.Type;

export type Candidate = Pick<
  Publish,
  "project" | "artifactId" | "revision" | "sha256" | "title" | "captionSha256"
> & {
  frames: number;
  playbackOnly: boolean;
  ownerCaptionGeneration?: number;
  voiceReplay?: VoiceReplay;
};
export class CaptionReviewChanged extends Error {}
export type ReviewedCaptions = {
  generation: number;
  captionSha256: string;
  track: OwnerCaptionTrack;
};
export type Arrival = {
  id: string;
  manifest: string;
  title: string;
  revision: number;
  frames: number;
  quality: "light" | "original";
  bytes: number;
  chapters: number;
  subtitles: boolean;
  captionLanguage?: "en" | "es";
};
export type ReceivingShelf = {
  relay?: true;
  offline?: true;
  external?: true;
  folder: string;
  editions: Arrival[];
  unavailable: string[];
};
export type Dashboard = {
  address: string;
  requests: string[];
  screens: (Omit<Screen, "digest"> & { awaitingGuest?: true })[];
  candidates: Candidate[];
  pairs?: { choice: string; number: number; frames: number }[] | null;
  outbox?: string;
  shelf?: ReceivingShelf;
  preparing?: {
    screen?: string;
    quality: "original" | "light";
    done: number;
    frames: number;
  };
};
export type Session =
  | {
      state: "pair";
      code: string;
      nonce: string;
      seconds: number;
      requested: boolean;
    }
  | { state: "ready"; name: string; guest: boolean; films: Film[] };
