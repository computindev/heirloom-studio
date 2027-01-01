import { createServerFn } from "@tanstack/react-start";
import type { YearUpdate } from "../editorial/years";

export const projectYears = createServerFn({ method: "POST" })
  .validator((input: string) => input)
  .handler(async ({ data }) => {
    const api = await import("./years.server");
    return api.privateResponse(() => api.getYearNotes(data, true));
  });

export const familyProjectNotes = createServerFn({ method: "POST" })
  .validator((input: string) => input)
  .handler(async ({ data }) => {
    const api = await import("./years.server");
    return api.privateResponse(() => api.getFamilyNotes(data));
  });

export const changeYears = createServerFn({ method: "POST" })
  .validator((input: YearUpdate) => input)
  .handler(async ({ data }) => {
    const api = await import("./years.server");
    return api.privateResponse(() => api.editYears(data));
  });

export const homeYears = createServerFn({ method: "POST" }).handler(
  async () => {
    const api = await import("./years.server");
    return api.privateResponse(api.featuredYearIdea);
  },
);

export const albumTradition = createServerFn({ method: "POST" })
  .validator((input: string) => input)
  .handler(async ({ data }) => {
    const api = await import("./years.server");
    return api.privateResponse(() => api.firstAlbumTradition(data));
  });

export const albumAnotherYear = createServerFn({ method: "POST" })
  .validator(
    (input: {
      projectId: string;
      peer: string;
      id: string;
      review: string;
      after?: string;
    }) => input,
  )
  .handler(async ({ data }) => {
    const api = await import("./years.server");
    return api.privateResponse(() => api.anotherAlbumYear(data));
  });

type AlbumFilm = import("./album-film.server").Approval;
export const checkAlbumSelection = createServerFn({ method: "POST" })
  .validator((input: AlbumFilm) => input)
  .handler(async ({ data }) => {
    const { privateResponse } = await import("./years.server");
    const { checkAlbumFilm } = await import("./album-film.server");
    return privateResponse((signal) => checkAlbumFilm(data, signal));
  });

export const makeAlbumFilm = createServerFn({ method: "POST" })
  .validator((input: AlbumFilm) => input)
  .handler(async ({ data }) => {
    const { privateResponse } = await import("./years.server");
    const { saveAlbumFilm } = await import("./album-film.server");
    return privateResponse((signal) => saveAlbumFilm(data, signal));
  });

export const reviewYearDates = createServerFn({ method: "POST" })
  .validator((input: { projectId: string; after?: string }) => input)
  .handler(async ({ data }) => {
    const api = await import("./years.server");
    return api.privateYearDates(data);
  });

export const reviewDayDates = createServerFn({ method: "POST" })
  .validator((input: { projectId: string; after?: string }) => input)
  .handler(async ({ data }) => {
    const api = await import("./years.server");
    return api.privateResponse((signal) => api.captureForDay(data, signal));
  });

export const approveYearFilm = createServerFn({ method: "POST" })
  .validator((input: import("../editorial/years").FilmApproval) => input)
  .handler(async ({ data }) => {
    const api = await import("./years.server");
    return api.privateResponse((signal) => api.approvePhotoFilm(data, signal));
  });

export const familyFolderChoices = createServerFn({ method: "POST" })
  .validator((id: string) => id)
  .handler(async ({ data }) => {
    const api = await import("./years.server");
    return api.privateResponse(async () => {
      const { familyChoices } = await import("../jobs/db");
      return familyChoices(data);
    });
  });
export const previewFamilyOriginal = createServerFn({ method: "POST" })
  .validator((data: { folderId: string; sourceHash: string }) => data)
  .handler(async ({ data }) => {
    const { familyPlayback } = await import("./years.server");
    return familyPlayback(data);
  });

export const homeFollowup = createServerFn({ method: "POST" }).handler(
  async () => {
    const { privateResponse } = await import("./years.server");
    const { featuredFollowup } = await import("./notebook-followup.server");
    return privateResponse(featuredFollowup);
  },
);

export const notebookFollowup = createServerFn({ method: "POST" })
  .validator((input: import("../editorial/years").FollowupKey) => input)
  .handler(async ({ data }) => {
    const { privateResponse } = await import("./years.server");
    const { reviewFollowup } = await import("./notebook-followup.server");
    return privateResponse(() => reviewFollowup(data));
  });

export const hideFollowup = createServerFn({ method: "POST" })
  .validator((input: import("../editorial/years").FollowupDecision) => input)
  .handler(async ({ data }) => {
    const { privateResponse } = await import("./years.server");
    const { dismissFollowup } = await import("./notebook-followup.server");
    return privateResponse(() => {
      dismissFollowup(data);
      return true;
    });
  });

export const prepareFollowup = createServerFn({ method: "POST" })
  .validator((input: import("../editorial/years").FollowupDecision) => input)
  .handler(async ({ data }) => {
    const { privateResponse } = await import("./years.server");
    const { previewFollowup } = await import("./notebook-followup.server");
    return privateResponse(() => previewFollowup(data));
  });

export const revisitFollowup = createServerFn({ method: "POST" })
  .validator((input: import("../editorial/years").FollowupDecision) => input)
  .handler(async ({ data }) => {
    const { privateResponse } = await import("./years.server");
    const { openFollowup } = await import("./notebook-followup.server");
    return privateResponse(() => {
      openFollowup(data);
      return true;
    });
  });
