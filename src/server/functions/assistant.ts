import { createServerFn } from "@tanstack/react-start";
import type { Turn } from "../../agent/types";
export const chatSettings = createServerFn({ method: "GET" }).handler(
  async () => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { agentConnections } = await import("../agent/turn.server");
    return agentConnections(getRequest());
  },
);
export const chatTurn = createServerFn({ method: "POST" })
  .validator((value: Turn) => value)
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { askStudio } = await import("../agent/turn.server");
    return askStudio(getRequest(), data);
  });
