import { isDeepStrictEqual } from "node:util";
import { Schema as S } from "effect";
import {
  FamilyEntries,
  familyContext,
  familyCredit,
} from "../../family-contribution";
import {
  PhotoAccountRecords,
  PhotoSlip,
  photoAccountLimit,
  type PhotoAccountRecord,
} from "../../photo-accounts";
import { createHash } from "node:crypto";
import { localMixedAlbumLimit, mixedAlbumLimit } from "../../album";
import type { Catalog } from "../../schemas/contracts";
import { StoryProject } from "../../chapters";
import { hash } from "./bounds";
import { canMarkRange, markLimits, safeMarkWords } from "../../voice-mark";
import { isConfirmedNote, type ConfirmedNote } from "../../year-date";

export class NoteError extends Error {}
const strict = { onExcessProperty: "error" } as const;
const digest = S.String.check(S.isPattern(/^[a-f0-9]{64}$/));
const text = (max: number) =>
  S.NonEmptyString.check(S.isMaxLength(max), S.isPattern(/\S/u));
const number = (minimum: number, maximum: number) =>
  S.Int.check(S.isBetween({ minimum, maximum }));
export const VoiceMark = S.Struct({
  sourceHash: digest,
  words: text(markLimits.words).check(S.makeFilter(safeMarkWords)),
  inFrame: S.Natural,
  outFrame: S.Natural,
});
export type VoiceMark = typeof VoiceMark.Type;

const Year = number(1000, 9999);
const Interval = S.Struct({ from: Year, to: Year }).check(
  S.makeFilter(({ from, to }) => from < to),
);
const Entry = S.Struct({
  sourceHash: digest,
  year: S.Union([Year, Interval]),
  month: S.optionalKey(number(1, 12)),
  day: S.optionalKey(number(1, 31)),
  approximate: S.optionalKey(S.Boolean),
  exclude: S.optionalKey(S.Boolean),
  place: S.optionalKey(text(100)),
  subject: S.optionalKey(text(100)),
  event: S.optionalKey(text(100)),
  evidence: text(500),
}).check(
  S.makeFilter(({ event, subject, place, year, month, day, approximate }) => {
    if (!(event || subject || place)) return false;
    if (typeof year !== "number")
      return (
        month === undefined && day === undefined && approximate === undefined
      );
    return (
      !day ||
      (!!month && new Date(Date.UTC(year, month - 1, day)).getUTCDate() === day)
    );
  }),
);
export type YearNote = typeof Entry.Type;
export const YearEntries = S.Array(Entry).check(
  S.isMaxLength(mixedAlbumLimit),
  S.makeFilter(
    (notes) => new Set(notes.map((n) => n.sourceHash)).size === notes.length,
  ),
);
const Sidecar = S.Struct({
  version: S.Literal(1),
  entries: S.Array(S.Unknown).check(S.isBetweenLength(1, mixedAlbumLimit)),
});
const maxBytes = 1024 * 1024;
export function readSidecar(json: string) {
  if (Buffer.byteLength(json) > maxBytes)
    throw new NoteError("El archivo de notas supera 1 MB.");
  let sidecar: typeof Sidecar.Type;
  try {
    sidecar = S.decodeUnknownSync(Sidecar, strict)(JSON.parse(json));
  } catch {
    // Schema and JSON parser errors can include entire private notes.
    throw new NoteError(
      `Revisa el JSON v1. Incluye entre 1 y ${mixedAlbumLimit} notas.`,
    );
  }
  const seen = new Set<string>();
  return sidecar.entries.map((raw, index) => {
    let note: YearNote;
    try {
      note = S.decodeUnknownSync(Entry, strict)(raw);
    } catch {
      throw new NoteError(
        `Revisa la nota ${index + 1}. Incluye la huella, la fecha, la fuente y un evento, tema o lugar.`,
      );
    }
    if (seen.has(note.sourceHash))
      throw new NoteError(
        `La nota ${index + 1} repite el original de otra nota.`,
      );
    seen.add(note.sourceHash);
    return note;
  });
}

