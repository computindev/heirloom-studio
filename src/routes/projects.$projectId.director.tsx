import { createFileRoute } from "@tanstack/react-router";
import { readOwnerReview } from "../agent/owner-review";
import { ProjectView } from "../studio";
export const Route = createFileRoute("/projects/$projectId/director")({
  validateSearch: (search) => {
    const ownerReview = readOwnerReview(search);
    return ownerReview ? { ownerReview } : {};
  },
  component: () => (
    <ProjectView
      id={Route.useParams().projectId}
      view="director"
      ownerReview={Route.useSearch().ownerReview}
    />
  ),
});
