import { createFileRoute } from "@tanstack/react-router";

async function serve({
  request,
  params,
}: {
  request: Request;
  params: { projectId: string; index: string };
}) {
  const { chapterStream } =
    await import("../server/functions/chapter-media.server");
  return chapterStream(request, params.projectId, params.index);
}
export const Route = createFileRoute("/api/chapters/$projectId/$index")({
  server: { handlers: { GET: serve, HEAD: serve } },
});
