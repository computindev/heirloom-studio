import {
  creditLayout,
  creditTiming,
  finalImageFrames,
  openingTiming,
  openingLayout,
} from "../../credit";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../../schemas/commands";
import type { RenderPlan } from "../../schemas/contracts";

export function colorLook(
  color: NonNullable<Project["finish"]>["color"] | undefined,
) {
  if (color === "sun")
    return ["eq=contrast=1.03:saturation=1.065:gamma_r=1.042:gamma_b=0.97"];
  if (color === "silver")
    return ["hue=s=0", "eq=contrast=1.07:brightness=0.014"];
  return [];
}

// Apply the same finish after assembly on both engines. Never interpolate user
// text into a filter expression. Expansion is disabled even for text files.
export function finishFilters(
  look: Project["finish"],
  plan: RenderPlan,
  tmp: string,
) {
  if (!look) return "";
  const filters = colorLook(look.color);
  const total = plan.edl.durationFrames;
  // An act break inside one uninterrupted recording is not a cut.
  const groups: (typeof plan.edl.acts)[number][number][][] = [];
  for (const act of plan.edl.acts) {
    const prior = groups.at(-1)?.at(-1);
    if (prior?.clipId === act[0].clipId && prior.outFrame === act[0].inFrame)
      groups.at(-1)!.push(...act);
    else groups.push([...act]);
  }
  if (look.crossfade) {
    if (groups.length > 1) filters.push(crossActs(groups));
  } else if (look.dissolve) {
    let cursor = 0;
    for (const act of groups) {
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
    const credit = i
      ? creditLayout(raw, plan.width, plan.height, look.largeCards)
      : openingLayout(
          raw,
          plan.width,
          plan.height,
          look.largeCards,
          look.lowerTitle,
        );
    const text = credit?.text ?? raw.replace(/\s+/gu, " ").trim();
    if (!text) continue;
    const path = join(tmp, "caption-" + i + ".txt");
    writeFileSync(path, text, { mode: 0o600 });
    const safe = path
      .replaceAll("\\", "/")
      .replaceAll("'", "'\\\\\\''")
      .replaceAll(":", "\\:");
    const draw =
      "drawtext=expansion=none:textfile='" +
      safe +
      "':font=Serif:fontcolor=white";
    const lowerCard = (card: NonNullable<typeof credit>, alpha: string) =>
      draw +
      (text.includes("\n") ? ":text_align=C" : "") +
      `:fontsize=${card.size}:box=1:boxcolor=black@0.66:boxborderw=${card.padding}` +
      `:x=(w-text_w)/2:y=h-${card.bottom + card.padding}-text_h` +
      `:alpha='${alpha}'`;
    if (i && credit) {
      const last = finalImageFrames(
        plan.edl.acts.flat(),
        (id) => plan.sources.find((s) => s.clipId === id)?.photoFrames,
      );
      const { start, fade } = creditTiming(total, last);
      // drawtext fades the backing and type together, even on a white frame.
      filters.push(
        lowerCard(
          credit,
          `clip(min((n-${start})/${fade},(${total}-n)/${fade}),0,1)`,
        ),
      );
      continue;
    }
    const { length, fade } = openingTiming(
      total,
      plan.edl.acts.flat(),
      (id) => plan.sources.find((s) => s.clipId === id)?.photoFrames,
      look.lowerTitle,
    );
    if (look.lowerTitle && credit) {
      filters.push(
        lowerCard(credit, `clip(min(n/${fade},(${length}-n)/${fade}),0,1)`),
      );
      continue;
    }
    const size =
      credit?.size ??
      Math.floor(
        Math.min(
          plan.height * 0.078,
          (plan.width * 0.86) / Math.max(1, Array.from(text).length),
        ),
      );
    filters.push(
      draw +
        (credit
          ? `:box=1:boxcolor=black@0.66:boxborderw=${credit.padding}` +
            (text.includes("\n") ? ":text_align=C" : "")
          : "") +
        ":shadowcolor=black@0.82:shadowx=2:shadowy=2:bordercolor=black@0.56:borderw=" +
        Math.max(1, Math.round(size / 36)) +
        ":fontsize=" +
        size +
        ":x=(w-text_w)/2:y=h*0.76-text_h/2:alpha='clip(min((n-0)/6,(" +
        length +
        "-n)/6),0,1)'",
    );
  }
  return filters.join(",");
}

// Dissolve only at act boundaries. Extend each side with its own edge frame
// so no trimmed-out footage appears, no cut moves and sound stays on time.
export function crossActs(
  acts: ReadonlyArray<ReadonlyArray<RenderPlan["edl"]["acts"][number][number]>>,
) {
  const sizes = acts.map((a) =>
    a.reduce((sum, c) => sum + c.outFrame - c.inFrame, 0),
  );
  const half = Math.min(6, Math.floor(Math.min(...sizes) / 4));
  const graph = [
    "fps=30,settb=1/30,setpts=N,split=" +
      sizes.length +
      sizes.map((_, i) => "[h" + i + "]").join(""),
  ];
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
        (i < sizes.length - 1 ? half : 0) +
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
  if (sizes.length === 2)
    return (
      graph.join(";") +
      ";[part0][part1]" +
      dissolve(sizes[0]) +
      ",format=yuv420p,settb=1/30,setpts=N"
    );
  graph.push(
    "[part0][part1]" + dissolve(sizes[0]) + ",fps=30[joined]",
    "[joined][part2]" +
      dissolve(sizes[0] + sizes[1]) +
      ",format=yuv420p,settb=1/30,setpts=N",
  );
  return graph.join(";");
}
