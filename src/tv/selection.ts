import type { Publication } from "./contract";

export function sameExport(
  grant: Publication,
  selection: Pick<
    Publication,
    "project" | "artifactId" | "revision" | "sha256"
  >,
) {
  return (
    grant.project === selection.project &&
    grant.revision === selection.revision &&
    grant.sha256 === selection.sha256 &&
    (!grant.artifactId || grant.artifactId === selection.artifactId)
  );
}
