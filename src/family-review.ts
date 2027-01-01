import {
  familyExtension,
  familyFileBytes,
  familyFormat,
  familyLimit,
  familyManifestBytes,
  familyMedia,
  readFamilyManifest,
  type Claim,
} from "./family-contribution";

export type ReviewRow = { claim: Claim; file?: File; problem?: string };
export async function reviewFamilyFiles(files: File[], signal: AbortSignal) {
  if (files.length > familyLimit * 3)
    throw Error("Elige hasta 24 archivos entre fichas y originales.");
  const documents = files.filter((f) => /\.json$/i.test(f.name));
  if (!documents.length || documents.length > familyLimit)
    throw Error("Elige la ficha JSON junto con los originales recibidos.");
  const rows = new Map<string, ReviewRow>();
  const conflictingPermissions = new Set<string>();
  let unreadable = 0;
  for (const document of documents) {
    signal.throwIfAborted();
    if (document.size > familyManifestBytes) {
      unreadable++;
      continue;
    }
    let entries: readonly Claim[];
    let text = "";
    try {
      text = await document.text();
      entries = readFamilyManifest(text).entries;
    } catch {
      // An identified source without the accepted permission must not be
      // admitted by a neighboring slip. Unrelated unreadable files stay out.
      try {
        const invalid = JSON.parse(text);
        if (
          invalid?.format === familyFormat.format &&
          Array.isArray(invalid.entries)
        ) {
          for (const entry of invalid.entries)
            if (
              typeof entry?.sourceHash === "string" &&
              /^[0-9a-f]{64}$/.test(entry.sourceHash)
            )
              conflictingPermissions.add(entry.sourceHash);
        }
      } catch {
        /* This document identifies no source. */
      }
      unreadable++;
      continue;
    }
    for (const claim of entries) {
      const existing = rows.get(claim.sourceHash);
      if (!existing) rows.set(claim.sourceHash, { claim });
      else if (
        existing.claim.credit !== claim.credit ||
        existing.claim.context !== claim.context ||
        existing.claim.size !== claim.size ||
        familyExtension(existing.claim.name) !== familyExtension(claim.name)
      ) {
        existing.problem =
          "Hay dos fichas distintas para este original. Confirma con la familia cuál usar y vuelve a elegir los archivos.";
      }
    }
  }
  for (const sum of conflictingPermissions) {
    const row = rows.get(sum);
    if (row)
      row.problem =
        "Otra ficha de este original impide comprobar el permiso de uso. Consúltalo con la familia.";
  }
  if (!rows.size)
    throw Error(
      "Ninguna ficha válida. Pide a la familia que la vuelva a guardar desde la invitación.",
    );
  if (rows.size > familyLimit)
    throw Error("Reúne hasta ocho originales por proyecto.");
  const sizes = new Set([...rows.values()].map(({ claim }) => claim.size));
  let ignored = 0;
  for (const file of files.filter((f) => !documents.includes(f))) {
    signal.throwIfAborted();
    if (
      !familyMedia.test(file.name) ||
      file.size > familyFileBytes ||
      !sizes.has(file.size)
    ) {
      ignored++;
      continue;
    }
    let buffer: ArrayBuffer;
    try {
      buffer = await file.arrayBuffer();
    } catch {
      ignored++;
      continue;
    }
    signal.throwIfAborted();
    const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
    const digest = Array.from(bytes, (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    const row = rows.get(digest);
    if (
      !row ||
      row.file ||
      familyExtension(row.claim.name) !== familyExtension(file.name)
    ) {
      ignored++;
      continue;
    }
    if (!mediaHeader(buffer, familyExtension(file.name))) {
      row.problem =
        "El archivo no parece una foto o un vídeo del formato indicado.";
      continue;
    }
    row.file = file;
  }
  signal.throwIfAborted();
  return { rows: [...rows.values()], ignored, unreadable };
}

// Do not hand a text playlist or document to the browser media player.
// The owner's local FFprobe process checks the actual streams on acceptance.
function mediaHeader(file: ArrayBuffer, ext: string) {
  const b = new Uint8Array(file, 0, Math.min(12, file.byteLength));
  const ascii = (start: number, end: number) =>
    String.fromCharCode(...b.subarray(start, end));
  switch (ext) {
    case "jpg":
      return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case "png":
      return b[0] === 0x89 && ascii(1, 8) === "PNG\r\n\x1a\n";
    case "webp":
      return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
    case "mkv":
    case "webm":
      return b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
    default:
      return /^(ftyp|moov|mdat|wide|free|skip|pnot|uuid)$/.test(ascii(4, 8));
  }
}
