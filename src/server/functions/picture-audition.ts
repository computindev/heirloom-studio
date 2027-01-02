import { createServerFn } from "@tanstack/react-start";

export type PictureAuditionInput = {
  projectId: string;
  movieId: string;
  runId: string;
  revision: number;
  sha256: string;
  index: number;
};

export const preparePictureAudition = createServerFn({ method: "POST" })
  .validator((input: PictureAuditionInput) => input)
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { pictureAudition } = await import("./picture-audition.server");
    return pictureAudition(getRequest(), data);
  });
