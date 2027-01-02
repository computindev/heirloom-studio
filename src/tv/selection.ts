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
  return screens.filter((s) => matchName(s.name, name)).length === 1;
}

export const defaultPairTitle = "Dos grabaciones";

export function validPairTitle(name: string) {
  return (
    name.length > 0 &&
    name.length <= 64 &&
    name.trim() === name &&
    !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)
  );
}

export function matchName(left: string, right: string) {
  const key = (s: string) =>
    s.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("es");
  return key(left) === key(right);
}
