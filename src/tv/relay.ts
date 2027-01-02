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
import type { Publication, ReceivingShelf, Screen } from "./contract";
import { House } from "./house";
import {
  arrival,
  checkHeader,
  index,
  localDirectory,
  readPackage,
  viewingGrant,
} from "./viewing-copy";

const pin = "manifest.sha256";

export class MissingRelayState extends Error {}

const nameKey = (name: string) =>
  name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("es");

class RelayHouse extends House {
  private labels = new Map<string, string>();

  constructor(root: string) {
    super(root, Date.now, "resume");
    // Older trials allowed the same name twice. Show a matching, stable
    // reference on each TV and in every manager control, without renaming it.
    const { screens } = this.dashboard();
    const counts = new Map<string, number>();
    for (const { name } of screens) {
      const key = nameKey(name);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const { name, id } of screens) {
      if (counts.get(nameKey(name)) === 1) continue;
      const base = name + " · " + id.slice(0, 8);
      let label = base;
      for (let n = 2; counts.has(nameKey(label)); n++) label = base + "-" + n;
      this.labels.set(id, label);
      counts.set(nameKey(label), 1);
    }
  }

  protected override displayName(screen: Pick<Screen, "name" | "id">) {
    return this.labels.get(screen.id) ?? screen.name;
  }

  override approve(code: string, name: string, guest: boolean) {
    const key = nameKey(name);
    if (
      guest ||
      !key ||
      this.dashboard().screens.some(
        (s) =>
          nameKey(s.name) === key || nameKey(this.screen(s.id).name) === key,
      )
    )
      throw Error();
    return super.approve(code, name.trim(), false);
  }
}

export async function openRelay(root: string, edition?: string) {
  const home = await localDirectory(resolve(root), !!edition);
  const media = join(home, "media");
  const fresh = !(await readdir(home)).length;
  const state = join(home, ".relay");
  const openHouse = () => new RelayHouse(state);
  let expected: string | undefined;
  if (!fresh) {
    try {
      expected = await boundedText(home, pin, 64);
      await regular(state, "access.sqlite");
      // Check for the actual permission record before staging a recovery.
      openHouse().close();
    } catch (error) {
      // A busy SQLite store can still have a running operator.
      if ((error as { errcode?: number }).errcode === 5) throw error;
      throw new MissingRelayState();
    }
  }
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
      if (fresh) {
        new House(state, Date.now, "initialize").close();
        await writeFile(join(home, pin), source.manifest, {
          flag: "wx",
          mode: 0o600,
        });
      }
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
    openHouse,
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
