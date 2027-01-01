import { Schema as S } from "effect";
import type { Project } from "../../schemas/commands";
import type { DatabaseSync } from "node:sqlite";
import { statSync } from "node:fs";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { hash } from "../editorial/bounds";
import { unheard } from "../editorial/unheard";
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
    kind: S.Literals(["dismiss", "restore"]),
    version: S.Natural,
    key: digest,
  }),
]);
export type VoiceChange = typeof Change.Type;
type Preference = {
  version: number;
  project: string | null;
  catalog: string | null;
  dismissed: string | null;
};
const initial: Preference = {
  version: 0,
  project: null,
  catalog: null,
  dismissed: null,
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
  return row
    ? S.decodeUnknownSync(
        S.Struct({
          version: S.Natural,
          project: S.Union([ProjectId, S.Null]),
          catalog: S.Union([digest, S.Null]),
          dismissed: S.Union([digest, S.Null]),
        }),
      )(row)
    : initial;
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
  const moment = unheard(catalog, p.edl.acts.flat(), excluded, (clip) => {
    try {
      const path = mediaFile(p, clip.proxyId);
      if (!path || !path.endsWith(".mp4")) return false;
      const stat = statSync(path);
      return stat.isFile() && stat.size > 0;
    } catch {
      return false;
    }
  });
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
    ...moment,
    ...film,
    key,
    playback: hash([film, key, clipSnapshot]),
    clipSnapshot,
    clipNumber: index + 1,
  };
}
function view(db: DatabaseSync | undefined, pref: Preference, p?: Project) {
  const { version, project } = pref;
  let current;
  try {
    if (db && project && pref.catalog)
      current = available(project, pref.catalog, db, p);
  } catch {
    // A missing recording or damaged publication must leave the off switch usable.
  }
  const hidden = current && pref.dismissed === current.key;
  return {
    version,
    project,
    catalog: pref.catalog,
    suggestion:
      current && !hidden
        ? { ...current, playback: hash([version, current.playback]) }
        : null,
    hidden: current && hidden ? current.key : null,
  };
}
function owner() {
  local(getRequest());
  setResponseHeader("Cache-Control", "private, no-store");
}
export function readVoiceIdea() {
  owner();
  return readStore(root, (db) => view(db, preference(db)));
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
      if (next.project !== before.project || next.catalog !== before.catalog)
        next.dismissed = null;
    } else {
      const current = view(db, before);
      if (action.kind === "restore") {
        if (current.hidden !== action.key) return null;
        next.dismissed = null;
      } else {
        if (current.suggestion?.key !== action.key) return null;
        next.dismissed = action.key;
      }
    }
    db.exec(`CREATE TABLE IF NOT EXISTS voice_suggestion (
      id INTEGER PRIMARY KEY CHECK (id=1), version INTEGER NOT NULL, project TEXT, catalog TEXT, dismissed TEXT)`);
    db.prepare("INSERT OR REPLACE INTO voice_suggestion VALUES(1,?,?,?,?)").run(
      next.version,
      next.project,
      next.catalog,
      next.dismissed,
    );
    return view(db, next);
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
    const hit = view(db, preference(db)).suggestion;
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
    readStore(root, (db) => view(db, preference(db), p).suggestion);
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
