import { Effect } from "effect";
import type { Catalog } from "../../../schemas/contracts";
import type { Project } from "../../../schemas/commands";
import { AiService } from "../services";
import { AiServiceLive, signalModels, type AudioResult } from "../services/ai";
import { limits } from "../services/config";

type Clip = Catalog["clips"][number];

// Keep the technical record even when one provider request fails. Completed
// clips never enter the service on a targeted retry.
export function indexClips(
  project: Project,
  clips: readonly Clip[],
  retry: boolean,
  progress: (done: number, total: number) => void,
) {
  const errors = retry
    ? { ...project.indexErrors }
    : ({} as Record<string, string>);
  const selected = project.run.retryClipId;
  const pending = clips.filter(
    (c) => !retry || (errors[c.clipId] && (!selected || selected === c.clipId)),
  );
  const evidence = { ...project.evidence };
  const audio = new Map<string, AudioResult>();
  return Effect.gen(function* () {
    const ai = yield* AiService;
    let done = 0;
    progress(done, pending.length);
    const indexed = yield* Effect.forEach(
      pending,
      (c) =>
        ai
          .index({
            ...c,
            wavId: c.hasAudio ? c.clipId + ".wav" : null,
          })
          .pipe(
            Effect.tap(() =>
              Effect.sync(() => {
                delete errors[c.clipId];
              }),
            ),
            Effect.catchTags({
              AiError: (err) =>
                Effect.sync(() => {
                  errors[c.clipId] = err.reason;
                  return c;
                }),
              AiRateLimitError: (err) =>
                Effect.sync(() => {
                  errors[c.clipId] = err.reason;
                  return c;
                }),
            }),
            Effect.tap(() =>
              Effect.sync(() => progress(++done, pending.length)),
            ),
          ),
      { concurrency: limits.ai },
    );
    const results = new Map(
      indexed.map((c, i) => {
        const partial = audio.get(c.clipId);
        const complete = !errors[c.clipId];
        if (complete || partial)
          evidence[c.clipId] = {
            ...evidence[c.clipId],
            ...signalModels(
              project.mode,
              c.hasAudio,
              partial?.silent,
              complete,
            ),
          };
        return [c.clipId, { ...pending[i], ...c, ...partial?.audio }];
      }),
    );
    return {
      clips: clips.map((c) => results.get(c.clipId) ?? c),
      errors,
      evidence,
    };
  }).pipe(
    Effect.provide(
      AiServiceLive(project, (id, result) => audio.set(id, result)),
    ),
  );
}
