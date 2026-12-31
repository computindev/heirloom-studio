import { createServerFn } from "@tanstack/react-start";
import type { Command } from "../../schemas/commands";
export const library = createServerFn({ method: "GET" }).handler(async () => {
  const api = await import("./local.server");
  return api.list();
});
export const trackDuration = createServerFn({ method: "GET" })
  .validator((id: string) => id)
  .handler(async ({ data }) => {
    const api = await import("./local.server");
    return api.musicSeconds(data);
  });
export const send = createServerFn({ method: "POST" })
  .validator((data: Command) => data)
  .handler(async ({ data }) => {
    const api = await import("./local.server");
    return api.submit(data);
  });

export const tvManager = createServerFn({ method: "GET" }).handler(async () => {
  const { getRequest } = await import("@tanstack/react-start/server");
  const { local } = await import("./local.server");
  local(getRequest());
  const { activeManager } = await import("../../tv/ports");
  return activeManager();
});

export const screenFilm = createServerFn({ method: "POST" })
  .validator(
    (data: {
      projectId: string;
      artifactId: string;
      revision: number;
      seconds: number;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { present } = await import("./tv.server");
    return present(getRequest(), data);
  });

export const googleAction = createServerFn({ method: "POST" })
  .validator((action: import("../../schemas/google").GoogleAction) => action)
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { manageGoogle } = await import("./google.server");
    return manageGoogle(getRequest(), data);
  });
