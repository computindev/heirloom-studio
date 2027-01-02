import { carried } from "../../closing-sound";
import { auditionDigest } from "../media/editing-files";
import { checkWind } from "../../wind";
import { editingFiles } from "../media/editing-files";
export { masterId } from "../media/editing-files";
import { archivalSilence } from "../../archival-silence";
import {
  detailLabel,
  memoOriginalName,
  voiceRanges,
  voiceSilence,
} from "../../voice-note";
import { Schema as S } from "effect";
import {
  matchesAudioDelivery,
  matchesMovie,
  mixIdentity,
} from "../render/identity";
import { captionsFor, captionFile } from "../../captions";
import { Finish, type Project } from "../../schemas/commands";
import { BeatGrid, Catalog, Edl, QaReport } from "../../schemas/contracts";
import { scoreFor } from "../../scores";
import { PhotoAccountRecords } from "../../photo-accounts";
import { FamilyEntries } from "../../family-contribution";
import { YearEntries } from "../editorial/years";
import { hash, validate } from "../editorial/bounds";

const length = S.Int.check(S.isGreaterThan(0));
const token = S.NonEmptyString;
const engine = S.Literals(["ffmpeg", "bloodshot"]);
const Output = S.Struct({
  id: token,
  revision: length,
  frames: length,
  receipt: S.Struct({
    requested: engine,
    effective: engine,
    version: token,
    backend: S.optionalKey(token),
    renderKey: S.optionalKey(token),
    mixId: token,
    elapsed: S.Natural,
    final: QaReport.fields.final.members[0],
  }),
});
const Revision = S.Struct({
  updated: S.Natural,
  evidence: S.Record(
    S.String,
    S.Struct({
      provider: S.Literals(["local", "fixture", "google"]),
      audioModel: S.optionalKey(S.Literal("Silero VAD v6 · local")),
      sampling: S.String.check(S.isPattern(/^[a-zA-Z0-9._ -]{1,100}$/)),
      sampleFrames: S.Array(S.Natural),
      audioOffsetSamples: S.Int,
      levels: S.optionalKey(S.String.check(S.isPattern(/^[0-9a-f]*$/))),
      encoder: S.optionalKey(S.Literals(["ffv1", "libx264", "videotoolbox"])),
    }),
  ),
  catalog: Catalog,
  edl: Edl,
  grid: BeatGrid,
  output: Output,
  musicFrames: length,
  scoreId: S.optionalKey(token),
  finish: S.optionalKey(Finish),
  fieldRecording: S.optionalKey(S.String.check(S.isPattern(/^[0-9a-f]{64}$/))),
  photos: S.Boolean,
  protectVoices: S.Boolean,
  speechLanguage: S.optionalKey(S.Literals(["en", "es"])),
  format: S.Literals(["wide", "portrait", "uhd"]),
  style: S.Literals(["classic", "intimate", "lively"]),
});
const Manifest = S.Struct({
  format: S.Literal("heirloom-project"),
  version: S.Literal(1),
  id: token,
  name: token,
  fromGooglePhotos: S.NullOr(S.Boolean),
  includeTranscripts: S.Boolean,
  notes: S.optionalKey(YearEntries.check(S.isMinLength(1))),
  familyLocal: S.optionalKey(S.Literal(true)),
  localOnly: S.optionalKey(S.Literal(true)),
  contributions: S.optionalKey(FamilyEntries),
  photoAccounts: S.optionalKey(PhotoAccountRecords),
  voiceNote: S.optionalKey(
    S.Struct({
      photos: S.Int.check(S.isBetween({ minimum: 3, maximum: 5 })),
      cuts: S.optionalKey(S.Array(S.Int).check(S.isMaxLength(4))),
      detail: S.optionalKey(
        S.Struct({
          photo: S.Int.check(S.isBetween({ minimum: 1, maximum: 5 })),
          cell: S.Int.check(S.isBetween({ minimum: 0, maximum: 8 })),
          sourceHash: S.String.check(S.isPattern(/^[a-f0-9]{64}$/)),
        }),
      ),
      original: S.optionalKey(S.String.check(S.isPattern(memoOriginalName))),
    }),
  ),
  captionRevisions: S.Array(length),
  originals: S.NullOr(S.Array(token)),
  revisions: S.NonEmptyArray(Revision),
  playbackHistory: S.Array(Output),
});
export type Manifest = typeof Manifest.Type;
export type Revision = typeof Revision.Type;
type Output = typeof Output.Type;
export const digestPattern = /^[a-f0-9]{64}$/;
const musicPattern = /^[a-f0-9]{64}\.(wav|mp3)$/;
export const sourceExtension = /\.(mp4|m4v|mov|webm|mkv|jpe?g|png|webp)$/i;
export class ArchiveError extends Error {}
export function requireArchive(value: unknown, message: string): asserts value {
  if (!value) throw new ArchiveError(message);
}
export function projectId(id: string) {
  requireArchive(
    /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(id),
    "El identificador del proyecto no es válido.",
  );
}
function checkOutput(o: Output) {
  const r = o.receipt;
  requireArchive(
    /^[a-f0-9]{64}\.mp4$/.test(o.id) &&
      digestPattern.test(r.mixId) &&
      digestPattern.test(r.final.sha256) &&
      r.final.frames === o.frames &&
      r.final.passed &&
      r.final.decoded &&
      r.final.hasAudio &&
      (!r.final.archivalSilence ||
        matchesAudioDelivery(archivalSilence, r.final)) &&
      r.final.fps === 30 &&
      r.final.codec === "h264" &&
      /^[A-Za-z0-9._+~:-]+$/.test(r.version) &&
      (!r.backend || /^[A-Za-z0-9._+ -]+$/.test(r.backend)) &&
      (!r.renderKey ||
        (digestPattern.test(r.renderKey) &&
          matchesMovie(o.id, r.renderKey, r.backend, r.final.sha256))),
    "La película carece de una verificación compatible.",
  );
}
export function parseManifest(json: string) {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw Error("El índice de la copia no es JSON válido.");
  }
  return readManifest(value);
}
export function readManifest(value: unknown) {
  let m: Manifest;
  try {
    m = S.decodeUnknownSync(Manifest, { onExcessProperty: "error" })(value);
  } catch {
    // Neither the CLI nor a server function should echo rejected private text.
    throw Error("El índice de la copia contiene datos no válidos.");
  }
  projectId(m.id);
  const archival = m.revisions[0].scoreId === archivalSilence;
  let last = 0;
  for (const r of m.revisions) {
    const { catalog, edl, grid, output } = r;
    requireArchive(
      catalog.projectId === m.id &&
        edl.revision === output.revision &&
        output.revision > last &&
        Math.abs(edl.durationFrames - output.frames) <= 1 &&
        r.musicFrames >= edl.durationFrames &&
        musicPattern.test(grid.musicHash) &&
        (!r.scoreId ||
          scoreFor(r.scoreId) ||
          r.scoreId === archivalSilence ||
          (r.scoreId === voiceSilence && m.voiceNote)) &&
        (r.scoreId === archivalSilence) === archival &&
        matchesAudioDelivery(r.scoreId, output.receipt.final) &&
        output.receipt.mixId ===
          mixIdentity(r.scoreId, grid.musicHash, edl.acts),
      "La edición no corresponde a la película aprobada.",
    );
    if (archival)
      requireArchive(
        m.localOnly &&
          !m.voiceNote &&
          !r.protectVoices &&
          !r.speechLanguage &&
          edl.durationFrames === output.frames &&
          edl.beatsHash === hash(grid) &&
          grid.musicHash.endsWith(".wav") &&
          grid.method === "none" &&
          grid.confidence === null &&
          !grid.beats.length &&
          !grid.onsets.length &&
          catalog.clips.every((c) => !c.hasAudio) &&
          Object.values(r.evidence).every((e) => e.provider === "local"),
        "La copia no corresponde a un proyecto local con originales sin audio.",
      );
    validate(edl, catalog);
    const ending = carried(edl.acts.flat());
    if (ending)
      requireArchive(
        !!r.protectVoices &&
          !m.voiceNote &&
          r.evidence[ending.clipId]?.provider === "local" &&
          r.evidence[ending.clipId]?.audioModel === "Silero VAD v6 · local",
        "Falta la revisión del sonido sobre la foto.",
      );
    if (r.finish?.reduceWind) checkWind(recovered(m, r), edl);
    for (const c of catalog.clips) {
      requireArchive(
        digestPattern.test(c.clipId) &&
          digestPattern.test(c.sourceHash) &&
          new RegExp("^" + c.clipId + "(-[0-9]+)?\\.mp4$").test(c.proxyId) &&
          c.keyframeIds.every((key) =>
            new RegExp("^" + c.clipId + "(-[0-9]+)+\\.jpg$").test(key),
          ) &&
          (m.includeTranscripts || c.transcript === null),
        "Una referencia del catálogo no es válida.",
      );
    }
    requireArchive(
      Object.keys(r.evidence).every((id) =>
        catalog.clips.some((c) => c.clipId === id),
      ),
      "Los datos de análisis contienen un clip ajeno al catálogo.",
    );
    last = output.revision;
  }
  const movies = new Map<string, string>();
  for (const output of [
    ...m.revisions.map((r) => r.output),
    ...m.playbackHistory,
  ]) {
    checkOutput(output);
    const previous = movies.get(output.id);
    requireArchive(
      matchesAudioDelivery(m.revisions[0].scoreId, output.receipt.final) &&
        output.revision <= last &&
        (!previous || previous === output.receipt.final.sha256),
      "La revisión o la huella de la película no es coherente.",
    );
    movies.set(output.id, output.receipt.final.sha256);
  }
  const captions = new Set(m.captionRevisions);
  requireArchive(
    captions.size === m.captionRevisions.length &&
      m.captionRevisions.every(
        (n) =>
          m.includeTranscripts && m.revisions.some((r) => r.edl.revision === n),
      ) &&
      m.revisions.every(
        (r) => r.speechLanguage === undefined || captions.has(r.edl.revision),
      ),
    "La referencia de los subtítulos no es válida.",
  );
  if (m.voiceNote) {
    requireArchive(
      m.familyLocal && (!m.voiceNote.original || m.originals),
      "La grabación original requiere una copia familiar con originales.",
    );
    const detail = m.voiceNote.detail;
    if (detail)
      requireArchive(
        detail.photo <= m.voiceNote.photos &&
          m.revisions.every((r) =>
            r.catalog.clips.some(
              (c) =>
                c.photo && !c.hasAudio && c.sourceHash === detail.sourceHash,
            ),
          ),
        "Falta el detalle de la fotografía del relato.",
      );
    if (m.voiceNote.cuts || detail) {
      const prepared = m.revisions[0].catalog.clips.find(
        (clip) => !clip.photo && clip.hasAudio,
      );
      requireArchive(prepared, "Falta el vídeo preparado con la voz.");
      voiceRanges(prepared.frames, m.voiceNote.photos, m.voiceNote.cuts);
    }
  }
  if (m.photoAccounts) {
    const photos = new Set(
      m.revisions.flatMap((r) =>
        r.catalog.clips.filter((c) => c.photo).map((c) => c.sourceHash),
      ),
    );
    requireArchive(
      m.familyLocal && m.photoAccounts.every((r) => photos.has(r.sourceHash)),
      "Un relato no corresponde a una foto de este proyecto familiar.",
    );
  }
  if (m.contributions) {
    const sources = sourceHashes(m);
    requireArchive(
      m.familyLocal && m.contributions.every((c) => sources.has(c.sourceHash)),
      "Un aporte no pertenece a este proyecto familiar.",
    );
  }
  if (m.notes) {
    const sources = sourceHashes(m);
    requireArchive(
      m.notes.every((note) => sources.has(note.sourceHash)),
      "Una nota no pertenece a este proyecto.",
    );
  }
  if (m.originals) {
    const needed = sourceHashes(m);
    for (const name of m.originals) {
      requireArchive(
        /^[a-f0-9]{64}\.(mp4|m4v|mov|webm|mkv|jpe?g|png|webp)$/.test(name) &&
          needed.delete(name.split(".")[0]),
        "La referencia del original no es válida.",
      );
    }
    requireArchive(!needed.size, "Faltan originales del catálogo.");
  }
  return m;
}
export function sourceHashes(m: Manifest) {
  return new Set(
    m.revisions.flatMap((r) => r.catalog.clips.map((c) => c.sourceHash)),
  );
}
export function portableOutput(output: Project["output"]) {
  requireArchive(
    output?.receipt,
    "La película necesita una exportación verificada.",
  );
  // Decode only the durable receipt fields. Fallback errors can contain local paths.
  const result = S.decodeUnknownSync(Output)(
    JSON.parse(JSON.stringify(output)),
  );
  checkOutput(result);
  return result;
}
// Check this binding on both sides. A successful backup must pass the
// same microphone check before the owner moves it off this machine.
export function checkAuditions(m: Manifest, sums: ReadonlyMap<string, string>) {
  for (const r of m.revisions) {
    if (!r.fieldRecording) continue;
    const [clip] = r.catalog.clips;
    requireArchive(
      r.catalog.clips.length === 1 &&
        !!clip.hasAudio &&
        r.fieldRecording ===
          auditionDigest(clip, (id) => sums.get("media/" + id)!),
      "La prueba de sonido no coincide con esta grabación.",
    );
  }
}
export function captureRevision(
  p: Project,
  selectedTranscripts: Set<string>,
  captioned = false,
): Revision {
  requireArchive(
    p.catalog &&
      p.edl &&
      p.grid &&
      p.musicFrames &&
      p.edl.revision === p.revision &&
      p.output?.revision === p.revision,
    "Termina de exportar la edición actual antes de archivarla.",
  );
  const raw = S.decodeUnknownSync(Catalog)(p.catalog);
  validate(p.edl, raw);
  const catalog = S.decodeUnknownSync(Catalog)({
    ...raw,
    clips: raw.clips.map((clip, i) => {
      const include =
        selectedTranscripts.has(clip.clipId) &&
        p.mode !== "fixture" &&
        p.evidence?.[clip.clipId]?.provider !== "fixture" &&
        !p.indexErrors?.[clip.clipId];
      return {
        ...clip,
        // Local labels may be import filenames. Use stable, path-free identifiers.
        description:
          p.voiceNote?.detail?.sourceHash === clip.sourceHash
            ? detailLabel(p.voiceNote.detail)
            : !include ||
                sourceExtension.test(clip.description) ||
                /[/\\]/.test(clip.description)
              ? "Fuente " + (i + 1)
              : clip.description,
        transcript: include ? clip.transcript : null,
        ...(!include && clip.transcript?.length
          ? {
              reservedVoice: [
                ...(clip.reservedVoice ?? []),
                ...clip.transcript.map(({ inFrame, outFrame }) => ({
                  inFrame,
                  outFrame,
                })),
              ],
            }
          : {}),
      };
    }),
  });
  const evidence: NonNullable<Project["evidence"]> = {};
  for (const clip of catalog.clips) {
    const entry = p.evidence?.[clip.clipId];
    if (entry)
      evidence[clip.clipId] = {
        provider: entry.provider,
        ...(entry.provider === "local" &&
        entry.audioModel === "Silero VAD v6 · local" &&
        !entry.localTranscriptionIssue
          ? { audioModel: entry.audioModel }
          : {}),
        sampling: entry.sampling,
        sampleFrames: entry.sampleFrames,
        audioOffsetSamples: entry.audioOffsetSamples,
        ...(entry.levels !== undefined ? { levels: entry.levels } : {}),
        ...(entry.encoder ? { encoder: entry.encoder } : {}),
      };
  }
  return S.decodeUnknownSync(Revision)({
    updated: p.updated,
    evidence,
    catalog,
    edl: { ...p.edl, catalogHash: hash(catalog) },
    grid: p.grid,
    output: portableOutput(p.output),
    musicFrames: p.musicFrames,
    ...(scoreFor(p.musicId) ||
    p.musicId === voiceSilence ||
    p.musicId === archivalSilence
      ? { scoreId: p.musicId }
      : {}),
    ...(p.finish ? { finish: p.finish } : {}),
    ...(p.fieldRecording &&
    p.chosenStory === "ambience" &&
    catalog.clips.length === 1 &&
    catalog.clips[0].hasAudio
      ? { fieldRecording: p.fieldRecording }
      : {}),
    photos: !!p.photos,
    protectVoices: !!p.protectVoices,
    ...(captioned && p.speechLanguage !== undefined
      ? { speechLanguage: p.speechLanguage }
      : {}),
    format: p.format ?? "wide",
    style: p.style ?? "classic",
  });
}
export const filmPath = (o: Pick<Output, "revision" | "id">) =>
  "films/r" + o.revision + "-" + o.id;
