import type { DatabaseSync } from "node:sqlite";
import { Schema as S } from "effect";
import { mixedAlbumLimit } from "../../album";
import { StoryProject } from "../../chapters";
import { phraseClip } from "../../voice-mark";
import { isConfirmedNote } from "../../year-date";
import { hash } from "../editorial/bounds";
import { NoteError, VoiceMark } from "../editorial/years";
import { readRow, readStore, writeStore } from "../editorial/year-store";
import { sha256, unchangedFile } from "../archive/files";
import { get, mediaFile, root } from "../jobs/db";

const strict = { onExcessProperty: "error" } as const;
const digest = S.String.check(S.isPattern(/^[a-f0-9]{64}$/));
const distinct = (values: readonly string[]) =>
  new Set(values).size === values.length;
const format = "heirloom-private-phrases";
const PacketMark = S.Struct({
  ...VoiceMark.fields,
  year: S.Int.check(S.isBetween({ minimum: 1000, maximum: 9999 })),
  clipId: digest,
  frames: S.Natural,
  previewSha256: digest,
});
type PacketMark = typeof PacketMark.Type;
const Packet = S.Struct({
  format: S.Literal(format),
  version: S.Literal(1),
  projectId: StoryProject,
  marks: S.Array(PacketMark).check(
    S.isBetweenLength(1, mixedAlbumLimit),
    S.makeFilter((m) => distinct(m.map((x) => x.sourceHash))),
  ),
  checksum: digest,
});
const approval = S.optionalKey(
  S.Struct({ review: digest, consent: S.Literal(true) }),
);
const Request = S.Union([
  S.Struct({
    projectId: StoryProject,
    selection: S.Array(digest).check(
      S.isBetweenLength(1, mixedAlbumLimit),
      S.makeFilter(distinct),
    ),
    approval,
  }),
  S.Struct({
    projectId: StoryProject,
    json: S.NonEmptyString.check(S.isMaxLength(1024 * 1024)),
    approval,
  }),
]);
export type PhraseRequest = typeof Request.Type;

function readPacket(json: string) {
  let packet: typeof Packet.Type;
  try {
    if (Buffer.byteLength(json) > 1024 * 1024) throw Error();
    packet = S.decodeUnknownSync(Packet, strict)(JSON.parse(json));
    if (packet.checksum !== hash([packet.projectId, packet.marks]))
      throw Error();
  } catch {
    throw new NoteError(
      "Elige una copia de frases de Heirloom sin modificar, de hasta 1 MB.",
    );
  }
  return packet;
}

function changed(): never {
  throw new NoteError(
    "Las frases, las notas o las grabaciones cambiaron. Vuelve a revisar la selección.",
  );
}
const unavailable = () =>
  new NoteError(
    "Una grabación ya no coincide o no admite frases en ese tramo. Revisa sus originales.",
  );

