import { createFileRoute } from "@tanstack/react-router";
async function serve({
  request,
  params,
}: {
  request: Request;
  params: { projectId: string; artifactId: string };
}) {
  const { stream, measureMic } =
    await import("../server/functions/media.server");
  if (new URL(request.url).searchParams.has("micIn"))
    return measureMic(request, params.projectId, params.artifactId);
  return stream(request, params.projectId, params.artifactId);
}
export const Route = createFileRoute("/api/media/$projectId/$artifactId")({
  server: { handlers: { GET: serve, HEAD: serve } },
});
