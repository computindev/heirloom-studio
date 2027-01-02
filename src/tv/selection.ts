import type { Publication, VoiceReplay } from "./contract";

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

export function sameVoiceReplay(
  expected: VoiceReplay,
  actual?: VoiceReplay,
): actual is VoiceReplay {
  return expected.start === actual?.start && expected.end === actual.end;
}
