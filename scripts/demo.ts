import { mkdirSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ff } from "../src/server/media/process";
import {
  imports,
  sources,
  command,
  claim,
  projects,
} from "../src/server/jobs/db";
import { processJob } from "../src/server/effect/pipeline/run";
const examples = [
  ["Camino al norte", "1500530", "1470071"],
  ["Días de mar", "1502680", "1518837"],
  ["Postales de Kioto", "1493976", "1516483"],
  ["Lago di Braies", "1476514", "1470770"],
];
const track = "Prueba · Ambiente.wav";
if (!existsSync(join(imports, track)))
  await ff([
    "-f",
    "lavfi",
    "-i",
    "anoisesrc=color=pink:amplitude=0.1:seed=1:duration=12",
    "-af",
    "lowpass=f=600",
    join(imports, track),
  ]);
for (const [name, a, b] of examples) {
  if (projects().some((p) => p.name === name)) continue;
  const dir = join(imports, name);
  mkdirSync(dir, { recursive: true });
  for (const [i, prefix] of [a, b].entries()) {
    const image =
      "public/demo/" +
      readdirSync("public/demo").find((x) => x.startsWith(prefix));
    await ff([
      "-i",
      image,
      ...(i ? ["-f", "lavfi", "-i", "sine=frequency=330:duration=4"] : []),
      "-vf",
      "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,zoompan=z='1+on/2500':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=120:s=1920x1080:fps=30",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p",
      join(dir, i ? "B.mp4" : "A.mp4"),
    ]);
  }
  const { folders, music } = sources();
  const receipt = command({
    action: "create",
    name,
    commandId: crypto.randomUUID(),
    folderId: folders.find((x) => x.label === name)!.id,
    musicId: music.find((x) => x.label === track)!.id,
    targetFrames: 180,
  });
  const p = claim(receipt.projectId);
  if (p) {
    await processJob(p);
    console.log(name, p.run);
    if (p.run.status === "failed") throw Error(p.run.error);
  }
}
