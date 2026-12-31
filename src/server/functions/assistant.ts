import { createServerFn } from "@tanstack/react-start";
import type { Turn } from "../../agent/types";
import { projectSignal } from "../../agent/project-signal";

export const editSignal = createServerFn({ method: "GET" })
  .validator((id: string) => {
    if (typeof id !== "string" || !id || id.length > 100)
      throw Error("Proyecto no válido.");
    return id;
  })
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { local } = await import("./local.server");
    local(getRequest());
    const { get } = await import("../jobs/db");
    return projectSignal(get(data));
  });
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
