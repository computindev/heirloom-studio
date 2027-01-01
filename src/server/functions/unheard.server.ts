import { Schema as S } from "effect";
import type { Project } from "../../schemas/commands";
import type { DatabaseSync } from "node:sqlite";
import { statSync } from "node:fs";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { hash } from "../editorial/bounds";
import { unheard, type DismissedPassage } from "../editorial/unheard";
import { readStore, writeStore, readRow } from "../editorial/year-store";
import {
  findProject,
  matchesCurrentPublishedEdit,
  mediaFile,
  root,
} from "../jobs/db";
import { placeReply } from "../../keep-reply";
import { published, verify } from "../chapters/films";
import { library } from "../chapters/store";
import { canSuggestVoice } from "../../library-finder-contract";
import { ProjectId } from "../editorial/years";
import { local } from "./local.server";

const digest = S.String.check(S.isPattern(/^[a-f0-9]{64}$/));
const Change = S.Union([
  S.Struct({
    kind: S.Literal("choose"),
    album: S.Union([
      S.Struct({
        projectId: ProjectId,
        catalog: digest,
        movieId: S.NonEmptyString,
      }),
      S.Null,
    ]),
    version: S.Natural,
  }),
  S.Struct({
    kind: S.Literals(["dismiss", "restore", "another"]),
    version: S.Natural,
    key: digest,
  }),
]);
export type VoiceChange = typeof Change.Type;
// Keep only the passages declined in the current opt-in. At the limit the
// family can undo its last dismissal or clear the preference.
const dismissalLimit = 32;
const Dismissals = S.Struct({
  hidden: S.NullOr(digest),
  passages: S.Array(
    S.Struct({
      sourceHash: S.NonEmptyString,
      inFrame: S.Natural,
      outFrame: S.Natural,
    }),
  ).check(S.isMaxLength(dismissalLimit)),
});
type Preference = {
  version: number;
  project: string | null;
  catalog: string | null;
  hidden: string | null;
  passages: readonly DismissedPassage[];
};
const initial: Preference = {
  version: 0,
  project: null,
  catalog: null,
  hidden: null,
  passages: [],
};
function preference(db?: DatabaseSync) {
  if (
    !db
      ?.prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='voice_suggestion'",
      )
      .get()
  )
    return initial;
  const row = db
    .prepare(
      "SELECT version,project,catalog,dismissed FROM voice_suggestion WHERE id=1",
    )
    .get();
  if (!row) return initial;
  const { dismissed, ...scope } = S.decodeUnknownSync(
    S.Struct({
      version: S.Natural,
      project: S.NullOr(ProjectId),
      catalog: S.NullOr(digest),
      dismissed: S.NullOr(S.String),
    }),
  )(row);
  // The original preference stored just the opaque passage key.
  if (dismissed === null || S.is(digest)(dismissed))
    return { ...scope, hidden: dismissed, passages: [] };
  try {
    return {
      ...scope,
      ...S.decodeUnknownSync(Dismissals)(JSON.parse(dismissed)),
    };
  } catch {
    throw Error("No se pudo leer la preferencia de voz guardada.");
  }
}