const State = S.Struct({
  version: S.Literal(1),
  entries: YearEntries,
  // Only the separate, owner-reviewed phrase file can carry these marks.
  voiceMarks: S.optionalKey(
    S.Array(VoiceMark).check(
      S.isMaxLength(mixedAlbumLimit),
      S.makeFilter(
        (marks) =>
          new Set(marks.map((m) => m.sourceHash)).size === marks.length,
      ),
    ),
  ),
  contributions: S.optionalKey(FamilyEntries),
  photoAccounts: S.optionalKey(PhotoAccountRecords),
  albumEvents: S.optionalKey(
    S.Array(digest).check(S.isMaxLength(mixedAlbumLimit)),
  ),
  home: S.Boolean,
  openedFollowups: S.optionalKey(S.Array(digest)),
  dismissed: S.Array(digest),
  opened: S.Array(digest),
});
export type YearState = typeof State.Type;
export const emptyNotes: YearState = {
  version: 1,
  entries: [],
  home: false,
  dismissed: [],
  opened: [],
};
export const decodeNotes = S.decodeUnknownSync(State, strict);
export const ProjectId = text(100);
export const FollowupKey = S.Struct({
  openingId: StoryProject,
  projectId: StoryProject,
  id: digest,
});
export type FollowupKey = typeof FollowupKey.Type;
export const FollowupDecision = S.Struct({
  ...FollowupKey.fields,
  review: digest,
});
export type FollowupDecision = typeof FollowupDecision.Type;
const reviewedFilm = {
  projectId: ProjectId,
  revision: S.Natural,
  notesRevision: S.Natural,
  runId: text(100),
  outputId: S.NullOr(text(100)),
  catalogHash: digest,
  musicHash: text(100),
  frames: S.Natural,
  slow: S.optionalKey(S.Boolean),
};
export const FilmApproval = S.Union([
  S.Struct({
    ...reviewedFilm,
    ideaId: digest,
    clips: S.Array(text(100)).check(S.isBetweenLength(2, mixedAlbumLimit)),
  }),
  S.Struct({
    ...reviewedFilm,
    followup: S.Struct({ openingId: StoryProject, id: digest, review: digest }),
    clips: S.Array(text(100)).check(S.isBetweenLength(2, mixedAlbumLimit)),
  }),
  S.Struct({
    ...reviewedFilm,
    clips: S.Array(text(100)).check(S.isBetweenLength(2, localMixedAlbumLimit)),
    day: S.String.check(S.isPattern(/^\d{4}-\d{2}-\d{2}$/)),
    positions: S.Array(number(0, 4095)).check(
      S.isBetweenLength(2, localMixedAlbumLimit),
    ),
  }),
]);
export type FilmApproval = typeof FilmApproval.Type;
const Update = S.Struct({
  projectId: ProjectId,
  expectedRevision: S.Natural,
  action: S.Union([
    S.Struct({ kind: S.Literal("save"), entry: Entry }),
    S.Struct({
      kind: S.Literal("photo-slip"),
      slip: PhotoSlip,
      beforeArrival: S.optionalKey(S.Literal(true)),
    }),
    S.Struct({
      kind: S.Literal("withdraw-photo-account"),
      sourceHash: digest,
      id: digest,
    }),
    S.Struct({ kind: S.Literal("markVoice"), mark: VoiceMark }),
    S.Struct({ kind: S.Literal("unmarkVoice"), sourceHash: digest }),
    S.Struct({
      kind: S.Literal("clarify"),
      sourceHash: digest,
      text: familyContext,
      credit: S.optionalKey(familyCredit),
      reuseCredit: S.optionalKey(S.Boolean),
      expectedFolderCredit: S.optionalKey(familyCredit),
    }),
    S.Struct({ kind: S.Literal("import"), json: S.String }),
    S.Struct({ kind: S.Literal("remove"), sourceHash: digest }),
    S.Struct({ kind: S.Literal("home"), show: S.Boolean }),
    S.Struct({
      kind: S.Literal("albumEvent"),
      sourceHash: digest,
      enabled: S.Boolean,
    }),
    S.Struct({
      kind: S.Literal("dismissAlbumEvent"),
      id: digest,
      peer: ProjectId,
      review: digest,
    }),
    S.Struct({ kind: S.Literals(["dismiss", "open"]), id: digest }),
    S.Struct({ kind: S.Literals(["restore", "clear"]) }),
  ]),
});
export type YearUpdate = typeof Update.Type;
export function readUpdate(input: unknown): YearUpdate {
  try {
    return S.decodeUnknownSync(Update, strict)(input);
  } catch {
    const kind = (input as { action?: { kind?: unknown } } | null)?.action
      ?.kind;
    if (kind === "photo-slip" || kind === "withdraw-photo-account")
      throw new NoteError(
        "Revisa la ficha, la foto y el permiso del relato recibido.",
      );
    throw new NoteError(
      "Revisa la fecha, la fuente y el evento, tema o lugar de la nota.",
    );
  }
}

