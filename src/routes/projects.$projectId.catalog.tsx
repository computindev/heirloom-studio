import { createFileRoute } from "@tanstack/react-router";
import { ProjectView } from "../studio";
export const Route = createFileRoute("/projects/$projectId/catalog")({
  validateSearch: (search) => ({
    escuchar: search.escuchar === 1 ? 1 : undefined,
  }),
  component: () => (
    <ProjectView
      id={Route.useParams().projectId}
      view="catalog"
      listen={Route.useSearch().escuchar === 1}
    />
  ),
});