function available(
  projectId: string,
  consent: string,
  db: DatabaseSync,
  p = findProject(projectId),
) {
  if (
    !p ||
    p.id !== projectId ||
    !canSuggestVoice(p) ||
    !p.output?.receipt ||
    !p.edl ||
    !p.catalog ||
    p.edl.catalogHash !== consent ||
    !matchesCurrentPublishedEdit(p)
  )
    return;
  const film = {
    projectId,
    revision: p.revision,
    movieId: p.output.id,
    sha256: p.output.receipt.final.sha256,
  };
  library(root, false, (store) => published(store, film));
  const catalog = p.catalog.clips;
  const cuts = p.edl.acts.flat();
  const excluded = new Set(
    readRow(projectId, db)
      .state.entries.filter((n) => n.exclude)
      .map((n) => n.sourceHash),
  );
  for (const c of catalog) {
    if (
      p.evidence?.[c.clipId]?.provider === "fixture" ||
      Object.hasOwn(p.indexErrors ?? {}, c.clipId)
    )
      excluded.add(c.sourceHash);
  }
  return (dismissed: readonly DismissedPassage[]) => {
    const moment = unheard(
      catalog,
      cuts,
      excluded,
      (clip) => {
        try {
          const path = mediaFile(p, clip.proxyId);
          if (!path || !path.endsWith(".mp4")) return false;
          const stat = statSync(path);
          return stat.isFile() && stat.size > 0;
        } catch {
          return false;
        }
      },
      dismissed,
    );
    if (!moment) return;
    const index = catalog.findIndex((c) => c.clipId === moment.clipId);
    const clip = catalog[index];
    // A change to the film title should expire an old player without
    // bringing back the same recording the owner already dismissed.
    const key = hash([
      projectId,
      clip.sourceHash,
      moment.inFrame,
      moment.outFrame,
    ]);
    const clipSnapshot = hash(clip);
    return {
      passage: {
        sourceHash: clip.sourceHash,
        inFrame: moment.inFrame,
        outFrame: moment.outFrame,
      },
      hit: {
        ...moment,
        ...film,
        key,
        playback: hash([film, key, clipSnapshot]),
        clipSnapshot,
        clipNumber: index + 1,
      },
    };
  };
}
function selection(
  db: DatabaseSync | undefined,
  pref: Preference,
  p?: Project,
) {
  const { version, project, catalog, hidden } = pref;
  let passages = pref.passages;
  let restorable: string | null = null;
  let candidate;
  try {
    if (db && project && catalog) {
      const pick = available(project, catalog, db, p);
      if (pick && hidden) {
        // Reversing a dismissal may only reveal that very passage. A new
        // edit, proxy or exclusion can change the winner under the old key.
        const old = pick(passages.slice(0, -1));
        if (old?.hit.key === hidden) {
          restorable = hidden;
          // A legacy digest can only advance after identifying its frames.
          if (!passages.length) passages = [old.passage];
        }
      }
      if (pick && passages.length < dismissalLimit) {
        if (!hidden || passages.length) candidate = pick(passages);
      }
    }
  } catch {
    // A missing recording or damaged publication must leave the off switch usable.
  }
  const hit = candidate?.hit;
  return {
    passages,
    passage: candidate?.passage,
    candidateToken: hit?.playback,
    view: {
      version,
      project,
      catalog,
      hidden: restorable,
      paused: !!hidden,
      suggestion:
        hit && !hidden
          ? { ...hit, playback: hash([version, hit.playback]) }
          : null,
      another:
        hit && hidden ? hash(["another", version, hidden, hit.playback]) : null,
    },
  };
}
function owner() {
  local(getRequest());
  setResponseHeader("Cache-Control", "private, no-store");
}
export function readVoiceIdea() {
  owner();
  return readStore(root, (db) => selection(db, preference(db)).view);
}
export function changeVoiceIdea(input: unknown) {
  owner();
  const action = S.decodeUnknownSync(Change, { onExcessProperty: "error" })(
    input,
  );
  return writeStore(root, (db) => {
    const before = preference(db);
    if (action.version !== before.version) return null;
    const next = { ...before, version: before.version + 1 };
    if (action.kind === "choose") {
      const album = action.album;
      if (album) {
        const p = findProject(album.projectId);
        if (
          !p ||
          p.id !== album.projectId ||
          !canSuggestVoice(p) ||
          p.output?.id !== album.movieId ||
          p.edl?.catalogHash !== album.catalog
        )
          return null;
        if (!matchesCurrentPublishedEdit(p))
          return { missingEdit: true } as const;
      }
      next.project = album?.projectId ?? null;
      next.catalog = album?.catalog ?? null;
      if (next.project !== before.project || next.catalog !== before.catalog) {
        next.hidden = null;
        next.passages = [];
      }
    } else {
      const current = selection(db, before);
      if (action.kind === "restore") {
        if (current.view.hidden !== action.key) return null;
        next.hidden = null;
        next.passages = current.passages.slice(0, -1);
      } else if (action.kind === "another") {
        if (current.view.another !== action.key) return null;
        next.hidden = null;
        next.passages = current.passages;
      } else {
        if (current.view.suggestion?.key !== action.key || !current.passage)
          return null;
        next.hidden = action.key;
        next.passages = [...current.passages, current.passage];
      }
    }
    const { view: result, candidateToken } = selection(db, next);
    if (action.kind === "restore" && result.suggestion?.key !== action.key)
      return null;
    if (
      action.kind === "another" &&
      (!candidateToken ||
        hash(["another", before.version, before.hidden, candidateToken]) !==
          action.key)
    )
      return null;
    db.exec(`CREATE TABLE IF NOT EXISTS voice_suggestion (
      id INTEGER PRIMARY KEY CHECK (id=1), version INTEGER NOT NULL, project TEXT, catalog TEXT, dismissed TEXT)`);
    db.prepare("INSERT OR REPLACE INTO voice_suggestion VALUES(1,?,?,?,?)").run(
      next.version,
      next.project,
      next.catalog,
      next.passages.length
        ? JSON.stringify({ hidden: next.hidden, passages: next.passages })
        : next.hidden,
    );
    return result;
  });
}
// A Home preview must still be the authorized selection after encoding.
// Normal owner previews in Clips are independent of Home.
export function currentVoicePassage(
  playback: string,
  projectId: string,
  clipId: string,
  from: number,
  to: number,
) {
  return readStore(root, (db) => {
    const hit = selection(db, preference(db)).view.suggestion;
    return (
      !!hit &&
      hit.playback === playback &&
      hit.projectId === projectId &&
      hit.clipId === clipId &&
      hit.inFrame === from &&
      hit.outFrame === to
    );
  });
}

// The Home handoff carries only an opaque playback selection. Re-read consent
// after hashing the actual movie in case the owner withdrew it in another tab.
export async function reviewVoiceReply(input: unknown) {
  owner();
  const playback = S.decodeUnknownSync(digest)(input);
  const current = (p?: Project) =>
    readStore(root, (db) => selection(db, preference(db), p).view.suggestion);
  const before = current();
  if (before?.playback !== playback) return null;
  try {
    const check = await verify(root, [before]);
    const p = findProject(before.projectId);
    if (!p?.edl || p.proposalId || p.stories?.length) return null;
    const hit = current(p);
    if (hit?.playback !== playback) return null;
    const { clipId, inFrame, outFrame } = hit;
    const placement = placeReply(p, { clipId, inFrame, outFrame });
    check();
    return {
      placement,
      projectId: p.id,
      revision: p.revision,
      catalog: p.edl.catalogHash,
      movieId: hit.movieId,
      sha256: hit.sha256,
      clipNumber: hit.clipNumber,
    };
  } catch {
    return null;
  }
}
