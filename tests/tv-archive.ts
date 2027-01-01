// Reuse the TV host's verified test pattern. Nothing in this package comes
// from a developer library. Unused editing assets are opaque placeholders.
import { Schema } from "effect";
import { Catalog, Edl } from "../src/schemas/contracts";
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../src/schemas/commands";
import { hash } from "../src/server/editorial/bounds";
import { payload, readManifest, texts } from "../src/server/archive/format";
import { textHash } from "../src/server/archive/files";
import { publishedCaptionEdition } from "../src/owner-caption-track";
import { writeOwnerCaptionTrack } from "../src/server/owner-captions";
import { duplicateProject } from "../src/server/archive/restore";

export async function restoreScreening(dir: string, p: Project, mp4: string) {
  const id = randomUUID();
  const clipId = hash("test clip");
  const musicHash = textHash("test asset") + ".wav";
  const catalog = Schema.decodeUnknownSync(Catalog)({
    ...p.catalog!,
    projectId: id,
    clips: [
      {
        ...p.catalog!.clips[0],
        clipId,
        frames: 450,
        sourceHash: hash("test source"),
        proxyId: clipId + ".mp4",
        keyframeIds: [1, 2, 3].map((i) => clipId + "-" + i + ".jpg"),
      },
    ],
  });
  const acts = p.edl!.acts.map(([cut], i) => [
    { ...cut, clipId, inFrame: i * 150, outFrame: (i + 1) * 150 },
  ]);
  const edl = Schema.decodeUnknownSync(Edl)({
    ...p.edl!,
    acts,
    catalogHash: hash(catalog),
  });
  const output = {
    ...p.output!,
    receipt: { ...p.output!.receipt!, mixId: hash([musicHash, edl.acts]) },
  };
  const m = readManifest({
    version: 1,
    format: "heirloom-project",
    name: "Río de verano",
    id,
    includeTranscripts: true,
    captionRevisions: [1, 2, 4],
    originals: null,
    fromGooglePhotos: false,
    revisions: [1, 2, 3, 4].map((revision) => ({
      catalog,
      edl: { ...edl, revision },
      output: { ...output, revision },
      grid: { ...p.grid!, musicHash },
      updated: 0,
      evidence: {},
      musicFrames: 450,
      photos: false,
      protectVoices: false,
      format: "wide",
      style: "classic",
    })),
    playbackHistory: [
      { ...output, revision: 1 },
      { ...output, revision: 2, id: hash("another render") + ".mp4" },
    ],
  });
  const bundle = join(dir, "portable");
  for (const name of ["films", "media"])
    mkdirSync(join(bundle, name), { recursive: true });
  const sums: string[] = [];
  for (const [name, item] of payload(m)) {
    if (name.startsWith("films/")) copyFileSync(mp4, join(bundle, name));
    else writeFileSync(join(bundle, name), "test asset");
    sums.push((item.pinned ?? textHash("test asset")) + "  " + name);
  }
  const json = JSON.stringify(m);
  const documents = texts(m);
  documents.set("project.json", json);
  for (const [name, text] of documents) {
    const revision = /^films\/r(\d+)-/.exec(name)?.[1];
    const saved = revision
      ? text.replace("Volvemos al atardecer.", "Recuerdo " + revision + ".")
      : text;
    writeFileSync(join(bundle, name), saved);
    sums.push(textHash(saved) + "  " + name);
  }
  writeFileSync(join(bundle, "SHA256SUMS"), sums.join("\n") + "\n");
  const fork = await duplicateProject(bundle, textHash(json));
  rmSync(bundle, { recursive: true });
  // Only the recovered library survives. Damage one sidecar after restore.
  const { artifact, get } = await import("../src/server/jobs/db");
  const edition = publishedCaptionEdition(fork, get(fork).output)!;
  await writeOwnerCaptionTrack({
    edition,
    generation: 0,
    track: {
      language: "en",
      cues: [{ inFrame: 0, outFrame: 420, text: "We came back at dusk." }],
    },
  });
  writeFileSync(
    artifact(get(fork), "r4-" + output.id.replace(/mp4$/, "vtt")),
    "Changed",
  );
}
