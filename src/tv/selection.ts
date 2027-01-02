import type { Publication, VoiceReplay } from "./contract";

export function sameExport(
  grant: Publication,
  selection: Pick<
    Publication,
    "project" | "artifactId" | "revision" | "sha256"
  >,
) {
  return (
    !grant.privatePair &&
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

export function uniqueScreen(
  screens: readonly { name: string }[],
  name: string,
) {
  const key = (s: string) =>
    s.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("es");
  return screens.filter((s) => key(s.name) === key(name)).length === 1;
}
