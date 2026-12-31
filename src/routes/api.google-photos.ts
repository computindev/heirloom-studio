import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/google-photos")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        (await import("../server/functions/google-photos.server")).callback(
          request,
        ),
      POST: async ({ request }) =>
        (await import("../server/functions/google-photos.server")).photos(
          request,
        ),
    },
  },
});
