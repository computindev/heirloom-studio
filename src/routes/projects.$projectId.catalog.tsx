import { createFileRoute } from "@tanstack/react-router";
import { ProjectView } from "../studio";
export const Route = createFileRoute("/projects/$projectId/catalog")({
  validateSearch: (search) => ({
    ...(typeof search.origen === "string" &&
      search.origen.length <= 256 && { origen: search.origen }),
    escuchar: search.escuchar === 1 ? 1 : undefined,
    ...(typeof search.voz === "number" &&
      Number.isSafeInteger(search.voz) &&
      search.voz > 0 && { voz: search.voz }),
  }),
  component: () => (
    <ProjectView
      id={Route.useParams().projectId}
      view="catalog"
      listen={Route.useSearch().escuchar === 1}
      voiceStory={Route.useSearch().voz}
      voiceOrigin={Route.useSearch().origen}
    />
  ),
});
