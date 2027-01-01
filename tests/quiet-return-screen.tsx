import { createRoot } from "react-dom/client";
import { useState } from "react";
import { Workbench } from "../src/workbench";
import { CompareEdits } from "../src/compare";
import type { Candidate } from "../src/agent/types";
import type { Project } from "../src/schemas/commands";

export function mount(p: Project) {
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