type IdeaKind = "event" | "subject" | "place";
export const yearLabel = (value: string) =>
  value.trim().normalize().replace(/\s+/gu, " ");
export function matchingIdeas(notes: readonly YearNote[], catalog: Catalog) {
  const originals = new Set(catalog.clips.map((clip) => clip.sourceHash));
  const groups = new Map<string, { kind: IdeaKind; notes: ConfirmedNote[] }>();
  function add(kind: IdeaKind, note: ConfirmedNote) {
    const id = hash([
      catalog.projectId,
      kind,
      yearLabel(note[kind]!).toLowerCase(),
    ]);
    const group = groups.get(id) ?? { kind, notes: [] };
    group.notes.push(note);
    groups.set(id, group);
  }
  for (const note of notes) {
    if (!originals.has(note.sourceHash) || !isConfirmedNote(note)) continue;
    if (note.event) add("event", note);
    else if (note.subject) add("subject", note);
    if (note.place) add("place", note);
  }
  return [...groups.entries()]
    .flatMap(([id, { kind, notes: group }]) => {
      group.sort(
        (a, b) =>
          a.year - b.year ||
          (a.month ?? 0) - (b.month ?? 0) ||
          (a.day ?? 0) - (b.day ?? 0) ||
          a.sourceHash.localeCompare(b.sourceHash),
      );
      const years = [...new Set(group.map((n) => n.year))];
      if (years.length < 2) return [];
      return [
        {
          id,
          kind,
          label: yearLabel(group[0][kind]!),
          years,
          sources: group.map((n) => n.sourceHash),
        },
      ];
    })
    .sort(
      (a, b) =>
        a.kind.localeCompare(b.kind) ||
        b.years.length - a.years.length ||
        b.sources.length - a.sources.length ||
        a.id.localeCompare(b.id),
    );
}
export type YearIdea = ReturnType<typeof matchingIdeas>[number];
export const edition = (idea: YearIdea) => hash([idea.id, idea.years]);

const withDefaults = (note: YearNote) => ({
  approximate: false,
  exclude: false,
  ...note,
});

