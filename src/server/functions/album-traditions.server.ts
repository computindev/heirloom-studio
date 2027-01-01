import type { DatabaseSync } from "node:sqlite";
import { Schema as S } from "effect";
import { hash } from "../editorial/bounds";
import { initialized, readRow, readStore } from "../editorial/year-store";
import { NoteError, ProjectId, yearLabel } from "../editorial/years";
import { isConfirmedNote } from "../../year-date";
import { get, root } from "../jobs/db";

export function participatingAlbum(id: string, db: DatabaseSync) {
  const { state, revision } = readRow(id, db);
  if (!state.albumEvents?.length) return;
  const project = get(id);
  const catalog = project.catalog;
  if (!catalog || catalog.projectId !== id) return;
  const allowed = new Set(state.albumEvents);
  const notes = state.entries.flatMap((note) => {
    if (!note.event || !isConfirmedNote(note) || !allowed.has(note.sourceHash))
      return [];
    const index = catalog.clips.findIndex(
      (clip) => clip.sourceHash === note.sourceHash,
    );
    if (index < 0) return [];
    const clip = catalog.clips[index];
    const label = yearLabel(note.event);
    const event = label.toLowerCase();
    if (state.dismissed.includes(hash([id, "event", event]))) return [];
    return [
      {
        event,
        label,
        source: {
          album: project.name,
          projectId: id,
          sourceHash: note.sourceHash,
          clipNumber: index + 1,
          thumbnail: clip.keyframeIds[1] ?? clip.keyframeIds[0],
          year: note.year,
          month: note.month,
          day: note.day,
          evidence: note.evidence,
        },
      },
    ];
  });
  return {
    id,
    project,
    notes,
    revision,
    home: state.home,
    openedFollowups: state.openedFollowups,
    dismissed: state.dismissed,
  };
}

export type Album = NonNullable<ReturnType<typeof participatingAlbum>>;
export function disputedSources(current: Album, peer: Album) {
  // Two authorized versions of one original can disagree. Using a different
  // photo for the other half does not resolve that original's disputed date.
  const peerSources = new Map(
    peer.notes.map(({ source }) => [source.sourceHash, source]),
  );
  const disputed = new Set<string>();
  for (const { source } of current.notes) {
    const other = peerSources.get(source.sourceHash);
    if (
      other &&
      (source.year !== other.year ||
        (source.month && other.month && source.month !== other.month) ||
        (source.day && other.day && source.day !== other.day))
    )
      disputed.add(source.sourceHash);
  }
  return disputed;
}

export function albumEventId(a: string, b: string, event: string) {
  return hash([
    "album-event",
    ...[a, b].sort((x, y) => x.localeCompare(y)),
    event,
  ]);
}

export function comparePair(current: Album, peer: Album, requestedId?: string) {
  const disputed = disputedSources(current, peer);
  const pair = [current, peer].sort((a, b) => a.id.localeCompare(b.id));
  for (const a of pair[0].notes) {
    if (disputed.has(a.source.sourceHash)) continue;
    const id = albumEventId(current.id, peer.id, a.event);
    if (requestedId && id !== requestedId) continue;
    if (current.dismissed.includes(id) || peer.dismissed.includes(id)) continue;
    const b = pair[1].notes.find(
      (n) =>
        !disputed.has(n.source.sourceHash) &&
        n.event === a.event &&
        n.source.year !== a.source.year &&
        n.source.sourceHash !== a.source.sourceHash,
    );
    if (b) {
      const sources = [a.source, b.source].sort((x, y) => x.year - y.year);
      return {
        id,
        label: a.label,
        peer: peer.id,
        review: hash([id, current.revision, peer.revision, sources]),
        sources,
      };
    }
  }
  return null;
}

export function firstAlbumTradition(input: unknown) {
  const id = S.decodeUnknownSync(ProjectId)(input);
  return readStore(root, (db) => {
    if (!db || !initialized(db)) return null;
    db.exec("BEGIN");
    const current = participatingAlbum(id, db);
    if (!current?.notes.length) return null;
    const peers = db.prepare(`SELECT project FROM memories WHERE project != ?
      AND CASE WHEN json_valid(data) THEN json_array_length(data,'$.albumEvents') > 0 END
      ORDER BY project`);
    for (const row of peers.iterate(id)) {
      try {
        const peer = participatingAlbum(String(row.project), db);
        const idea = peer && comparePair(current, peer);
        if (idea) return idea;
      } catch {
        // A missing album or unreadable private notebook cannot supply evidence.
      }
    }
    return null;
  });
}

// The request names the pair the owner actually opened. Newer comparisons
// can appear while this review is open without replacing its starting point.
const fingerprint = S.String.check(S.isPattern(/^[a-f0-9]{64}$/));
const AnotherYear = S.Struct({
  projectId: ProjectId,
  peer: ProjectId,
  id: fingerprint,
  review: fingerprint,
  after: S.optionalKey(ProjectId),
});
type Pair = NonNullable<ReturnType<typeof comparePair>>;

