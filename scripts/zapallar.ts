import "dotenv/config";
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
const synthetic = process.argv.includes("--synthetic");
const root = resolve(process.env.WORKSPACE_ROOT || "workspace");
mkdirSync(root, { recursive: true });
const dir = mkdtempSync(join(root, "qa-zapallar-"));
process.env.WORKSPACE_ROOT = dir;
process.env.RENDER_ENGINE = "bloodshot";
process.env.BLOODSHOT_ENABLED = "true";
delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
const mixed = process.argv.includes("--album");
const album = synthetic
  ? "Zapallar 2026"
  : process.env.ZAPALLAR_ALBUM || "Zapallar 2026";
if (synthetic) {
  const inputs = join(dir, "inputs");
  process.env.IMPORT_ROOT = inputs;
  mkdirSync(join(inputs, album), { recursive: true });
  const ff = (...args: string[]) =>
    execFileSync(process.env.FFMPEG_PATH || "ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-filter_threads",
      "2",
      ...args,
    ]);
  ff("-f", "lavfi", "-i", "sine=f=220:r=48000:d=31", join(inputs, "qa.wav"));
  if (mixed)
    ff(
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=320x180:rate=8",
      "-frames:v",
      "142",
      "-threads",
      "1",
      join(inputs, album, "foto-%03d.jpg"),
    );
  for (let i = 0; i < 12; i++) {
    const base = join(dir, i + ".mov"),
      hlg = i !== 11;
    ff(
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=320x180:r=30:d=3",
      "-f",
      "lavfi",
      "-i",
      "sine=f=" + (380 + i * 10) + ":d=3",
      "-vf",
      "hue=h=" +
        i * 27 +
        (hlg
          ? ",zscale=primariesin=709:matrixin=709:transferin=709:primaries=2020:matrix=2020_ncl:transfer=arib-std-b67,format=yuv420p10le"
          : ""),
      ...(hlg
        ? [
            "-c:v",
            "libx265",
            "-x265-params",
            "pools=none:frame-threads=1:log-level=error",
            "-color_primaries",
            "bt2020",
            "-color_trc",
            "arib-std-b67",
            "-colorspace",
            "bt2020nc",
            "-tag:v",
            "hvc1",
          ]
        : ["-c:v", "libx264"]),
      "-preset",
      "ultrafast",
      "-c:a",
      "aac",
      base,
    );
    ff(
      ...(i < 7 ? ["-display_rotation", "90"] : []),
      "-i",
      base,
      "-c",
      "copy",
      join(inputs, album, i + ".mov"),
    );
  }
}
const { get, sources, command, claim, sourcePaths, artifact, mediaFile } =
  await import("../src/server/jobs/db");
const { processJob } = await import("../src/server/effect/pipeline/run");
const { fingerprint } = await import("../src/server/media/ingest");
const { checkBloodshot } = await import("../src/server/render/runtime");
assert.equal(
  await checkBloodshot(),
  undefined,
  "Se necesita Bloodshot 0.1.1. Revisa BLOODSHOT_PATH.",
);
const { folders, music } = sources();
const folder = folders.find((f) => f.label === album);
const track = music.find(
  (f) =>
    f.label.normalize("NFC") ===
    (synthetic
      ? "qa.wav"
      : process.env.ZAPALLAR_TRACK || "Zapallar - Marea quieta (pista QA).wav"
    ).normalize("NFC"),
);
assert(
  folder && track,
  "Añade imports/Zapallar 2026 y la pista WAV. Puedes indicar ZAPALLAR_TRACK en .env.",
);
const { projectId } = command({
  commandId: "create",
  name: album,
  action: "create",
  folderId: folder.id,
  musicId: track.id,
  targetFrames: 900,
  mode: "manual",
  photos: mixed,
  style: mixed ? "lively" : "classic",
  tempo: { bpm: 100, first: 0 },
});
const input = sourcePaths(get(projectId));
async function hashes() {
  const result = [];
  for (const file of readdirSync(input.dir)
    .filter(
      (f) =>
        /\.(mov|mp4|m4v)$/i.test(f) ||
        (mixed && /\.(jpe?g|png|webp)$/i.test(f)),
    )
    .sort())
    result.push(await fingerprint(join(input.dir, file)));
  return result;
}
const before = await hashes();
console.log("Prueba local sin IA. Resultados en", dir);
assert.equal(before.length, mixed ? 154 : 12);
const rows = [];
let first;
for (const [i, engine] of (
  ["bloodshot", "ffmpeg", "ffmpeg", "bloodshot"] as const
).entries()) {
  if (i)
    command({
      commandId: "qa" + i,
      action: "render",
      projectId,
      expectedRevision: 1,
      engine,
    });
  const job = claim(projectId)!;
  console.log(engine, i < 2 ? "primera salida" : "repetición");
  await processJob(job);
  const p = get(projectId);
  assert.equal(
    p.run.status,
    "succeeded",
    p.run.error + " " + p.excluded.join(", "),
  );
  const clips = p.catalog!.clips;
  const photos = clips.filter((c) => c.photo);
  const used = new Set(p.edl!.acts.flat().map((c) => c.clipId));
  const evidence = Object.entries(p.evidence ?? {})
    .filter(([id]) => !photos.some((c) => c.clipId === id))
    .map(([, e]) => e);
  const receipt = p.output!.receipt!;
  const row = {
    engine,
    synthetic,
    photos: photos.length,
    photoMovies: photos.filter((c) =>
      existsSync(artifact(p, c.clipId + ".mov")),
    ).length,
    photosUsed: photos.filter((c) => used.has(c.clipId)).length,
    videoUsed: clips.filter((c) => !c.photo && used.has(c.clipId)).length,
    vertical: evidence.filter((e) => e.vertical).length,
    hdr: evidence.filter((e) => e.transfer).length,
    hardware: evidence.filter((e) => e.encoder === "videotoolbox").length,
    ...receipt,
    timings: p.timings,
  };
  rows.push(row);
  writeFileSync(join(dir, "resultados.json"), JSON.stringify(rows, null, 2));
  console.log(row);
  assert.equal(clips.length, mixed ? 154 : 12);
  assert.equal(photos.length, mixed ? 142 : 0);
  if (mixed) {
    assert(row.photosUsed > 0 && row.videoUsed > 0);
    assert.equal(row.photoMovies, row.photosUsed);
    for (const c of photos) {
      assert(mediaFile(p, c.proxyId));
      assert(mediaFile(p, c.keyframeIds[0]));
      assert.equal(
        existsSync(artifact(p, c.clipId + ".mov")),
        used.has(c.clipId),
      );
    }
  } else assert.equal(used.size, 12);
  assert.equal(row.vertical, 7);
  assert.equal(row.hdr, 11);
  assert.equal(receipt.effective, engine);
  assert(!receipt.fallback);
  assert.equal(receipt.final.frames, 900);
  assert(receipt.final.passed);
  assert.equal(receipt.reuse, i >= 2);
  assert(!p.usage?.length);
  first ??= p.edl;
  assert.deepEqual(first, p.edl);
  if (i >= 2) assert.equal(row.final.sha256, rows[3 - i].final.sha256);
}
assert.deepEqual(before, await hashes());
console.log(
  "Integridad y exportaciones correctas. Objetivo de 120 s en la primera pasada:",
  mixed ? "solo vídeo" : rows[0].elapsed < 120000 ? "cumplido" : "pendiente",
);