export async function transferPhrases(input: unknown, signal?: AbortSignal) {
  let request: PhraseRequest;
  try {
    request = S.decodeUnknownSync(Request, strict)(input);
  } catch {
    throw new NoteError(
      "Selecciona frases distintas y confirma la revisión antes de continuar.",
    );
  }
  const { projectId, approval } = request;
  const packet = "json" in request ? readPacket(request.json) : undefined;
  const imported = packet?.marks;
  const sources =
    "selection" in request
      ? request.selection
      : imported!.map((m) => m.sourceHash);

  function snapshot(db?: DatabaseSync) {
    const { revision, state } = readRow(projectId, db);
    const project = get(projectId);
    if (
      packet &&
      packet.projectId !== projectId &&
      project.archive?.sourceProjectHash !== hash(packet.projectId)
    )
      throw new NoteError(
        "La copia pertenece a otro proyecto. Abre el proyecto que recuperaste de su archivo original.",
      );
    const rows = sources.map((sourceHash, index) => {
      const note = state.entries.find((n) => n.sourceHash === sourceHash);
      const saved = state.voiceMarks?.find((m) => m.sourceHash === sourceHash);
      const incoming = imported?.[index];
      const mark = incoming ?? saved;
      const match = mark && phraseClip(project, mark);
      if (!match || !mark) throw unavailable();
      const { clip, number } = match;
      if (
        incoming &&
        (incoming.clipId !== clip.clipId || incoming.frames !== clip.frames)
      )
        throw unavailable();
      if (
        !note ||
        !isConfirmedNote(note) ||
        (incoming && incoming.year !== note.year)
      )
        throw new NoteError(
          `Revisa el clip ${number}. Debe estar incluido y tener una nota con el mismo año confirmado.`,
        );
      if (
        incoming &&
        saved &&
        (saved.words !== incoming.words ||
          saved.inFrame !== incoming.inFrame ||
          saved.outFrame !== incoming.outFrame)
      )
        throw new NoteError(
          `El clip ${number} ya tiene otra frase. Revisa la frase guardada antes de recuperar la copia.`,
        );
      let path;
      try {
        path = mediaFile(project, clip.proxyId);
      } catch {
        throw unavailable();
      }
      if (!path) throw unavailable();
      return {
        mark: {
          sourceHash,
          words: mark.words,
          inFrame: mark.inFrame,
          outFrame: mark.outFrame,
          year: note.year,
          clipId: clip.clipId,
          frames: clip.frames,
        },
        number,
        transcribed: !!clip.transcript?.length,
        exists: !!incoming && !!saved,
        path,
      };
    });
    const identity = hash([
      projectId,
      project.name,
      project.run.id,
      project.revision,
      revision,
      rows,
    ]);
    return { identity, state, revision, rows, projectName: project.name };
  }

  const before = readStore(root, snapshot);
  const checks: (() => string)[] = [];
  const marks: PacketMark[] = [];
  try {
    for (const [index, row] of before.rows.entries()) {
      const check = unchangedFile(row.path);
      const previewSha256 = await sha256(row.path, signal);
      if (imported && imported[index].previewSha256 !== previewSha256)
        throw unavailable();
      checks.push(check);
      marks.push({ ...row.mark, previewSha256 });
    }
  } catch {
    signal?.throwIfAborted();
    throw unavailable();
  }
  const review = hash([packet?.checksum ?? "export", before.identity, marks]);
  if (approval && approval.review !== review) changed();
  function recheck(db?: DatabaseSync) {
    signal?.throwIfAborted();
    const now = snapshot(db);
    if (now.identity !== before.identity) changed();
    try {
      checks.forEach((check) => check());
    } catch {
      throw unavailable();
    }
    return now;
  }

  const rows = marks.map(
    ({ sourceHash, year, inFrame, outFrame, words }, i) => ({
      sourceHash,
      year,
      inFrame,
      outFrame,
      words,
      number: before.rows[i].number,
      exists: before.rows[i].exists,
    }),
  );
  let added: number | null = null;
  let file: string | null = null;
  if (imported && approval) {
    added = writeStore(root, (db) => {
      const now = recheck(db);
      const fresh = rows
        .filter((row) => !row.exists)
        .map(({ sourceHash, words, inFrame, outFrame }) => ({
          sourceHash,
          words,
          inFrame,
          outFrame,
        }));
      if (fresh.length) {
        const next = {
          ...now.state,
          voiceMarks: [...(now.state.voiceMarks ?? []), ...fresh],
        };
        if (next.voiceMarks.length > mixedAlbumLimit)
          throw new NoteError(
            "La copia supera el límite de frases de este proyecto.",
          );
        db.prepare("UPDATE memories SET revision=?,data=? WHERE project=?").run(
          now.revision + 1,
          JSON.stringify(next),
          projectId,
        );
      }
      return fresh.length;
    });
  } else {
    readStore(root, recheck);
    if (approval)
      file = JSON.stringify(
        {
          format,
          version: 1,
          projectId,
          marks,
          checksum: hash([projectId, marks]),
        },
        null,
        2,
      );
  }
  return {
    rows,
    review,
    file,
    added,
    projectName: before.projectName,
    needsTranscripts: !packet && before.rows.some((row) => row.transcribed),
  };
}
