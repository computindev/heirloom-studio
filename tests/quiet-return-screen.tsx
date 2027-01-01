import { createRoot } from "react-dom/client";
import { useState } from "react";
import { Workbench } from "../src/workbench";
import { CompareEdits } from "../src/compare";
import type { Candidate } from "../src/agent/types";
import { captionProject } from "./caption-project";

export function mount() {
  const p = captionProject();
  const [first, middle, last] = p.edl!.acts.flat();
  p.edl = {
    ...p.edl!,
    durationFrames: 180,
    acts: [
      [{ ...first, inFrame: 0, outFrame: 60, muteMusic: true }],
      [{ ...middle, inFrame: 0, outFrame: 60, keepOriginalAudio: false }],
      [{ ...last, inFrame: 60, outFrame: 120, keepOriginalAudio: false }],
    ],
  };
  p.musicId = "walzer-tender";
  p.musicFrames = 180;
  p.grid = {
    musicHash: "piano",
    method: "none",
    beats: [],
    onsets: [],
    confidence: null,
  };
  function Screen() {
    const [candidate, save] = useState<Candidate>();
    return candidate ? (
      <CompareEdits p={p} acts={candidate.acts} finish={candidate.finish} />
    ) : (
      <Workbench p={p} save={save} disabled={false} dirty={() => {}} />
    );
  }
  const host = document.createElement("main");
  document.body.append(host);
  createRoot(host).render(<Screen />);
}
