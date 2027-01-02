import { createFileRoute } from "@tanstack/react-router";
import { readOwnerReview } from "../agent/owner-review";
import { ProjectView } from "../studio";
export const Route = createFileRoute("/projects/$projectId/director")({
  validateSearch: (search) => {
    const ownerReview = readOwnerReview(search);
    if (ownerReview) return { ownerReview };
    return typeof search.sonido === "string" && search.sonido.length <= 256
      ? { sonido: search.sonido }
      : {};
  },
  component: () => (
    <ProjectView
      id={Route.useParams().projectId}
      view="director"
      ownerReview={Route.useSearch().ownerReview}
      voiceOrigin={Route.useSearch().sonido}
    />
  ),
});
