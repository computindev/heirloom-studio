import { randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import { join } from "node:path";
import {
  pairPins,
  readPair,
  type PairPin,
} from "../server/media/private-pairs";
import type { Publication, Screen } from "./contract";
import { validPairTitle } from "./selection";

function verified(root: string, pin: PairPin) {
  const pair = readPair(root, pin.id);
  if (
    !pair ||
    pair.sha256 !== pin.sha256 ||
    pair.number !== pin.number ||
    pair.frames !== pin.frames
  )
    throw Error();
  return pair.bytes;
}

function reference(grant: Publication) {
  if (!grant.privatePair) throw Error();
  return {
    id: grant.project,
    number: grant.privatePair,
    sha256: grant.sha256,
    frames: grant.film.frames,
  };
}

// Only the Studio host knows where the shelf lives. The manager receives a
// single-use choice for each ungranted copy, never a path or a film ID.
export class StudioPairs {
  private choices = new Map<string, PairPin>();
  private checked = new Set<string>();
  private stamp = "";
  constructor(private root: string) {}

  list(screens: readonly Screen[]) {
    try {
      const granted = new Set(
        screens.flatMap((s) =>
          s.grants.filter((g) => g.privatePair).map((g) => g.project),
        ),
      );
      const existing = new Map(
        [...this.choices].map(([choice, pin]) => [JSON.stringify(pin), choice]),
      );
      this.choices.clear();
      return pairPins(this.root)
        .filter((p) => !granted.has(p.id))
        .map((pin) => {
          const choice = existing.get(JSON.stringify(pin)) ?? randomUUID();
          this.choices.set(choice, pin);
          return { choice, number: pin.number, frames: pin.frames };
        });
    } catch {
      this.choices.clear();
      return null;
    }
  }

  grant(choice: string, expires: number, title: string): Publication {
    const pin = this.choices.get(choice);
    if (!pin || !validPairTitle(title)) throw Error();
    // Consume before publishing. A delayed click from another tab cannot
    // reauthorize this copy after withdrawal, expiry or a service restart.
    this.choices.delete(choice);
    verified(this.root, pin);
    return {
      project: pin.id,
      privatePair: pin.number,
      sha256: pin.sha256,
      revision: 1,
      film: {
        id: randomUUID(),
        revision: 1,
        title,
        position: 0,
        frames: pin.frames,
        cover: 0,
        subtitles: false,
        chapters: [],
        expires,
      },
    };
  }

  available(grant: Publication) {
    try {
      if (
        grant.artifactId ||
        grant.captionSha256 ||
        grant.rendition ||
        grant.revision !== 1 ||
        grant.film.revision !== 1 ||
        !validPairTitle(grant.film.title) ||
        grant.film.chapters.length ||
        grant.film.cover !== 0 ||
        grant.film.subtitles ||
        grant.film.captionLanguage ||
        grant.film.voiceReplay
      )
        return false;
      const pin = reference(grant);
      const file = join(this.root, "private-pairs.sqlite");
      const stamp = [file, file + "-wal"]
        .map((path) => {
          const stat = statSync(path, { bigint: true, throwIfNoEntry: false });
          return (
            stat &&
            [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join(
              "/",
            )
          );
        })
        .join(":");
      if (stamp !== this.stamp) {
        this.checked.clear();
        this.stamp = stamp;
      }
      const row = pairPins(this.root, pin.id)[0];
      if (
        !row ||
        row.number !== pin.number ||
        row.sha256 !== pin.sha256 ||
        row.frames !== pin.frames
      )
        return false;
      // A changed database can contain damaged bytes under an unchanged pin.
      // Hash once after a change, never hold an MP4 between session polls.
      if (!this.checked.has(grant.film.id)) {
        verified(this.root, pin);
        this.checked.add(grant.film.id);
      }
      return true;
    } catch (error) {
      // Another local owner may be writing a large film. Deny this read,
      // but never mistake a transient SQLite BUSY/LOCKED result for removal.
      const code = (error as { errcode?: number })?.errcode;
      return code !== undefined && [5, 6].includes(code & 255)
        ? ("busy" as const)
        : false;
    }
  }

  bytes(grant: Publication) {
    return verified(this.root, reference(grant));
  }
}
