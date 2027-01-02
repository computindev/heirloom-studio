import { createServerFn } from "@tanstack/react-start";

export type ScreeningCopy = {
  movieId: string;
  revision: number;
  sha256: string;
  seconds: number;
  frames: number;
  masterSha256: string;
  runId: string;
};

export const inspectScreeningCopy = createServerFn({ method: "POST" })
  .validator((input: { projectId: string }) => {
    if (
      typeof input?.projectId !== "string" ||
      input.projectId.length > 100 ||
      Object.keys(input).length !== 1
    )
      throw Error("Elige una película del estudio.");
    return { projectId: input.projectId };
  })
  .handler(async ({ data }) => {
    const { getRequest, setResponseHeader } =
      await import("@tanstack/react-start/server");
    const { readScreeningCopy } = await import("./screening-copy.server");
    setResponseHeader("Cache-Control", "private, no-store");
    return readScreeningCopy(getRequest(), data.projectId);
  });
