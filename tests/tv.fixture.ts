// Standalone synthetic TV host. Never open the developer's Studio workspace.
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { answerChoices } from "../src/kept-moment";
import { captionProject } from "./caption-project";

const dir = mkdtempSync(join(tmpdir(), "heirloom-tv-"));
process.env.WORKSPACE_ROOT = join(dir, "test-work");
process.env.IMPORT_ROOT = join(dir, "test-inputs");
process.env.TV_LAN_IPV4 = "";
const { artifact, root } = await import("../src/server/jobs/db");
const { hash } = await import("../src/server/editorial/bounds");
const { verify } = await import("../src/server/render/ffmpeg");
const { start } = await import("../src/tv/service");

const sql = new DatabaseSync(join(root, "jobs.sqlite"));
async function publish(name: string, source: string, historical = false) {
  const p = captionProject([
    {
      inFrame: 156,
      outFrame: 260,
      text: historical ? "See you by the river." : "Volvemos al atardecer.",
    },
  ]);
  p.speechLanguage = historical ? "en" : "es";
  p.name = name;
  p.id = randomUUID();
  p.catalog = { ...p.catalog!, projectId: p.id };
  p.updated = Date.now();
  p.grid = {
    method: "none",
    musicHash: "fixture",
    confidence: null,
    beats: [],
    onsets: [],
  };
  const cut = p.edl!.acts[0][0];
  const act = (id: string, start: number) =>
    [
      {
        ...cut,
        cutId: id,
        clipId: "voice",
        inFrame: start,
        outFrame: start + 150,
      },
    ] as const;
  p.edl = {
    ...p.edl!,
    durationFrames: 450,
    acts: [act("A", 0), act("B", 150), act("C", 0)],
  };
  if (name === "Al caer la tarde") {
    // One eligible synthetic edition. The other tests still grant the film alone.
    const acts: typeof p.edl.acts = [
      [{ ...p.edl.acts[0][0], clipId: "intro" }],
      ...p.edl.acts.slice(1),
    ];
    p.musicFrames = 450;
    p.edl = {
      ...p.edl,
      acts,
      catalogHash: hash(p.catalog),
      beatsHash: hash(p.grid),
      keptMoment: answerChoices(acts.flat(), 1, p.catalog.clips[0])[0],
    };
  }
  p.output!.id = hash(name) + ".mp4";
  p.output!.frames = 450;
  mkdirSync(artifact(p, ""), { recursive: true });
  const path = artifact(p, p.output!.id);
  execFileSync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-filter_threads",
    "1",
    "-f",
    "lavfi",
    "-i",
    source + ":s=480x270:r=30:d=15",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=1000:r=48000:d=15",
    "-c:v",
    "libx264",
    "-threads",
    "1",
    "-preset",
    "veryfast",
    "-pix_fmt",
    "yuv420p",
    "-g",
    "30",
    "-af",
    "volume=7dB",
    "-ac",
    "2",
    "-c:a",
    "aac",
    ...(historical
      ? [
          "-metadata",
          "comment=Private fixture note",
          "-metadata:s:a:0",
          "handler_name=Private fixture recording",
        ]
      : []),
    "-movflags",
    "+faststart",
    path,
  ]);
  const report = await verify(path, 450, undefined, {
    width: 480,
    height: 270,
  });
  if (!report.passed) throw Error("TV fixture failed technical verification");
  p.output!.receipt!.final = report;
  p.output!.receipt!.mixId = hash([p.grid.musicHash, p.edl.acts]);
  sql
    .prepare("INSERT INTO revisions VALUES (?,?,?)")
    .run(p.id, p.revision, JSON.stringify(p));
  if (historical) {
    p.name = "Borrador privado";
    p.speechLanguage = "es";
    p.revision++;
    p.edl = { ...p.edl, revision: p.revision };
    p.run.status = "failed";
  }
  sql.prepare("INSERT INTO projects VALUES (?,?)").run(p.id, JSON.stringify(p));
  if (name === "Solo en Studio") {
    const { restoreScreening } = await import("./tv-archive");
    await restoreScreening(dir, p, path);
    p.id = randomUUID();
    p.name = "Copia modificada";
    p.catalog = { ...p.catalog!, projectId: p.id };
    mkdirSync(artifact(p, ""), { recursive: true });
    const altered = artifact(p, p.output!.id);
    copyFileSync(path, altered);
    appendFileSync(altered, "different bytes");
    sql
      .prepare("INSERT INTO projects VALUES (?,?)")
      .run(p.id, JSON.stringify(p));
  }
}
try {
  await publish("Solo en Studio", "gradients=seed=19:c0=blue:c1=red");
  await publish("Paseo al río", "testsrc2=alpha=255", true);
  await publish(
    "Al caer la tarde",
    "gradients=seed=42:c0=0x1d2944:c1=0xf08843:c2=0xfdd995:n=3:type=radial:speed=0.036",
  );
  sql.close();
  const host = await start();
  process.once("SIGTERM", () => {
    host.close();
    rmSync(dir, { recursive: true, force: true });
  });
  process.send?.(root);
  console.log("Ready");
} catch (error) {
  rmSync(dir, { recursive: true, force: true });
  throw error;
}
