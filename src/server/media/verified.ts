import { lstatSync, realpathSync } from "node:fs";
import { sha256 } from "../archive/files";

function stamp(path: string) {
  const file = lstatSync(path, { bigint: true });
  if (!file.isFile() || !file.size || realpathSync(path) !== path)
    throw Error("Archivo no disponible.");
  return [file.dev, file.ino, file.size, file.ctimeNs, file.mtimeNs].join("-");
}

export function unchangedFile(path: string) {
  const before = stamp(path);
  return () => {
    if (stamp(path) !== before) throw Error("El archivo cambió.");
    return path;
  };
}

// Hash large movies outside the SQLite lock. Recheck the same file identity
// and content-change timestamp immediately before committing the decision.
export async function verifiedFile(path: string, expected: string) {
  const recheck = unchangedFile(path);
  if ((await sha256(path)) !== expected) throw Error("El archivo cambió.");
  return recheck;
}