export function thirdSource(
  current: Album,
  peer: Album,
  album: Album,
  pair: Pair,
) {
  const event = yearLabel(pair.label).toLowerCase();
  const disputed = new Set<string>();
  for (const anchor of [current, peer]) {
    const id = albumEventId(anchor.id, album.id, event);
    if (anchor.dismissed.includes(id) || album.dismissed.includes(id)) return;
    for (const source of disputedSources(anchor, album)) disputed.add(source);
  }
  if (pair.sources.some((s) => disputed.has(s.sourceHash))) return;
  for (const key of disputedSources(current, peer)) disputed.add(key);
  return album.notes.find(
    (note) =>
      note.event === event &&
      !disputed.has(note.source.sourceHash) &&
      pair.sources.every(
        (s) =>
          s.year !== note.source.year &&
          s.sourceHash !== note.source.sourceHash,
      ),
  )?.source;
}

// Both the private notes and the editing copies can change while the owner
// is looking. Bind all three choices, even a withdrawal followed by consent.
export function filmSources(
  albums: Album[],
  pair: Pair,
  extra: Pair["sources"][number],
) {
  const sources = [...pair.sources, extra].sort((a, b) => a.year - b.year);
  const photos = sources
    .map((source) => {
      const album = albums.find((a) => a.id === source.projectId)!;
      const p = album.project;
      const clip = p.catalog!.clips[source.clipNumber - 1]!;
      const pin = p.editingDigests?.[clip.clipId];
      // A family contribution needs its own attribution decision. A proxy
      // without a lossless still or a mismatched canvas cannot supply this cut.
      if (
        p.run.status !== "succeeded" ||
        p.familyLocal ||
        p.voiceNote ||
        !clip.photo ||
        clip.hasAudio ||
        clip.frames !== 120 ||
        !pin ||
        !fingerprintPattern.test(clip.clipId) ||
        clip.proxyId !== clip.clipId + "-6.mp4" ||
        clip.keyframeIds.length !== 3 ||
        !clip.keyframeIds.every(
          (key, i) => key === clip.clipId + "-6-" + (i + 1) + ".jpg",
        ) ||
        p.indexErrors?.[clip.clipId]
      )
        return;
      return { project: p, revision: album.revision, clip, pin };
    })
    .filter((p) => p !== undefined);
  if (
    photos.length !== 3 ||
    new Set(photos.map((s) => s.project.format ?? "wide")).size !== 1 ||
    new Set(photos.map((s) => s.clip.clipId)).size !== 3
  )
    return;
  const filmReview = hash([
    pair.review,
    sources,
    photos.map(({ project, revision, clip, pin }) => [
      project.id,
      revision,
      project.run.id,
      project.revision,
      project.format,
      project.fromGooglePhotos,
      clip.clipId,
      pin,
    ]),
  ]);
  return { photos, film: { third: extra.projectId, filmReview } };
}
const fingerprintPattern = /^[a-f0-9]{64}$/;

export function anotherAlbumYear(
  raw: unknown,
):
  | (Pair & {
      nextAfter?: string;
      film?: { third: string; filmReview: string };
    })
  | null {
  const input = S.decodeUnknownSync(AnotherYear)(raw);
  return readStore(root, (db) => {
    if (!db || !initialized(db) || input.projectId === input.peer) return null;
    db.exec("BEGIN");
    const current = participatingAlbum(input.projectId, db);
    const peer = participatingAlbum(input.peer, db);
    if (!current || !peer) return null;
    const pair = comparePair(current, peer, input.id);
    if (!pair || pair.review !== input.review) return null;

    const batchSize = 12;
    const albums = db
      .prepare(
        `SELECT project FROM memories
      WHERE project NOT IN (?, ?) AND project > ?
      AND CASE WHEN json_valid(data) THEN json_array_length(data,'$.albumEvents') > 0 END
      ORDER BY project LIMIT ?`,
      )
      .all(current.id, peer.id, input.after ?? "", batchSize + 1);
    for (const row of albums.slice(0, batchSize)) {
      try {
        const album = participatingAlbum(String(row.project), db);
        const source = album && thirdSource(current, peer, album, pair);
        if (source && album) {
          const eligible = filmSources([current, peer, album], pair, source);
          return {
            ...pair,
            ...(eligible && { film: eligible.film }),
            sources: [...pair.sources, source].sort((a, b) => a.year - b.year),
          };
        }
      } catch {
        // A disconnected or unreadable album cannot supply a third source.
      }
    }
    const nextAfter =
      albums.length > batchSize
        ? String(albums[batchSize - 1].project)
        : undefined;
    return { ...pair, nextAfter };
  });
}

// Called inside the same private write transaction as the dismissal.
export function checkAlbumDismissal(
  db: DatabaseSync,
  id: string,
  action: {
    peer: string;
    review: string;
    id: string;
  },
) {
  const current = participatingAlbum(id, db);
  const peer = action.peer !== id && participatingAlbum(action.peer, db);
  const idea = current && peer && comparePair(current, peer);
  if (!idea || idea.id !== action.id || idea.review !== action.review)
    throw new NoteError(
      "Las notas de la comparación cambiaron. Revisa de nuevo los dos álbumes.",
    );
}
