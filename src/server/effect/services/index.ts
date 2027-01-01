import { Context, Data, Effect, Schema as S } from "effect";
import {
  BeatGrid,
  Draft,
  type Catalog,
  type RenderPlan,
} from "../../../schemas/contracts.js";

type Detail = { readonly reason: string };
export class IngestError extends Data.TaggedError("IngestError")<Detail> {}
export class AiRateLimitError extends Data.TaggedError(
  "AiRateLimitError",
)<Detail> {}
export class AiError extends Data.TaggedError("AiError")<Detail> {}
export class EdlValidationError extends Data.TaggedError(
  "EdlValidationError",
)<Detail> {}
export class BloodshotRenderError extends Data.TaggedError(
  "BloodshotRenderError",
)<Detail> {}
export class FfmpegRenderError extends Data.TaggedError(
  "FfmpegRenderError",
)<Detail> {}
export class StorageError extends Data.TaggedError("StorageError")<Detail> {}

export const Asset = S.Struct({
  editingDigest: S.optionalKey(S.String),
  auditionDigest: S.optionalKey(S.String),
  clipId: S.NonEmptyString,
  sourceHash: S.NonEmptyString,
  vertical: S.optional(S.Boolean),
  motion: S.optional(S.Finite),
  signature: S.optional(S.String),
  photoRgb: S.optionalKey(S.String),
  focusFrame: S.optional(S.Natural),
  photo: S.optional(S.Boolean),
  encoder: S.optional(S.String),
  transfer: S.optional(S.String),
  audioStream: S.optional(S.Natural),
  levels: S.optional(S.String),
  frames: S.Natural,
  proxyId: S.NonEmptyString,
  wavId: S.NullOr(S.NonEmptyString),
  keyframeIds: S.Array(S.NonEmptyString),
  sampleFrames: S.optional(S.Array(S.Natural)),
  audioOffsetSamples: S.optional(S.Int),
});
type Fx<A, E> = Effect.Effect<A, E>;
type AI<A> = Fx<A, AiError | AiRateLimitError | StorageError>;
type Render<A> = Fx<A, BloodshotRenderError | FfmpegRenderError | StorageError>;

export class WorkspaceStorage extends Context.Service<
  WorkspaceStorage,
  {
    readJson: (id: string) => Fx<unknown, StorageError>;
    putJson: (value: S.Json) => Fx<string, StorageError>;
    localFile: (id: string) => Fx<string, StorageError>;
  }
>()("heirloom/WorkspaceStorage") {}
export class MediaProbe extends Context.Service<
  MediaProbe,
  {
    ingest: (
      sourceId: string,
    ) => Fx<typeof Asset.Type, IngestError | StorageError>;
    analyzeMusic: (
      musicId: string,
    ) => Fx<typeof BeatGrid.Type, IngestError | StorageError>;
  }
>()("heirloom/MediaProbe") {}
export class AiService extends Context.Service<
  AiService,
  {
    index: (asset: typeof Asset.Type) => AI<Catalog["clips"][number]>;
    direct: (
      catalog: Catalog,
      grid: typeof BeatGrid.Type,
    ) => AI<typeof Draft.Type>;
  }
>()("heirloom/AiService") {}
export class RenderEngine extends Context.Service<
  RenderEngine,
  {
    still: (plan: RenderPlan, frame: number) => Render<string>;
    render: (plan: RenderPlan) => Render<string>;
  }
>()("heirloom/RenderEngine") {}
