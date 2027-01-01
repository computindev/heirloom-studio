import { Schema as S } from "effect";

export const familyLimit = 8;
export const familyFileBytes = 32 * 1024 * 1024;
export const familyManifestBytes = 64 * 1024;
export const familyMedia = /\.(?:jpe?g|png|webp|mov|mp4|m4v|webm|mkv)$/i;
export const familyPhoto = /\.(?:jpe?g|png|webp)$/i;
export const familyLocalNotice =
  "La familia autorizó el uso local. Elige el montaje y el director locales.";
const strict = { onExcessProperty: "error" } as const;
const plain = (max: number) =>
  S.String.check(
    S.isMaxLength(max),
    S.isPattern(/^[^\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]*$/u),
  );
export const familyCredit = plain(80).check(S.isPattern(/\S/u));
export const familyContext = plain(400);
const fields = {
  sourceHash: S.String.check(S.isPattern(/^[0-9a-f]{64}$/)),
  credit: familyCredit,
  context: familyContext,
};
const Claim = S.Struct({
  ...fields,
  name: plain(180).check(S.isPattern(/^[^/\\]+$/), S.isPattern(familyMedia)),
  size: S.Int.check(S.isBetween({ minimum: 1, maximum: familyFileBytes })),
});
const unique = (rows: readonly { sourceHash: string }[]) =>
  new Set(rows.map((row) => row.sourceHash)).size === rows.length;
export const FamilyEntries = S.Array(
  S.Struct({
    ...fields,
    clarification: S.optionalKey(familyContext),
    submittedCredit: S.optionalKey(familyCredit),
  }),
).check(S.isBetweenLength(1, familyLimit), S.makeFilter(unique));
export type FamilyEntry = (typeof FamilyEntries.Type)[number];
export const familyFormat = {
  format: "heirloom-family",
  version: 1,
  permission: "local-family-v1",
} as const;
const Manifest = S.Struct({
  format: S.Literal(familyFormat.format),
  version: S.Literal(familyFormat.version),
  permission: S.Literal(familyFormat.permission),
  entries: S.Array(Claim).check(
    S.isBetweenLength(1, familyLimit),
    S.makeFilter(unique),
  ),
});
export type Claim = typeof Claim.Type;
export function readFamilyManifest(text: string) {
  try {
    if (
      text.length > familyManifestBytes ||
      new TextEncoder().encode(text).byteLength > familyManifestBytes
    )
      throw Error();
    return S.decodeUnknownSync(Manifest, strict)(JSON.parse(text));
  } catch {
    throw Error(
      "La ficha no es válida. Pide que la vuelvan a guardar desde la invitación.",
    );
  }
}
export const familyExtension = (name: string) =>
  name
    .slice(name.lastIndexOf(".") + 1)
    .toLowerCase()
    .replace(/^jpeg$/, "jpg");
