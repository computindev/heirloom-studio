import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/import")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { receive } = await import("../server/functions/import.server");
        return receive(request);
      },
    },
  },
});
