import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../../schemas/commands";
import type { RenderPlan } from "../../schemas/contracts";

// Apply the same finish after assembly on both engines. Never interpolate user
// text into a filter expression. Expansion is disabled even for text files.
export function finishFilters(
  look: Project["finish"],
  plan: RenderPlan,
  tmp: string,
) {
  if (!look) return "";
  const filters: string[] = [];
  const total = plan.edl.durationFrames;
  if (look.color === "sun")
    filters.push(
      "eq=contrast=1.03:saturation=1.065:gamma_r=1.042:gamma_b=0.97",
    );
  if (look.color === "silver")
    filters.push("hue=s=0", "eq=contrast=1.07:brightness=0.014");
  if (look.crossfade) {
    filters.push(crossActs(plan.edl.acts));
  } else if (look.dissolve) {
    let cursor = 0;
    for (const act of plan.edl.acts) {
      const start = cursor;
      for (const c of act) cursor += c.outFrame - c.inFrame;
      const len = Math.min(7, Math.floor((cursor - start) / 4));
      const enabled = ":enable='between(n," + start + "," + (cursor - 1) + ")'";
      filters.push(
        "fade=in:s=" + start + ":n=" + len + enabled,
        "fade=out:s=" + (cursor - len - 1) + ":n=" + len + enabled,
      );
    }
  }
  for (const [i, raw] of [look.title, look.credit].entries()) {
    const text = raw.replace(/\s+/gu, " ").trim();
    if (!text) continue;
    const path = join(tmp, "caption-" + i + ".txt");
    writeFileSync(path, text, { mode: 0o600 });
    const safe = path
      .replaceAll("\\", "/")
      .replaceAll("'", "'\\\\\\''")
      .replaceAll(":", "\\:");
    const shot = plan.edl.acts.flat().at(i ? -1 : 0)!;
    const length = Math.min(
      i ? 105 : 86,
      Math.floor(total * 0.42),
      Math.max(50, shot.outFrame - shot.inFrame - 5),
    );
    const start = i ? total - length : 0;
    const size = Math.floor(
      Math.min(
        plan.height * (i ? 0.064 : 0.078),
        (plan.width * 0.86) / Math.max(1, Array.from(text).length),
      ),
    );
    const alpha =
      "clip(min((n-" + start + ")/6,(" + (start + length) + "-n)/6),0,1)";
    filters.push(
      "drawtext=expansion=none:textfile='" +
        safe +
        "':font=Serif:fontcolor=white:shadowcolor=black@0.82:shadowx=2:shadowy=2:bordercolor=black@0.56:borderw=" +
        Math.max(1, Math.round(size / 36)) +
        ":fontsize=" +
        size +
        ":x=(w-text_w)/2:y=h*0.76-text_h/2:alpha='" +
        alpha +
        "'",
    );
  }
  return filters.join(",");
}

// Dissolve only at act boundaries. Extend each side with its own edge frame
// so no trimmed-out footage appears, no cut moves and sound stays on time.
export function crossActs(acts: RenderPlan["edl"]["acts"]) {
  const sizes = acts.map((a) =>
    a.reduce((sum, c) => sum + c.outFrame - c.inFrame, 0),
  );
  const half = Math.min(6, Math.floor(Math.min(...sizes) / 4));
  const graph = ["fps=30,settb=1/30,setpts=N,split=3[h0][h1][h2]"];
  let cursor = 0;
  for (const [i, size] of sizes.entries()) {
    graph.push(
      "[h" +
        i +
        "]trim=start_frame=" +
        cursor +
        ":end_frame=" +
        (cursor + size) +
        ",setpts=N,tpad=start_mode=clone:stop_mode=clone:start=" +
        (i ? half : 0) +
        ":stop=" +
        (i < 2 ? half : 0) +
        ",settb=1/30,setpts=N,fps=30[part" +
        i +
        "]",
    );
    cursor += size;
  }
  const dissolve = (end: number) =>
    "xfade=transition=fade:duration=" +
    (half * 2) / 30 +
    ":offset=" +
    (end - half) / 30;
  graph.push(
    "[part0][part1]" + dissolve(sizes[0]) + ",fps=30[joined]",
    "[joined][part2]" +
      dissolve(sizes[0] + sizes[1]) +
      ",format=yuv420p,settb=1/30,setpts=N",
  );
  return graph.join(";");
}
