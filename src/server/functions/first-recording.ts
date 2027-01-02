import { createServerFn } from "@tanstack/react-start";

export type FirstListen = {
  projectId: string;
  origin: string;
  catalog: string;
  receipt: string;
  confirm?: string;
};

export const reviewFirstRecording = createServerFn({ method: "POST" })
  .validator((data: FirstListen) => data)
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { firstListen } = await import("./first-recording.server");
    return firstListen(getRequest(), data);
  });
