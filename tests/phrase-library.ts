import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Project } from "../src/schemas/commands";
import { hash } from "../src/server/editorial/bounds";
import { emptyNotes, type YearState } from "../src/server/editorial/years";
import { writeStore } from "../src/server/editorial/year-store";

export const phraseProject = "12500000-0000-4000-8000-000000000001";
export function phraseLibrary(root: string, proxyBytes: Buffer) {
  function recording(label: string) {
    const clipId = hash(label);
    return {
      sourceHash: hash(["original", label]),
      clipId,
      frames: 120,
      hasAudio: true,
      proxyId: clipId + ".mp4",
      keyframeIds: [1, 2, 3].map((n) => clipId + "-" + n + ".jpg"),
      description: "Clip de prueba",
      transcript:
        label === "primero"
          ? [{ inFrame: 52, outFrame: 68, text: "Una prueba" }]
          : null,
      voice: null,
      laughter: null,
      emotionScore: null,
      visualQuality: null,
    };
  }
  const clips = [
    recording("primero"),
    recording("segundo"),
    recording("tercero"),
  ] as const;
  const p: Project = {
    id: phraseProject,
    name: "Prueba de frases",
    folderId: "prueba",
    musicId: "walzer-tender",
    mode: "manual",
    targetFrames: 120,
    revision: 1,
    updated: 1,
    excluded: [],
    catalog: {
      version: 1,
      fps: 30,
      projectId: phraseProject,
      targetFrames: 120,
      clips,
    },
    run: { id: "prueba", status: "succeeded", progress: 1, stage: "Listo" },
  };
  const entries = clips.map((c, i) => ({
    sourceHash: c.sourceHash,
    year: 2001 + i,
    event: "Evento privado",
    evidence: "Fuente privada",
  }));
  const marks = clips.map((c, i) => ({
    sourceHash: c.sourceHash,
    inFrame: i + 6,
    outFrame: i + 37,
    words: ["Pasa el pan", "Otra cucharada", "La tetera azul"][i],
  }));
  const owner: YearState = {
    ...emptyNotes,
    entries,
    voiceMarks: marks,
    home: true,
    opened: [hash("idea")],
    albumEvents: [clips[0].sourceHash],
  };
  const folder = join(root, p.id, "artifacts");
  mkdirSync(folder, { recursive: true });
  for (const clip of clips)
    writeFileSync(join(folder, clip.proxyId), proxyBytes);
  function saveProject(project: Project) {
    const db = new DatabaseSync(join(root, "jobs.sqlite"));
    try {
      db.exec(
        "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,data TEXT)",
      );
      db.prepare("INSERT OR REPLACE INTO projects VALUES (?,?)").run(
        project.id,
        JSON.stringify(project),
      );
    } finally {
      db.close();
    }
  }
  function saveNotes(state: YearState, revision = 1) {
    writeStore(root, (db) =>
      db
        .prepare("INSERT OR REPLACE INTO memories VALUES (?,?,?)")
        .run(p.id, revision, JSON.stringify(state)),
    );
  }
  saveProject(p);
  saveNotes(owner);
  return { p, owner, clips, marks, entries, folder, saveProject, saveNotes };
}
