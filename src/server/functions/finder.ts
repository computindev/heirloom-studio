import { createServerFn } from "@tanstack/react-start";
import type { VoiceChange } from "./unheard.server";
import type { FinderInput } from "../../library-finder-contract";

export const searchLibrary = createServerFn({ method: "POST" })
  .validator((input: FinderInput) => input)
  .handler(async ({ data }) => {
    const api = await import("./finder.server");
    return api.searchOwnerLibrary(data);
  });
export const checkMarkedSource = createServerFn({ method: "POST" })
  .validator(
    (input: { projectId: string; clipNumber: number; review: string }) => input,
  )
  .handler(async ({ data }) => {
    const api = await import("./finder.server");
    return api.checkOwnerMarkedSource(data);
  });

export const screenTwoRecordings = createServerFn({ method: "POST" })
  .validator(
    (input: {
      clue: FinderInput;
      first: string;
      second: string;
      prepared?: string;
      keep?: string;
    }) => input,
  )
  .handler(async ({ data }) => {
    const { readTwoRecordings } = await import("./two-recordings.server");
    return readTwoRecordings(data);
  });

export const voiceIdea = createServerFn({ method: "POST" }).handler(
  async () => {
    const api = await import("./unheard.server");
    return api.readVoiceIdea();
  },
);
export const changeVoiceIdea = createServerFn({ method: "POST" })
  .validator((data: VoiceChange) => data)
  .handler(async ({ data }) => {
    const api = await import("./unheard.server");
    return api.changeVoiceIdea(data);
  });

export const voiceReply = createServerFn({ method: "POST" })
  .validator((playback: string) => playback)
  .handler(async ({ data }) => {
    const api = await import("./unheard.server");
    return api.reviewVoiceReply(data);
  });

export const privatePairs = createServerFn({ method: "POST" })
  .validator(
    (input: { action: "list" } | { action: "watch" | "remove"; id: string }) =>
      input,
  )
  .handler(async ({ data }) => {
    const { ownerPairs } = await import("./two-recordings.server");
    return ownerPairs(data);
  });
