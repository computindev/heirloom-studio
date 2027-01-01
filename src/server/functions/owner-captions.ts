import { createServerFn } from "@tanstack/react-start";
import type {
  CaptionEdition,
  OwnerCaptionChange,
} from "../../owner-caption-track";

export const openOwnerCaptions = createServerFn({ method: "POST" })
  .validator((input: CaptionEdition) => input)
  .handler(async ({ data }) => {
    const api = await import("./owner-captions.server");
    return api.privateCaptions(() => api.readOwnerCaptionTrack(data));
  });

export const saveOwnerCaptions = createServerFn({ method: "POST" })
  .validator((input: OwnerCaptionChange) => input)
  .handler(async ({ data }) => {
    const api = await import("./owner-captions.server");
    return api.privateCaptions(() => api.writeOwnerCaptionTrack(data));
  });