export const sourceFolder = "Fuentes recuperadas";
export function archivedFamilyFiles(m: Manifest, r: Revision) {
  if (!m.familyLocal || !m.originals) return;
  const byHash = new Map(m.originals.map((name) => [name.split(".")[0], name]));
  return r.catalog.clips.map((c) => byHash.get(c.sourceHash)!);
}
export function recovered(m: Manifest, r: Revision): Project {
  return {
    id: m.id,
    name: m.name,
    revision: r.edl.revision,
    updated: r.updated,
    evidence: { ...r.evidence },
    folderId: hash(sourceFolder),
    musicId: r.scoreId ?? hash(r.grid.musicHash),
    musicFrames: r.musicFrames,
    targetFrames: r.catalog.targetFrames,
    fromGooglePhotos: m.fromGooglePhotos ?? undefined,
    ...(m.localOnly ? { localOnly: true } : {}),
    ...(m.familyLocal
      ? { familyLocal: true, familyFiles: archivedFamilyFiles(m, r) }
      : {}),
    ...(m.voiceNote ? { voiceNote: m.voiceNote } : {}),
    consent: false,
    limitedUse: false,
    mode: "manual",
    engine: "ffmpeg",
    format: r.format,
    style: r.style,
    photos: r.photos,
    protectVoices: r.protectVoices,
    finish: r.finish,
    ...(r.fieldRecording
      ? { fieldRecording: r.fieldRecording, chosenStory: "ambience" as const }
      : {}),
    ...(r.speechLanguage !== undefined
      ? { speechLanguage: r.speechLanguage }
      : {}),
    catalog: r.catalog,
    grid: r.grid,
    edl: r.edl,
    output: r.output,
    excluded: [],
    run: {
      id: hash([m.id, r.edl.revision, "archive"]),
      status: "succeeded",
      progress: 100,
      stage: "Recuperado",
    },
  };
}
export function texts(m: Manifest) {
  const latest = m.revisions.at(-1)!;
  const files = new Map<string, string>();
  files.set(
    "RECUPERAR.txt",
    [
      "Heirloom · Copia privada del proyecto",
      "Abre " + filmPath(latest.output) + " con un reproductor de MP4.",
      m.revisions.length === 1 && !m.playbackHistory.length
        ? "Esta carpeta contiene solo esta exportación y su montaje. Los subtítulos disponibles están junto al MP4."
        : "Las películas anteriores están en films/. Los subtítulos disponibles están junto al MP4.",
      "project.json contiene los montajes a 30 fotogramas por segundo, los créditos, el catálogo y las referencias SHA-256 de las fuentes y de la música.",
      m.originals
        ? "originals/ contiene los archivos que Heirloom importó por su huella SHA-256. Fotos o Google Fotos pueden haber entregado una conversión."
        : "Conserva tus originales por separado. media/ contiene las copias de montaje.",
      ...(m.voiceNote?.original
        ? [
            "La grabación original se encuentra en originals/" +
              m.voiceNote.original +
              ". El vídeo MOV preparado combina la grabación y las fotos para el montaje.",
          ]
        : []),
      m.includeTranscripts
        ? "Esta copia puede contener conversaciones privadas completas de los clips con voz seleccionada."
        : "Esta copia omite las transcripciones y los subtítulos. La película y el sonido pueden contener voces.",
      ...(m.photoAccounts
        ? [
            "project.json guarda los relatos de fotos elegidos sin cifrar. Las fichas retiradas conservan solo su referencia. Al recuperar, abre Clips → Aportes familiares.",
          ]
        : []),
      ...(m.contributions
        ? [
            `project.json contiene ${m.contributions.length} aportes familiares sin cifrar. Cada sourceHash vincula el crédito, el relato y las aclaraciones a su original. Al recuperar, abre Clips → Aportes familiares.`,
          ]
        : []),
      ...(m.notes
        ? [
            `project.json contiene notas privadas sin cifrar (${m.notes.length}) en el campo notes. Cada sourceHash identifica un original. Se conservan las exclusiones de las sugerencias.`,
            "Al recuperar, revisa las notas en Clips → Recuerdos entre años. Las sugerencias en Inicio quedan desactivadas hasta que las actives.",
          ]
        : []),
      "Para editar en Heirloom, abre Mis proyectos → Recuperar una copia. Coloca la carpeta completa en la ubicación indicada y actualiza la lista. Se creará otro proyecto local.",
      "Para recuperar en una biblioteca separada, usa estas órdenes desde Heirloom ya instalado, sustituyendo las rutas entre comillas por las tuyas.",
      'pnpm archive verify "/ruta/copia"',
      'pnpm archive restore "/ruta/copia" "/ruta/recuperacion-nueva"',
      'WORKSPACE_ROOT="/ruta/recuperacion-nueva/workspace" IMPORT_ROOT="/ruta/recuperacion-nueva/imports" pnpm dev',
      "La carpeta de recuperación debe ser nueva. Las ediciones se abren en modo manual sin servicios externos.",
      "Sin Heirloom puedes verificar los archivos desde esta carpeta con sha256sum -c SHA256SUMS (Linux) o shasum -a 256 -c SHA256SUMS (macOS).",
      "Guarda esta carpeta en un soporte privado. Para retirar la copia, elimina la carpeta completa. Conserva otra copia verificada antes de borrar tus fuentes.",
      "",
    ].join("\n"),
  );
  for (const r of m.revisions) {
    if (!m.captionRevisions.includes(r.edl.revision)) continue;
    const cues = captionsFor(recovered(m, r));
    requireArchive(
      cues.length,
      "No se pudieron guardar los subtítulos de la edición.",
    );
    for (const ext of ["vtt", "srt"] as const)
      files.set(
        filmPath(r.output).replace(/\.mp4$/, "." + ext),
        captionFile(cues, ext),
      );
  }
  return files;
}
// The manifest determines every permitted payload name. A checksum list can
// never select extra filesystem paths or remove an editing dependency.
export function payload(m: Manifest) {
  const files = new Map<string, { artifact: string; pinned?: string }>();
  if (m.voiceNote?.original) {
    const name = m.voiceNote.original;
    files.set("originals/" + name, {
      artifact: "voice-original-" + name,
      pinned: name.split(".")[0],
    });
  }
  for (const r of m.revisions) {
    for (const c of r.catalog.clips) {
      for (const id of editingFiles(c))
        files.set("media/" + id, { artifact: id });
    }
    const id = r.grid.musicHash;
    files.set("media/" + id, { artifact: id, pinned: id.split(".")[0] });
  }
  for (const o of [...m.revisions.map((r) => r.output), ...m.playbackHistory])
    files.set(filmPath(o), { artifact: o.id, pinned: o.receipt.final.sha256 });
  return files;
}
