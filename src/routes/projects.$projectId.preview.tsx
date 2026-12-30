import { createFileRoute } from "@tanstack/react-router";
import { ProjectView } from "../studio";
export const Route = createFileRoute("/projects/$projectId/preview")({
  component: () => (
    <ProjectView id={Route.useParams().projectId} view="preview" />
  ),
});
