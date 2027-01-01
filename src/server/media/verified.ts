import { sha256, unchangedFile } from "../archive/files";
export { unchangedFile } from "../archive/files";

// Hash large movies outside the SQLite lock. Recheck the same file identity
// and content-change timestamp immediately before committing the decision.
export async function verifiedFile(path: string, expected: string) {
  const recheck = unchangedFile(path);
  if ((await sha256(path)) !== expected) throw Error("El archivo cambió.");
  return recheck;
}
