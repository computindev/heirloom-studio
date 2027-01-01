// Local rehearsal only. One operator-controlled edition, independent grants.
// The media can be restored. Its pin and current permissions stay on this host.
import { randomUUID } from "node:crypto";
import { readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  boundedText,
  copy,
  enoughSpace,
  newDirectory,
  regular,
  sha256,
  unchangedFile,
} from "../server/archive/files";
import type { Publication, ReceivingShelf } from "./contract";
import {
  arrival,
  checkHeader,
  index,
  localDirectory,
  readPackage,
  viewingGrant,
} from "./viewing-copy";

const pin = "manifest.sha256";

export async function openRelay(root: string, edition?: string) {
  const home = await localDirectory(resolve(root), !!edition);
  const media = join(home, "media");
  const fresh = !(await readdir(home)).length;
  const expected = fresh ? undefined : await boundedText(home, pin, 64);
  if (edition) {
    const source = await readPackage(
      await localDirectory(resolve(edition), false),
    );
    if (!fresh && source.manifest !== expected) throw Error();
    // Exclusive new directory. Never replace an existing film, pin or database.
    await enoughSpace(home, arrival(source).bytes + 16384);
    await newDirectory(media, async (stage) => {
      await copy(
        await regular(source.dir, index),
        join(stage, index),
        source.manifest,
      );
      for (const f of source.data.files) {
        const dest = join(stage, f.name);
        await copy(await regular(source.dir, f.name), dest, f.sha256);
        await checkHeader(dest, f.name);
      }
      if (fresh)
        await writeFile(join(home, pin), source.manifest, {
          flag: "wx",
          mode: 0o600,
        });
    });
  }
  const item = await readPackage(media);
  if (item.manifest !== (await boundedText(home, pin, 64))) throw Error();
  const checks = new Map<string, () => string>();
  for (const f of item.data.files) {
    const path = await regular(media, f.name);
    const check = unchangedFile(path);
    if ((await sha256(path)) !== f.sha256) throw Error();
    await checkHeader(path, f.name);
    check();
    checks.set(f.name, check);
  }
  const shelf: ReceivingShelf = {
    relay: true,
    folder: media,
    editions: [arrival(item)],
    unavailable: [],
  };
  return {
    home,
    shelf,
    grant(id: string, manifest: string, expires: number) {
      if (id !== item.data.id || manifest !== item.manifest) throw Error();
      for (const check of checks.values()) check();
      return viewingGrant(item.data, randomUUID(), expires);
    },
    file(grant: Publication, name: string) {
      const check = checks.get(name);
      if (
        !check ||
        grant.project !== item.data.id ||
        grant.revision !== item.data.revision ||
        grant.sha256 !==
          item.data.files.find((f) => f.name === "film.mp4")!.sha256
      )
        throw Error();
      return check();
    },
  };
}
export type Relay = Awaited<ReturnType<typeof openRelay>>;
