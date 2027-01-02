import { createFileRoute } from "@tanstack/react-router";
async function serve({
  request,
  params,
}: {
  request: Request;
  params: { projectId: string; artifactId: string };
}) {
  const { stream, measureMic, listen, listenMoment, listenClosing } =
    await import("../server/functions/media.server");
  const paramsQuery = new URL(request.url).searchParams;
  if (paramsQuery.has("closing"))
    return listenClosing(request, params.projectId, params.artifactId);
  if (paramsQuery.has("moment"))
    return listenMoment(request, params.projectId, params.artifactId);
  if (paramsQuery.has("listen"))
    return listen(request, params.projectId, params.artifactId);
  if (paramsQuery.has("micIn"))
    return measureMic(request, params.projectId, params.artifactId);
  return stream(request, params.projectId, params.artifactId);
}
export const Route = createFileRoute("/api/media/$projectId/$artifactId")({
  server: { handlers: { GET: serve, HEAD: serve } },
});
