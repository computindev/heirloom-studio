import { expect, it } from "vitest";
import { recordingCheck } from "../src/recording-check";
import type { Project } from "../src/schemas/commands";
import type { Catalog, Edl } from "../src/schemas/contracts";
import { recordingProject } from "./recording-check-fixture";

type Clip = Catalog["clips"][number];
type Cut = Edl["acts"][number][number];
function patchClip(p: Project, index: number, patch: Partial<Clip>) {
  Object.assign(p.catalog!.clips[index], patch);
}
function patchCut(p: Project, index: number, patch: Partial<Cut>) {
  Object.assign(p.edl!.acts.flat()[index], patch);
}
const span = { inFrame: 43, outFrame: 56 };

it("offers one listen-only stop in movie coordinates without forwarding source evidence", () => {
  const p = recordingProject(),
    before = structuredClone(p);
  expect(recordingCheck(p)).toEqual({
    shot: 3,
    movieInFrame: 90,
    movieOutFrame: 135,
    listenInFrame: 60,
    listenOutFrame: 165,
  });
  expect(p).toEqual(before);
});

it("measures only complete bins in the audible cut and respects both thresholds", () => {
  const p = recordingProject();
  const levels = (s: string) =>
    (p.evidence!.field.levels = "f".repeat(10) + s + "f".repeat(15));
  levels("888888888000000"); // 9 of 12, 60% coverage, exactly −25.2 dBFS
  p.evidence!.reference.levels = "5".repeat(40); // exactly 10.8 dB contrast
  expect(recordingCheck(p)?.shot).toBe(3);
  levels("888888880000000");
  expect(recordingCheck(p)).toBeUndefined();
  levels("888888888000000");
  patchCut(p, 2, { inFrame: 31, outFrame: 76 }); // loud partial first and last bins excluded
  expect(recordingCheck(p)).toBeUndefined();
  patchCut(p, 2, { inFrame: 30, outFrame: 75 });
  p.evidence!.reference.levels = "6".repeat(40);
  expect(recordingCheck(p)).toBeUndefined();
  p.evidence!.reference.levels = "5".repeat(40);
  p.finish = {
    color: "natural",
    title: "",
    credit: "",
    dissolve: false,
    sourceReduction: 6,
  };
  expect(recordingCheck(p)).toBeUndefined();
});

it("requires a sustained window and full-cut coverage", () => {
  const p = recordingProject();
  p.evidence!.field.levels =
    "0".repeat(10) + "aaa000aaa000aaa" + "0".repeat(15);
  expect(recordingCheck(p)).toBeUndefined();
  p.evidence!.field.levels = "0".repeat(10) + "a".repeat(9) + "0".repeat(21);
  patchCut(p, 2, { outFrame: 78 });
  patchCut(p, 3, { inFrame: 33 }); // 9/16 is below 60%
  expect(recordingCheck(p)).toBeUndefined();
});

it.each([
  ["missing", undefined],
  ["malformed", "a".repeat(39) + "g"],
  ["truncated", "a".repeat(35)],
  ["wrong source length", "a".repeat(41)],
])("skips %s envelope data for either side", (_, levels) => {
  for (const id of ["reference", "field"]) {
    const p = recordingProject();
    p.evidence![id].levels = levels;
    expect(recordingCheck(p)).toBeUndefined();
  }
});

it("uses at least eight voiced bins from an audible, protected, non-private reference", () => {
  const bad: Array<(p: Project) => void> = [
    (p) => patchCut(p, 0, { muteMusic: false }),
    (p) => patchCut(p, 0, { keepOriginalAudio: false }),
    (p) => patchClip(p, 0, { voice: [{ inFrame: 45, outFrame: 66 }] }),
    (p) => patchClip(p, 0, { reservedVoice: [span] }),
    (p) =>
      patchClip(p, 0, { transcript: [{ ...span, text: "No lo compartas" }] }),
    (p) => {
      p.evidence!.reference.levels = "0".repeat(40);
    },
  ];
  for (const change of bad) {
    const p = recordingProject();
    change(p);
    expect(recordingCheck(p)).toBeUndefined();
  }
  const excerpt = recordingProject();
  patchCut(excerpt, 0, {
    muteMusic: false,
    musicPause: { inFrame: 39, outFrame: 63 },
  });
  expect(recordingCheck(excerpt)?.shot).toBe(3);
  patchCut(excerpt, 0, { musicPause: { inFrame: 40, outFrame: 63 } });
  expect(recordingCheck(excerpt)).toBeUndefined();
  const kept = recordingProject();
  patchCut(kept, 0, { muteMusic: false });
  kept.edl = {
    ...kept.edl!,
    keptMoment: { ...kept.edl!.acts[0][0], sourceHash: "original" },
  };
  expect(recordingCheck(kept)?.shot).toBe(3);
});

