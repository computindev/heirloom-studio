import {
  closeSync,
  constants,
  fchmodSync,
  lstatSync,
  openSync,
  realpathSync,
} from "node:fs";
import { join } from "node:path";

export function privateDatabaseFile(
  root: string,
  name: "private-years.sqlite" | "private-pairs.sqlite",
  write: boolean,
) {
  const path = join(root, name);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat && !write) return;
  if (stat && (!stat.isFile() || stat.nlink !== 1))
    throw Error("Archivo privado no válido.");
  if (write) {
    const fd = openSync(
      path,
      constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW,
      0o600,
    );
    try {
      fchmodSync(fd, 0o600);
    } finally {
      closeSync(fd);
    }
  }
  if (realpathSync(path) !== path) throw Error("Ruta privada no válida.");
  return path;
}
