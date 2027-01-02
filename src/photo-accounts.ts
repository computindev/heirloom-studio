import { Schema as S } from "effect";
import { familyContext, familyCredit } from "./family-contribution";

export const photoAccountLimit = 128;
export const photoSlipBytes = 8 * 1024;
export const photoAccountPermission = "private-project-and-backup-v1";
const digest = S.String.check(S.isPattern(/^[0-9a-f]{64}$/));
const uuid = S.String.check(
  S.isPattern(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
);
const reference = { sourceHash: digest, id: digest };
const account = {
  ...reference,
  permission: S.Literal(photoAccountPermission),
  author: familyCredit,
  text: familyContext.check(S.isPattern(/\S/u)),
};
export const PhotoAccount = S.Struct(account);
export type PhotoAccount = typeof PhotoAccount.Type;
export const PhotoAccountRecords = S.Array(
  S.Union([
    PhotoAccount,
    S.Struct({ ...reference, withdrawn: S.Literal(true) }),
  ]),
).check(
  S.isBetweenLength(1, photoAccountLimit),
  S.makeFilter(
    (records) => new Set(records.map((r) => r.id)).size === records.length,
  ),
);
export type PhotoAccountRecord = (typeof PhotoAccountRecords.Type)[number];
export const PhotoSlip = S.Union([
  S.Struct({
    format: S.Literal("heirloom-photo-account"),
    version: S.Literal(1),
    projectId: uuid,
    ...account,
  }),
  S.Struct({
    format: S.Literal("heirloom-photo-withdrawal"),
    version: S.Literal(1),
    sourceHash: digest,
    key: uuid,
  }),
]);
export type PhotoSlip = typeof PhotoSlip.Type;
export function readPhotoSlip(text: string): PhotoSlip {
  try {
    if (
      text.length > photoSlipBytes ||
      new TextEncoder().encode(text).length > photoSlipBytes
    )
      throw Error();
    return S.decodeUnknownSync(PhotoSlip, { onExcessProperty: "error" })(
      JSON.parse(text),
    );
  } catch {
    throw Error(
      "Elige una ficha de relato o de retirada guardada con la invitación para esta foto.",
    );
  }
}
export function accountCounts(records: readonly PhotoAccountRecord[]) {
  const withdrawn = records.filter((r) => "withdrawn" in r).length;
  return { active: records.length - withdrawn, withdrawn };
}
