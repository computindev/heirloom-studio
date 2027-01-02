import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { lstatSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Schema as S } from "effect";
import {
  household,
  uuid,
  type Dashboard,
  type Publication,
  type Screen,
  type Session,
  type VoiceReplay,
} from "./contract";
import {
  defaultPairTitle,
  matchName,
  sameExport,
  uniqueScreen,
  validPairTitle,
} from "./selection";
import type { StudioPairs } from "./studio-pairs";

export const day = 86400000;
const minute = 60000;
export const guestSetupSeconds = 300;
export const secret = () => randomBytes(32).toString("hex");
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");

type Challenge = {
  code: string;
  nonce: string;
  expires: number;
  requested: boolean;
};

export class ReplayRevisionChanged extends Error {}

export function replayGrant(screen: Screen, film: string, revision: number) {
  const grant = screen.grants.find((g) => g.film.id === film);
  if (!grant?.artifactId) throw Error();
  // Unversioned grants begin at zero, including grants with a saved shortcut.
  if (
    (grant.replayRevision ?? 0) !== revision ||
    !Number.isSafeInteger(revision + 1)
  )
    throw new ReplayRevisionChanged();
  return { ...grant, artifactId: grant.artifactId };
}

// One local authority per workspace. The exclusive SQLite lock prevents a
// second service with a stale in-memory permission list from serving copies.
export class House {
  private db: DatabaseSync;
  private screens: readonly Screen[];
  private pending = new Map<string, Challenge>();
  private guests = new Map<string, { until: number; awaiting: boolean }>();

