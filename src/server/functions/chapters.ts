import { createServerFn } from "@tanstack/react-start";
import type { DecideChapter } from "../../chapters";
import type { ChapterProposal } from "./chapters.server";

// The server validates each complete value after the owner check. A request
// never supplies a file path or the verification digest of a film.
export const openChapters = createServerFn({ method: "POST" })
  .validator((input: string) => input)
  .handler(async ({ data }) => {
    const api = await import("./chapters.server");
    return api.privateChapterResponse(() => api.workspace(data));
  });
export const prepareChapter = createServerFn({ method: "POST" })
  .validator((input: ChapterProposal) => input)
  .handler(async ({ data }) => {
    const api = await import("./chapters.server");
    return api.privateChapterResponse(() => api.preview(data));
  });
export const reviewChapter = createServerFn({ method: "POST" })
  .validator((input: DecideChapter) => input)
  .handler(async ({ data }) => {
    const api = await import("./chapters.server");
    return api.privateChapterResponse(() => api.decide(data));
  });
