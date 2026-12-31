import { createServerFn } from "@tanstack/react-start";
import type { FinderInput } from "../../library-finder-contract";

export const searchLibrary = createServerFn({ method: "POST" })
  .validator((input: FinderInput) => input)
  .handler(async ({ data }) => {
    const api = await import("./finder.server");
    return api.searchOwnerLibrary(data);
  });
