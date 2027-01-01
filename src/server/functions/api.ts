import { createServerFn } from "@tanstack/react-start";
import type { Command } from "../../schemas/commands";
export const library = createServerFn({ method: "GET" }).handler(async () => {
  const api = await import("./local.server");
  return api.list();
});
export const folderAlbum = createServerFn({ method: "POST" })
  .validator((id: string) => id)
  .handler(async ({ data }) => {
    const api = await import("./local.server");
    return api.readAlbum(data);
  });

export const trackDuration = createServerFn({ method: "GET" })
  .validator((id: string) => id)
  .handler(async ({ data }) => {
    const api = await import("./local.server");
    return api.musicSeconds(data);
  });
export type StudioOrder =
  | Command
  | { command: Extract<Command, { action: "create" }>; albumVersion: string };
export const send = createServerFn({ method: "POST" })
  .validator((data: StudioOrder) => data)
  .handler(async ({ data }) => {
    const api = await import("./local.server");
    return data && typeof data === "object" && "command" in data
      ? api.submit(data.command, data.albumVersion)
      : api.submit(data);
  });

export const tvManager = createServerFn({ method: "GET" }).handler(async () => {
  const { getRequest, setResponseHeader } =
    await import("@tanstack/react-start/server");
  setResponseHeader("Cache-Control", "private, no-store");
  const { checkManager } = await import("./tv.server");
  return checkManager(getRequest());
});

export const activateTV = createServerFn({ method: "POST" }).handler(
  async () => {
    const { getRequest, setResponseHeader } =
      await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    const { activateManager } = await import("./tv.server");
    return activateManager(getRequest());
  },
);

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
