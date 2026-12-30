import { createFileRoute } from "@tanstack/react-router";
import { ProjectView } from "../studio";
export const Route = createFileRoute("/projects/$projectId/")({
  component: () => (
    <ProjectView id={Route.useParams().projectId} view="index" />
  ),
});