it("honors deliberate mic levels, protected material and dialogue privacy", () => {
  const bad: Array<(p: Project) => void> = [
    (p) => patchCut(p, 2, { originalReduction: 6 }),
    (p) => patchCut(p, 2, { keepOriginalAudio: false }),
    (p) => patchCut(p, 2, { muteMusic: true }),
    (p) => patchCut(p, 2, { musicPause: span }),
    (p) => {
      p.edl = {
        ...p.edl!,
        keptMoment: { ...p.edl!.acts[1][1], sourceHash: "original" },
      };
    },
    (p) => patchClip(p, 2, { voice: null }),
    (p) => patchClip(p, 2, { transcript: [{ ...span, text: "De paseo" }] }),
    (p) => patchClip(p, 2, { laughter: [span] }),
    (p) => patchClip(p, 2, { reservedVoice: [span] }),
    (p) => patchClip(p, 2, { voice: [{ inFrame: 22, outFrame: 56 }] }),
    (p) =>
      patchClip(p, 2, {
        transcript: [{ inFrame: 18, outFrame: 25, text: "No me grabes" }],
      }),
    (p) => patchClip(p, 2, { photo: true }),
    (p) => {
      p.indexErrors = { field: "failed" };
    },
    (p) => {
      p.evidence!.field.localTranscriptionIssue = "failed";
    },
    (p) => patchClip(p, 2, { moments: [{ ...span, kind: "abrazo" }] }),
    (p) => {
      p.edl = {
        ...p.edl!,
        keptMoment: { ...p.edl!.acts[0][0], sourceHash: "differentSource" },
      };
    },
  ];
  for (const change of bad) {
    const p = recordingProject();
    change(p);
    expect(recordingCheck(p)).toBeUndefined();
  }
});

it("checks the actual source interval on both sides of the film joins", () => {
  for (const index of [1, 3]) {
    const p = recordingProject();
    patchCut(p, index, { keepOriginalAudio: true });
    patchClip(p, index, { reservedVoice: [span] });
    expect(recordingCheck(p)).toBeUndefined();
    patchClip(p, index, { reservedVoice: [{ inFrame: 90, outFrame: 100 }] });
    expect(recordingCheck(p)?.shot).toBe(3);
  }
});

it("never suggests a stop against a pending edit, stale receipt or unverifiable timeline", () => {
  const bad: Array<(p: Project) => void> = [
    (p) => {
      p.proposal = p.edl;
    },
    (p) => {
      p.proposalId = "pending";
    },
    (p) => {
      p.run.status = "running";
    },
    (p) => {
      p.revision++;
    },
    (p) => {
      p.output = undefined;
    },
    (p) => {
      p.output = { ...p.output!, revision: 2 };
    },
    (p) => {
      p.output!.receipt = undefined;
    },
    (p) => {
      Object.assign(p.output!.receipt!.final, { passed: false });
    },
    (p) => patchCut(p, 0, { outFrame: 74 }),
  ];
  for (const change of bad) {
    const p = recordingProject();
    change(p);
    expect(recordingCheck(p)).toBeUndefined();
  }
});

it("chooses the strongest safe recording, with the earliest film position breaking a tie", () => {
  const p = recordingProject();
  const next = { ...p.catalog!.clips[2], clipId: "second" };
  p.catalog = { ...p.catalog!, clips: [...p.catalog!.clips, next] };
  const [reference, before, field, after] = p.edl!.acts.flat();
  p.edl = {
    ...p.edl!,
    durationFrames: 270,
    acts: [
      [reference, before],
      [field, after],
      [{ ...field, clipId: "second" }, after],
    ],
  };
  Object.assign(p.output!, { frames: 270 });
  Object.assign(p.output!.receipt!.final, { frames: 270 });
  p.evidence!.second = { ...p.evidence!.field, levels: "c".repeat(40) };
  expect(recordingCheck(p)).toMatchObject({ shot: 5, movieInFrame: 180 });
  p.evidence!.second.levels = p.evidence!.field.levels;
  expect(recordingCheck(p)?.shot).toBe(3);
  patchClip(p, 2, { reservedVoice: [span] });
  expect(recordingCheck(p)?.shot).toBe(5);
});

it("compares with the loudest protected voice and honors its current level", () => {
  const p = recordingProject();
  const ref = { ...p.catalog!.clips[0], clipId: "anotherReference" };
  p.catalog = { ...p.catalog!, clips: [...p.catalog!.clips, ref] };
  const [reference, before, field, after] = p.edl!.acts.flat();
  p.edl = {
    ...p.edl!,
    durationFrames: 225,
    acts: [
      [reference, { ...reference, clipId: ref.clipId }],
      [before, field],
      [after],
    ],
  };
  Object.assign(p.output!, { frames: 225 });
  Object.assign(p.output!.receipt!.final, { frames: 225 });
  p.evidence!.anotherReference = {
    ...p.evidence!.reference,
    levels: "9".repeat(40),
  };
  expect(recordingCheck(p)).toBeUndefined();
  patchCut(p, 1, { originalReduction: 9 });
  expect(recordingCheck(p)?.shot).toBe(4);
});

it("exposes only the film stop through the local project tool, and only with a playable file", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { invoke } = await import("../src/server/agent/headless");
  const p = recordingProject();
  p.name = "Nombre interno";
  const root = process.env.WORKSPACE_ROOT!;
  const db = new DatabaseSync(join(root, "jobs.sqlite"));
  const saved = JSON.stringify(p);
  db.prepare("INSERT INTO projects(id,data) VALUES(?,?)").run(p.id, saved);
  const inspect = () =>
    invoke(
      "project",
      { projectId: p.id },
      { write: false, allowExternal: false, labels: false, transcripts: false },
    );
  try {
    expect(await inspect()).not.toHaveProperty(
      "recordingCheck",
      expect.anything(),
    );
    const dir = join(root, p.id, "artifacts");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, p.output!.id), "local film fixture");
    const data = await inspect();
    expect(data).toMatchObject({ ok: true, recordingCheck: recordingCheck(p) });
    expect(JSON.stringify(data)).not.toContain("Nombre interno");
    expect(JSON.stringify(data)).not.toContain(p.evidence!.field.levels);
    expect(
      db.prepare("SELECT data FROM projects WHERE id=?").get(p.id)?.data,
    ).toBe(saved);
  } finally {
    db.close();
  }
});
