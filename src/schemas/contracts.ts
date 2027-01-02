import { Schema as S } from "effect";

const Id = S.NonEmptyString;
const Frame = S.Natural;
const Length = S.Int.check(S.isGreaterThan(0));
const Score = S.Finite.check(S.isBetween({ minimum: 0, maximum: 1 }));
const Engine = S.Literals(["ffmpeg", "bloodshot"]);
export const Intent = S.Literals([
  "memory",
  "tender",
  "celebration",
  "delicate",
  "routine",
  "unknown",
]);
const Segment = S.Struct({
  inFrame: Frame,
  outFrame: Length,
  text: S.String,
  intent: S.optional(Intent),
  // A rejected line breaks exact quotations, even if its timing was brief.
  omissionBefore: S.optionalKey(S.Boolean),
  omissionAfter: S.optionalKey(S.Boolean),
});
const Events = S.NullOr(
  S.Array(S.Struct({ inFrame: Frame, outFrame: Length })),
);
export const Moments = S.Array(
  S.Struct({
    kind: S.Literals(["sonrisa", "abrazo"]),
    inFrame: Frame,
    outFrame: Length,
  }),
);
const Clip = S.Struct({
  clipId: Id,
  sourceHash: Id,
  frames: Length,
  hasAudio: S.Boolean,
  proxyId: Id,
  keyframeIds: S.Array(Id).check(S.isBetweenLength(3, 5)),
  description: S.String,
  moments: S.optional(Moments),
  motion: S.optional(Score),
  signature: S.optional(S.String),
  photoRgb: S.optional(S.String),
  focusFrame: S.optional(Frame),
  photo: S.optional(S.Boolean),
  transcript: S.NullOr(S.Array(Segment)),
  voice: Events,
  // Withheld words, including private exchanges in a portable copy. Never open automatically.
  reservedVoice: S.optionalKey(
    S.NullOr(
      S.Array(
        S.Struct({
          inFrame: Frame,
          outFrame: Length,
          // A local ASR guard already includes the associated voice exchange.
          bounded: S.optionalKey(S.Boolean),
        }),
      ),
    ),
  ),
  laughter: Events,
  emotionScore: S.NullOr(Score),
  visualQuality: S.NullOr(Score),
});
export const Catalog = S.Struct({
  version: S.Literal(1),
  projectId: Id,
  fps: S.Literal(30),
  targetFrames: Length,
  clips: S.NonEmptyArray(Clip),
});
export const BeatGrid = S.Struct({
  musicHash: Id,
  method: S.Literals(["estimated", "manual", "none"]),
  confidence: S.NullOr(Score),
  beats: S.Array(Frame),
  onsets: S.Array(Frame),
});
const Pick = S.Struct({
  closingSound: S.optionalKey(
    S.Struct({
      clipId: Id,
      inFrame: Frame,
      outFrame: Length,
      wasMuted: S.Boolean,
    }),
  ),
  cutawayPhotoId: S.optionalKey(Id),
  originalReduction: S.optionalKey(S.Literals([6, 9])),
  muteMusic: S.optionalKey(S.Boolean),
  musicPause: S.optionalKey(S.Struct({ inFrame: Frame, outFrame: Length })),
  clipId: Id,
  inFrame: Frame,
  outFrame: Length,
  keepOriginalAudio: S.Boolean,
});
// A decision about source frames, independent of act, position and cut ID.
const Answer = S.Struct({
  // The detected exchange inside the owner's chosen listening interval.
  inFrame: Frame,
  outFrame: Length,
  mixChanges: S.Array(
    S.Struct({
      at: Frame,
      muteMusic: S.Boolean,
      originalReduction: Pick.fields.originalReduction,
    }),
  ),
});
export const KeptMoment = S.Struct({
  ...Pick.fields,
  sourceHash: Id,
  // Gaps between the protection and nearby score fades. Absent on older pins.
  scoreEdges: S.optionalKey(
    S.Struct({
      previous: S.optionalKey(Frame),
      next: S.optionalKey(Frame),
    }),
  ),
  answer: S.optionalKey(Answer),
});
export type KeptMoment = typeof KeptMoment.Type;
const Cut = S.Struct({ ...Pick.fields, cutId: Id, locked: S.Boolean });
const DraftAct = S.Array(Pick).check(S.isMinLength(1));
export const Draft = S.Struct({
  acts: S.Array(DraftAct).check(S.isBetweenLength(3, 3)),
});
export const Edl = S.Struct({
  version: S.Literal(1),
  revision: Length,
  catalogHash: Id,
  beatsHash: Id,
  fps: S.Literal(30),
  durationFrames: Length,
  keptMoment: S.optionalKey(KeptMoment),
  acts: S.Array(S.NonEmptyArray(Cut)).check(S.isBetweenLength(3, 3)),
});
export const RenderPlan = S.Struct({
  archivalSilence: S.optionalKey(S.Literal(true)),
  edl: Edl,
  musicId: Id,
  mixId: Id,
  width: S.Literals([1920, 1080, 3840]),
  height: S.Literals([1080, 1920, 2160]),
  sources: S.Array(
    S.Struct({ clipId: Id, sourceId: Id, photoFrames: S.optionalKey(Length) }),
  ),
});
export const QaReport = S.Struct({
  version: S.Literal(1),
  revision: Length,
  engine: Engine,
  adjusted: S.Boolean,
  adjustment: S.optional(
    S.Struct({
      cutId: Id,
      beforeIn: Frame,
      afterIn: Frame,
      warningsBefore: Frame,
      warningsAfter: Frame,
    }),
  ),
  checks: S.Array(
    S.Struct({
      cutId: Id,
      frame: Frame,
      stillId: Id,
      status: S.Literals(["pass", "review", "fail"]),
      reason: S.String,
    }),
  ),
  final: S.NullOr(
    S.Struct({
      sha256: Id,
      frames: Length,
      width: Length,
      height: Length,
      fps: S.Finite,
      codec: Id,
      hasAudio: S.Boolean,
      decoded: S.Boolean,
      archivalSilence: S.optionalKey(
        S.Struct({ digitalZero: S.Boolean, samplesPerChannel: S.Natural }),
      ),
      lufs: S.NullOr(S.Finite),
      peakDbtp: S.NullOr(S.Finite),
      passed: S.Boolean,
    }),
  ),
});
export type Catalog = typeof Catalog.Type;
export type Edl = typeof Edl.Type;
export type RenderPlan = typeof RenderPlan.Type;
export type QaReport = typeof QaReport.Type;
