import { Schema as S } from "effect";

export const uuid = S.String.check(
  S.isPattern(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/),
);
const digest = S.String.check(S.isPattern(/^[a-f0-9]{64}$/));
const code = S.String.check(S.isPattern(/^\d{6}$/));
const label = S.NonEmptyString.check(S.isMaxLength(100));
const artifactId = S.String.check(S.isPattern(/^[a-f0-9]{64}\.mp4$/));
const selection = {
  artifactId,
  project: uuid,
  revision: S.Natural,
  sha256: digest,
};

const chapter = S.Struct({ title: label, start: S.Natural });
const quality = S.Literals(["original", "light"]);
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
  order: S.optional(S.Natural),
});
const publication = S.Struct({
  ...selection,
  // Grants issued before artifact-specific selection still own their copied bytes.
  artifactId: S.optionalKey(artifactId),
  captionSha256: S.optionalKey(digest),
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
export const ownerAction = S.Union([
  S.Struct({ action: S.Literal("list") }),
  S.Struct({ action: S.Literal("preview"), ...selection }),
  S.Struct({
    action: S.Literal("approve"),
    code,
    name: label,
    guest: S.Boolean,
  }),
  S.Struct({ action: S.Literal("revoke"), screen: uuid }),
  S.Struct({ action: S.Literal("withdraw"), screen: uuid, film: uuid }),
  S.Struct({
    action: S.Literal("publish"),
    screen: uuid,
    ...selection,
    title: label,
    captionSha256: S.optionalKey(digest),
    chapters: S.Union([S.Tuple([]), S.Tuple([label, label, label])]),
    cover: film.fields.cover,
    subtitles: S.Boolean,
    days: S.Literals([1, 7, 30]),
    quality: S.optionalKey(quality),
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
export type RemoteAction = typeof remoteAction.Type;
export type Film = typeof film.Type;
export type Screen = typeof screen.Type;
export type Publication = typeof publication.Type;

export type Candidate = Pick<
  Publish,
  "project" | "artifactId" | "revision" | "sha256" | "title" | "captionSha256"
> & { frames: number; playbackOnly: boolean };
export type Dashboard = {
  address: string;
  requests: string[];
  screens: (Omit<Screen, "digest"> & { awaitingGuest?: true })[];
  candidates: Candidate[];
  preparing?: {
    screen: string;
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
