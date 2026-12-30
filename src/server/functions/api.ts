import { createServerFn } from "@tanstack/react-start";
import type { Command } from "../../schemas/commands";
export const library = createServerFn({ method: "GET" }).handler(async () => {
  const api = await import("./local.server");
  return api.list();
});
export const send = createServerFn({ method: "POST" })
  .validator((data: Command) => data)
  .handler(async ({ data }) => {
    const api = await import("./local.server");
    return api.submit(data);
  });
