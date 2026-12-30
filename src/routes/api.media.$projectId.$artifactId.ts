import { createFileRoute } from "@tanstack/react-router";
async function serve({
  request,
  params,
}: {
  request: Request;
  params: { projectId: string; artifactId: string };
}) {
  const { stream } = await import("../server/functions/media.server");
  return stream(request, params.projectId, params.artifactId);
}
export const Route = createFileRoute("/api/media/$projectId/$artifactId")({
  server: { handlers: { GET: serve, HEAD: serve } },
});