export function applyYearChange(
  state: YearState,
  catalog: Catalog | undefined,
  action: Exclude<YearUpdate["action"], { kind: "dismissAlbumEvent" }>,
): YearState {
  // Removal belongs to the verified notebook record. Its original can be
  // offline, absent from the newest edition, or awaiting a fresh catalog.
  if (action.kind === "withdraw-photo-account")
    return withdrawPhotoAccount(state, action.sourceHash, action.id);
  if (action.kind === "photo-slip") {
    const slip = action.slip;
    if (slip.format === "heirloom-photo-withdrawal") {
      const id = createHash("sha256").update(slip.key, "utf8").digest("hex");
      if (!action.beforeArrival)
        return withdrawPhotoAccount(state, slip.sourceHash, id);
      // The owner saw a text-free request. Never remove an account that
      // wasn't displayed at confirmation, even if it shares this reference.
      const records = state.photoAccounts ?? [];
      const existing = records.find((record) => record.id === id);
      if (existing) {
        if (existing.sourceHash === slip.sourceHash && "withdrawn" in existing)
          return state;
        throw new NoteError(
          "Vuelve a revisar la ficha junto al relato guardado.",
        );
      }
      if (
        !catalog?.clips.some((c) => c.photo && c.sourceHash === slip.sourceHash)
      )
        throw new NoteError("Elige una foto del catálogo de este proyecto.");
      return addPhotoRecord(state, {
        id,
        sourceHash: slip.sourceHash,
        withdrawn: true,
      });
    }
    if (action.beforeArrival)
      throw new NoteError("Se necesita la ficha de retirada.");
    if (
      !catalog?.clips.some((c) => c.photo && c.sourceHash === slip.sourceHash)
    )
      throw new NoteError("Elige una foto del catálogo de este proyecto.");
    return savePhotoSlip(state, catalog.projectId, slip);
  }
  if (!catalog) throw new NoteError("El catálogo no está disponible.");
  const revised = (entries: readonly YearNote[]) => {
    const editions = new Set(matchingIdeas(entries, catalog).map(edition));
    const next = new Map(entries.map((n) => [n.sourceHash, n]));
    const previous = new Map(state.entries.map((n) => [n.sourceHash, n]));
    const unchanged = (source: string) => {
      const before = previous.get(source),
        after = next.get(source);
      return (
        !!before &&
        !!after &&
        isDeepStrictEqual(withDefaults(before), withDefaults(after))
      );
    };
    return {
      ...state,
      entries,
      ...(state.albumEvents && {
        albumEvents: state.albumEvents.filter(unchanged),
      }),
      ...(state.voiceMarks && {
        voiceMarks: state.voiceMarks.filter((mark) =>
          unchanged(mark.sourceHash),
        ),
      }),
      opened: state.opened.filter((id) => editions.has(id)),
    };
  };
  switch (action.kind) {
    case "clear":
      if (!state.contributions && !state.photoAccounts) return emptyNotes;
      return {
        ...emptyNotes,
        ...(state.contributions && { contributions: state.contributions }),
        ...(state.photoAccounts && { photoAccounts: state.photoAccounts }),
      };
    case "clarify": {
      if (
        !state.contributions?.some((c) => c.sourceHash === action.sourceHash) ||
        !catalog.clips.some((c) => c.sourceHash === action.sourceHash)
      )
        throw new NoteError("Este aporte ya no pertenece al catálogo.");
      return {
        ...state,
        contributions: state.contributions.map((entry) => {
          if (entry.sourceHash !== action.sourceHash) return entry;
          const original = entry.submittedCredit ?? entry.credit;
          const credit = action.credit?.trim() ?? entry.credit;
          const text = action.text.trim();
          return {
            sourceHash: entry.sourceHash,
            context: entry.context,
            credit,
            ...(credit !== original ? { submittedCredit: original } : {}),
            ...(text ? { clarification: text } : {}),
          };
        }),
      };
    }
    case "unmarkVoice":
      return {
        ...state,
        voiceMarks:
          state.voiceMarks?.filter((m) => m.sourceHash !== action.sourceHash) ??
          [],
      };
    case "markVoice": {
      const { mark } = action;
      const note = state.entries.find((n) => n.sourceHash === mark.sourceHash);
      if (!note || !isConfirmedNote(note))
        throw new NoteError("Guarda primero una nota con la fecha confirmada.");
      const clip = catalog.clips.find((c) => c.sourceHash === mark.sourceHash);
      if (!clip || !canMarkRange(clip, mark.inFrame, mark.outFrame))
        throw new NoteError(
          "Elige entre 0,2 y 30 segundos de una grabación sin audio reservado ni conversación delicada.",
        );
      const remaining =
        state.voiceMarks?.filter((m) => m.sourceHash !== mark.sourceHash) ?? [];
      return {
        ...state,
        voiceMarks: [...remaining, { ...mark, words: mark.words.trim() }],
      };
    }
    case "albumEvent": {
      const selected = new Set(state.albumEvents);
      if (action.enabled) {
        const note = state.entries.find(
          (entry) => entry.sourceHash === action.sourceHash,
        );
        if (
          !note?.event ||
          !isConfirmedNote(note) ||
          !catalog.clips.some((clip) => clip.sourceHash === note.sourceHash)
        )
          throw new NoteError(
            "Esta nota ya no tiene un evento con fecha confirmada en el catálogo.",
          );
        selected.add(note.sourceHash);
      } else selected.delete(action.sourceHash);
      return { ...state, albumEvents: [...selected] };
    }
    case "home":
      return { ...state, home: action.show };
    case "restore":
      return { ...state, dismissed: [] };
    case "open":
    case "dismiss": {
      const ideas = matchingIdeas(state.entries, catalog);
      const idea = ideas.find((i) => i.id === action.id);
      if (!idea || state.dismissed.includes(idea.id))
        throw new NoteError("Esta idea ya no está disponible.");
      if (action.kind === "dismiss")
        return { ...state, dismissed: [...state.dismissed, idea.id] };
      // Keep a single bit per current idea and year set, no viewing history.
      const opened = ideas
        .map(edition)
        .filter((id) => state.opened.includes(id) || id === edition(idea));
      return { ...state, opened };
    }
    case "remove":
      return revised(
        state.entries.filter((n) => n.sourceHash !== action.sourceHash),
      );
    case "save":
    case "import": {
      const next = new Map(state.entries.map((n) => [n.sourceHash, n]));
      const originals = new Set(catalog.clips.map((clip) => clip.sourceHash));
      for (const note of action.kind === "save"
        ? [action.entry]
        : readSidecar(action.json)) {
        if (!originals.has(note.sourceHash))
          throw new NoteError(
            "Hay originales que no pertenecen a este catálogo.",
          );
        const previous = next.get(note.sourceHash);
        if (action.kind === "import" && previous) {
          if (!isDeepStrictEqual(withDefaults(previous), withDefaults(note)))
            throw new NoteError(
              "Una nota ya existe con otros datos. Puedes corregir la nota aquí antes de importar.",
            );
          continue;
        }
        next.set(note.sourceHash, note);
      }
      if (action.kind === "import" && next.size === state.entries.length)
        return state;
      if (next.size > mixedAlbumLimit)
        throw new NoteError(
          "No caben más notas. Revisa los originales fuera del catálogo.",
        );
      return revised([...next.values()]);
    }
  }
}

