import {
  closeSync,
  constants,
  fstatSync,
  existsSync,
  openSync,
  readFileSync,
  readdirSync,
  readSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { createHash } from "node:crypto";
import type { Project } from "../../schemas/commands";
import { hash } from "../editorial/bounds";
import { basename, join } from "node:path";
import { Schema as S } from "effect";
import {
  FamilyEntries,
  familyFileBytes,
  familyLimit,
  familyManifestBytes,
  type FamilyEntry,
} from "../../family-contribution";

export const familyMarker = ".heirloom-family-local";
export const familyStoredName =
  /^[0-9a-f]{64}\.(?:jpg|jpeg|png|webp|mp4|m4v|mov|webm|mkv)$/;
const storedNames = S.Array(
  S.String.check(S.isPattern(familyStoredName)),
).check(
  S.isMaxLength(familyLimit),
  S.makeFilter(
    (names) =>
      new Set(names.map((name) => name.split(".")[0])).size === names.length,
  ),
);
const Receipt = S.Struct({
  version: S.Literal(1),
  entries: S.NullOr(FamilyEntries),
  files: S.optionalKey(storedNames),
});
export function familyReceipt(dir: string) {
  let handle: number | undefined;
  try {
    handle = openSync(
      join(dir, familyMarker),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const info = fstatSync(handle);
    if (!info.isFile() || info.size > familyManifestBytes) throw Error();
    return S.decodeUnknownSync(Receipt, { onExcessProperty: "error" })(
      JSON.parse(readFileSync(handle, "utf8")),
    );
  } catch {
    throw Error("No se pudo comprobar la ficha de esta carpeta familiar.");
  } finally {
    if (handle !== undefined) closeSync(handle);
  }
}

export function familyBatchLabel(
  files: readonly string[],
  entries: readonly FamilyEntry[],
) {
  return (
    "Aportes familiares " +
    hash([
      [...files].sort(),
      [...entries].sort((a, b) => a.sourceHash.localeCompare(b.sourceHash)),
    ]).slice(0, 16)
  );
}

export const managedFamilyLabel = /^Aportes familiares [a-f0-9]{16}$/;
export function isFamilyDirectory(dir: string) {
  return (
    managedFamilyLabel.test(basename(dir)) ||
    existsSync(join(dir, familyMarker))
  );
}
function filesForHashes(dir: string, hashes: readonly string[]) {
  const available = readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && familyStoredName.test(f.name))
    .map((f) => f.name);
  return hashes.map((sum) => {
    const matches = available.filter((f) => f.split(".")[0] === sum);
    if (matches.length !== 1)
      throw Error(
        "Falta un original familiar o hay dos archivos para la misma huella.",
      );
    return matches[0];
  });
}
export function recoveredFamilyFiles(
  dir: string,
  p: Pick<Project, "familyFiles" | "catalog" | "archive">,
) {
  if (p.familyFiles) return p.familyFiles;
  if (!p.archive?.originalHashes || !p.catalog) return;
  const allowed = new Set(p.archive.originalHashes);
  const hashes = p.catalog.clips.map((c) => c.sourceHash);
  if (hashes.some((sum) => !allowed.has(sum)))
    throw Error("Falta un original recuperado.");
  return filesForHashes(dir, hashes);
}
export function familyInventory(
  dir: string,
  recoveredFiles?: readonly string[],
) {
  const receipt = familyReceipt(dir);
  // Old receipts carried only digests. Inferred extensions must reproduce the managed folder identity.
  const files = S.decodeUnknownSync(storedNames)(
    recoveredFiles ??
      receipt.files ??
      filesForHashes(
        dir,
        (receipt.entries ?? []).map((e) => e.sourceHash),
      ),
  );
  if (!files.length)
    throw Error("Esta carpeta no contiene originales familiares aprobados.");
  if (
    basename(dir).startsWith("Aportes familiares ") &&
    (!receipt.entries ||
      files.length !== receipt.entries.length ||
      familyBatchLabel(files, receipt.entries) !== basename(dir))
  )
    throw Error(
      "La carpeta familiar cambió. Vuelve a revisar las fichas y los originales.",
    );
  return { files, entries: receipt.entries };
}

export function verifiedFamilyBytes(dir: string, name: string) {
  if (!familyStoredName.test(name))
    throw Error("Esta referencia familiar no es válida.");
  const bad = () =>
    Error(
      "Falta un original familiar o su contenido cambió. Recupera los bytes aprobados o desmarca ese aporte.",
    );
  let handle: number | undefined;
  try {
    handle = openSync(
      join(dir, name),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const info = fstatSync(handle);
    if (!info.isFile() || info.size < 1 || info.size > familyFileBytes)
      throw bad();
    const bytes = Buffer.allocUnsafe(info.size);
    for (let at = 0; at < bytes.length;) {
      const n = readSync(handle, bytes, at, bytes.length - at, at);
      if (!n) throw bad();
      at += n;
    }
    if (
      fstatSync(handle).size !== info.size ||
      createHash("sha256").update(bytes).digest("hex") !== name.split(".")[0]
    )
      throw bad();
    return bytes;
  } catch {
    throw bad();
  } finally {
    if (handle !== undefined) closeSync(handle);
  }
}

export function stageFamilyOriginals(
  dir: string,
  tmp: string,
  files: readonly string[],
  signal: AbortSignal,
) {
  S.decodeUnknownSync(storedNames)(files);
  const stage = join(tmp, "aportes");
  mkdirSync(stage, { mode: 0o700 });
  for (const name of files) {
    signal.throwIfAborted();
    writeFileSync(join(stage, name), verifiedFamilyBytes(dir, name), {
      flag: "wx",
      mode: 0o600,
    });
  }
  return stage;
}
