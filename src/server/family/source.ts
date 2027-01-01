import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { Schema as S } from "effect";
import { FamilyEntries, familyManifestBytes } from "../../family-contribution";

export const familyMarker = ".heirloom-family-local";
const Receipt = S.Struct({
  version: S.Literal(1),
  entries: S.NullOr(FamilyEntries),
});
export function familyReceipt(dir: string) {
  const handle = openSync(
    join(dir, familyMarker),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = fstatSync(handle);
    if (!info.isFile() || info.size > familyManifestBytes) throw Error();
    return S.decodeUnknownSync(Receipt, { onExcessProperty: "error" })(
      JSON.parse(readFileSync(handle, "utf8")),
    );
  } catch {
    throw Error("No se pudo comprobar la ficha de esta carpeta familiar.");
  } finally {
    closeSync(handle);
  }
}