  constructor(
    readonly root: string,
    private now = Date.now,
    state?: "initialize" | "resume",
    readonly pairs?: StudioPairs,
  ) {
    if (state !== "resume")
      mkdirSync(root, { recursive: state !== "initialize", mode: 0o700 });
    if (!lstatSync(root).isDirectory()) throw Error();
    const file = join(root, "access.sqlite");
    if (state === "resume" && !lstatSync(file).isFile()) throw Error();
    this.db = new DatabaseSync(file);
    try {
      this.db.exec("PRAGMA locking_mode=EXCLUSIVE; PRAGMA secure_delete=ON;");
      if (state !== "resume")
        this.db.exec(
          "CREATE TABLE IF NOT EXISTS access(id INTEGER PRIMARY KEY, data TEXT NOT NULL)",
        );
      this.db.exec("BEGIN EXCLUSIVE; COMMIT;");
      const row = this.db.prepare("SELECT data FROM access WHERE id=1").get();
      if (state === "resume" && !row) throw Error();
      this.screens = row
        ? S.decodeUnknownSync(household, { onExcessProperty: "error" })(
            JSON.parse(String(row.data)),
          ).screens
        : [];
      if (state === "initialize" && !row) this.save([]);
      this.cleanup();
      const retained = new Set(
        this.screens.flatMap((s) => s.grants.map((g) => g.film.id)),
      );
      for (const dir of readdirSync(root)) {
        if (S.is(uuid)(dir) && !retained.has(dir)) this.remove(dir);
      }
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  close() {
    this.db.close();
  }

  private remove(id: string) {
    rmSync(join(this.root, id), { recursive: true, force: true });
  }

  private save(screens: readonly Screen[]) {
    const data = S.decodeUnknownSync(household)({ version: 1, screens });
    this.db
      .prepare("INSERT OR REPLACE INTO access VALUES (1, ?)")
      .run(JSON.stringify(data));
    const old = this.screens;
    this.screens = data.screens;
    const retained = new Set(
      this.screens.flatMap((s) => s.grants.map((g) => g.film.id)),
    );
    for (const s of old)
      for (const g of s.grants)
        if (!retained.has(g.film.id)) this.remove(g.film.id);
  }

  private active(screen: Screen) {
    return (
      this.now() < screen.expires &&
      (!screen.guest || this.now() < (this.guests.get(screen.id)?.until ?? 0))
    );
  }

  private available(screen: Screen, keepBusy = false) {
    return {
      ...screen,
      grants: screen.grants.filter((g) => {
        if (g.film.expires <= this.now()) return false;
        if (!g.privatePair) return true;
        const checked = !screen.guest && this.pairs?.available(g);
        return checked === true || (keepBusy && checked === "busy");
      }),
    };
  }

  cleanup() {
    for (const [key, c] of this.pending)
      if (c.expires <= this.now()) this.pending.delete(key);
    for (const [id, { until }] of this.guests)
      if (until <= this.now()) this.guests.delete(id);
    const clean = this.screens
      .filter((s) => this.active(s))
      .map((s) => this.available(s, true));
    if (
      clean.length !== this.screens.length ||
      clean.some((s, i) => s.grants.length !== this.screens[i].grants.length)
    )
      this.save(clean);
  }

  protected displayName(screen: Pick<Screen, "name" | "id">) {
    return screen.name;
  }

  dashboard(): Pick<Dashboard, "screens" | "requests" | "pairs"> {
    this.cleanup();
    return {
      ...(this.pairs ? { pairs: this.pairs.list(this.screens) } : {}),
      screens: this.screens.map(({ digest: _, ...s }) => ({
        ...s,
        name: this.displayName(s),
        ...(this.guests.get(s.id)?.awaiting ? { awaitingGuest: true } : {}),
      })),
      requests: [...this.pending.values()]
        .filter((c) => c.requested)
        .map((c) => c.code),
    };
  }

  private grantsForEdit(id: string) {
    const s = this.screens.find((s) => s.id === id);
    if (!s || !this.active(s)) throw Error();
    return this.available(s, true).grants;
  }

  screen(id: string) {
    const s = this.screens.find((s) => s.id === id);
    if (!s || !this.active(s)) throw Error();
    return this.available(s);
  }

  private paired(token: string) {
    const key = digest(token);
    const s = this.screens.find((s) => s.digest === key);
    return s && this.active(s) ? this.available(s) : undefined;
  }

  // The manager can prepare a guest copy while the HDMI tab is hidden.
  // Media and progress require a receiver check-in after approval.
  authenticate(token: string) {
    const screen = this.paired(token);
    return screen && !this.guests.get(screen.id)?.awaiting ? screen : undefined;
  }

  known(token: string) {
    return this.pending.has(digest(token)) || !!this.paired(token);
  }

  session(token: string): Session {
    const screen = this.paired(token);
    if (screen) {
      if (screen.guest)
        this.guests.set(screen.id, {
          until: this.now() + 20_000,
          awaiting: false,
        });
      return {
        state: "ready",
        name: this.displayName(screen),
        guest: screen.guest,
        films: screen.grants.map((g) => g.film),
      };
    }
    this.cleanup();
    const key = digest(token);
    let challenge = this.pending.get(key);
    if (!challenge) {
      if (this.pending.size >= 128) throw Error();
      const issued = new Set([...this.pending.values()].map((c) => c.code));
      let code: string;
      do {
        code = String(randomInt(1000000)).padStart(6, "0");
      } while (issued.has(code));
      challenge = {
        code,
        nonce: secret(),
        expires: this.now() + 5 * minute,
        requested: false,
      };
      this.pending.set(key, challenge);
    }
    const { code, nonce, expires, requested } = challenge;
    return {
      state: "pair",
      code,
      nonce,
      requested,
      seconds: Math.ceil((expires - this.now()) / 1000),
    };
  }

  request(nonce: string) {
    this.cleanup();
    const challenge = [...this.pending.values()].find((c) => c.nonce === nonce);
    if (!challenge) throw Error();
    challenge.requested = true;
    return challenge.code;
  }

  approve(code: string, name: string, guest: boolean) {
    this.cleanup();
    const entry = [...this.pending].find(([, c]) => c.code === code);
    if (!entry || !name.trim()) throw Error();
    const id = randomUUID();
    this.save([
      ...this.screens,
      {
        id,
        digest: entry[0],
        name: name.trim(),
        guest,
        grants: [],
        expires: this.now() + (guest ? 2 * 60 * minute : 365 * day),
      },
    ]);
    this.pending.delete(entry[0]);
    if (guest)
      this.guests.set(id, {
        until: this.now() + guestSetupSeconds * 1000,
        awaiting: true,
      });
    return id;
  }

  revoke(id: string) {
    this.save(this.screens.filter((s) => s.id !== id));
    this.guests.delete(id);
  }

  private update(id: string, grants: readonly Publication[]) {
    this.save(this.screens.map((s) => (s.id === id ? { ...s, grants } : s)));
  }

  canPublish(
    id: string,
    selection: Pick<
      Publication,
      "sha256" | "project" | "revision" | "artifactId"
    >,
  ) {
    const screen = this.screen(id);
    if (screen.grants.some((g) => sameExport(g, selection))) throw Error();
    return screen;
  }

  publish(id: string, grant: Publication) {
    try {
      // Preparing an MP4 can take minutes. Merge only into the current grants.
      this.canPublish(id, grant);
      if (grant.film.expires <= this.now()) throw Error();
      const retained = this.grantsForEdit(id);
      if (
        grant.privatePair &&
        retained.some((g) => matchName(g.film.title, grant.film.title))
      )
        throw Error();
      this.update(id, [grant, ...retained]);
    } catch (error) {
      this.remove(grant.film.id);
      throw error;
    }
  }

  showPair(id: string, choice: string, title = defaultPairTitle) {
    this.cleanup();
    const screen = this.screen(id);
    if (!this.pairs || screen.guest || !uniqueScreen(this.screens, screen.name))
      throw Error();
    if (
      !validPairTitle(title) ||
      this.grantsForEdit(id).some((g) => matchName(g.film.title, title))
    )
      throw Error();
    const grant = this.pairs.grant(
      choice,
      Math.min(this.now() + day, screen.expires),
      title,
    );
    if (
      this.screens.some((s) =>
        s.grants.some((g) => g.privatePair && g.project === grant.project),
      )
    )
      throw Error();
    this.publish(id, grant);
  }

  withdraw(id: string, film: string) {
    this.update(
      id,
      this.grantsForEdit(id).filter((g) => g.film.id !== film),
    );
  }

  voiceReplay(
    id: string,
    film: string,
    replay: VoiceReplay | null,
    revision: number,
  ) {
    const screen = this.screen(id);
    const grant = replayGrant(screen, film, revision);
    if (
      replay &&
      (replay.start >= replay.end || replay.end > grant.film.frames)
    )
      throw Error();
    const { voiceReplay: _, ...info } = grant.film;
    this.update(
      id,
      this.grantsForEdit(id).map((g) =>
        g.film.id === film
          ? {
              ...g,
              replayRevision: revision + 1,
              film: replay ? { ...info, voiceReplay: replay } : info,
            }
          : g,
      ),
    );
  }

  progress(id: string, film: string, position: number, order: number) {
    const { grants } = this.screen(id);
    const current = grants.find((g) => g.film.id === film)?.film;
    if (!current || position > current.frames) throw Error();
    // Late responses and retries must never undo a more recent backwards seek.
    if (order <= (current.order ?? 0)) return;
    this.update(
      id,
      this.grantsForEdit(id).map((g) =>
        g.film.id === film ? { ...g, film: { ...g.film, position, order } } : g,
      ),
    );
  }
}
