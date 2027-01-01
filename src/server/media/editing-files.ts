import type { Catalog } from "../../schemas/contracts";
import { hash } from "../editorial/bounds";

type Recording = Pick<
  Catalog["clips"][number],
  "sourceHash" | "clipId" | "photo" | "proxyId" | "keyframeIds" | "hasAudio"
>;

export function masterId(c: Recording) {
  return (
    c.clipId + (c.photo && c.proxyId.endsWith("-6.mp4") ? "-still.mkv" : ".mov")
  );
}

export function editingFiles(c: Recording) {
  return [
    masterId(c),
    c.proxyId,
    ...c.keyframeIds,
    ...(c.hasAudio ? [c.clipId + ".wav"] : []),
  ];
}

// Only the two files that can be heard and seen in a matched audition.
// The full editing receipt still checks all files at import and export.
export function auditionDigest(c: Recording, read: (id: string) => string) {
  return hash([
    c.clipId,
    c.sourceHash,
    read(c.proxyId),
    read(c.clipId + ".wav"),
  ]);
}

// Keep one small local receipt per clip, outside prompts and editorial hashes.
// Names bind each digest to its role. Directory, project ID, transcript and
// display labels may change when the family recovers a copy.
export function editingDigest(c: Recording, read: (id: string) => string) {
  return hash([c.sourceHash, editingFiles(c).map((id) => [id, read(id)])]);
}

export function copiedDigests(
  clips: readonly Recording[],
  sums: ReadonlyMap<string, string>,
) {
  return Object.fromEntries(
    clips.map((c) => [
      c.clipId,
      editingDigest(c, (id) => {
        const digest = sums.get("media/" + id);
        if (!digest) throw Error("Falta una toma en la copia.");
        return digest;
      }),
    ]),
  );
}

export const changedRecording =
  "Cambió la huella de una toma, su vista previa o su sonido. Conserva la copia anterior y recupera los archivos verificados antes de volver a intentarlo.";