function savePhotoSlip(
  state: YearState,
  projectId: string,
  slip: Extract<PhotoSlip, { format: "heirloom-photo-account" }>,
): YearState {
  if (slip.projectId !== projectId)
    throw new NoteError(
      "Este relato corresponde a la invitación de otro proyecto.",
    );
  const { sourceHash, id, author, text, permission } = slip;
  const record = { sourceHash, id, author, text, permission };
  const records = state.photoAccounts ?? [];
  const existing = records.find((r) => r.id === id);
  if (existing) {
    if ("withdrawn" in existing)
      throw new NoteError(
        "Este relato se retiró. Para volver a contarlo, pide una ficha nueva.",
      );
    if (
      existing.sourceHash === sourceHash &&
      existing.author === author &&
      existing.text === text
    )
      return state;
    throw new NoteError(
      "Esta ficha difiere de la que se guardó. Confírmala con quien contó el recuerdo.",
    );
  }
  return addPhotoRecord(state, record);
}

function addPhotoRecord(
  state: YearState,
  record: PhotoAccountRecord,
): YearState {
  const records = state.photoAccounts ?? [];
  if (records.length >= photoAccountLimit)
    throw new NoteError(
      `Este proyecto ya conserva ${photoAccountLimit} fichas entre relatos y retiradas.`,
    );
  return { ...state, photoAccounts: [...records, record] };
}

function withdrawPhotoAccount(
  state: YearState,
  sourceHash: string,
  id: string,
): YearState {
  const records = state.photoAccounts;
  const existing = records?.find(
    (r) => r.id === id && r.sourceHash === sourceHash,
  );
  if (!existing || !records)
    throw new NoteError(
      "Esta retirada no corresponde a un relato de esta foto.",
    );
  if ("withdrawn" in existing) return state;
  const withdrawn: PhotoAccountRecord = { sourceHash, id, withdrawn: true };
  return {
    ...state,
    photoAccounts: records.map((r) => (r === existing ? withdrawn : r)),
  };
}
