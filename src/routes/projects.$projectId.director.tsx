import { createFileRoute } from "@tanstack/react-router";
import { ProjectView } from "../studio";
export const Route = createFileRoute("/projects/$projectId/director")({
  component: () => (
    <ProjectView id={Route.useParams().projectId} view="director" />
  ),
});
