import { createServerFn } from "@tanstack/react-start";
export type ClosingRequest = {
  projectId: string;
  runId: string;
  revision: number;
  movie: string;
  catalog: string;
  side: "saved" | "trial" | "confirm";
  token?: string;
};
export const hearClosing = createServerFn({ method: "POST" })
  .validator((data: ClosingRequest) => data)
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { closingTrial } = await import("./closing.server");
    return closingTrial(getRequest(), data);
  });
