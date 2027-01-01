import type { ViewingRequest, ViewingSelection } from "../chapters/viewing";
import { createServerFn } from "@tanstack/react-start";
import type { ChapterFilm, DecideChapter } from "../../chapters";
import type { ChapterProposal } from "./chapters.server";

// The server validates each complete value after the owner check. A request
// never supplies a file path. A reviewed digest can only narrow a selection;
// verification always uses the receipt in the publication ledger.
export const openChapters = createServerFn({ method: "POST" })
  .validator((input: string) => input)
  .handler(async ({ data }) => {
    const api = await import("./chapters.server");
    return api.privateChapterResponse(() => api.workspace(data));
  });
export const chapterDestinations = createServerFn({ method: "POST" })
  .validator((input: ChapterFilm) => input)
  .handler(async ({ data }) => {
    const api = await import("./chapters.server");
    return api.privateChapterResponse(() => api.destinations(data));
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

export const reviewStoryTracks = createServerFn({ method: "POST" })
  .validator((data: ViewingSelection) => data)
  .handler(async ({ data }) => {
    const { privateChapterResponse } = await import("./chapters.server");
    return privateChapterResponse(async () => {
      const { reviewViewingTracks } = await import("../chapters/viewing");
      return reviewViewingTracks(data);
    });
  });
export const prepareViewingCopy = createServerFn({ method: "POST" })
  .validator((data: ViewingRequest) => data)
  .handler(async ({ data }) => {
    const { privateChapterResponse } = await import("./chapters.server");
    return privateChapterResponse(async () => {
      const { getRequest } = await import("@tanstack/react-start/server");
      const { saveViewingCopy } = await import("../chapters/viewing");
      return saveViewingCopy(data, getRequest().signal);
    });
  });
