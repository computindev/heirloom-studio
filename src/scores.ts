import { archivalSilence } from "./archival-silence";
// Stable selection IDs, independent of the user's local filenames and their hashes.
export const scores = [
  {
    id: "walzer-tender",
    label: "Ternura · Walzer",
    bpm: 76,
    detail: "Acordes cálidos y notas espaciadas para las miradas.",
  },
  {
    id: "walzer-play",
    label: "Alegría · Walzer",
    bpm: 112,
    detail: "Pulsos ligeros y respuestas cortas para escenas en movimiento.",
  },
  {
    id: "walzer-memory",
    label: "Nostalgia · Walzer",
    bpm: 66,
    detail: "Una melodía suave en registro bajo, con espacio para recordar.",
  },
] as const;
export type Mood = (typeof scores)[number];
export const scoreFor = (id: string) => scores.find((s) => s.id === id);

// A generated score or private silent bed can grow with the edit. An
// imported track and a voice-note recording retain their measured endpoint.
export function editFrameLimit(p: { musicId: string; musicFrames?: number }) {
  return scoreFor(p.musicId) || p.musicId === archivalSilence
    ? 18000
    : (p.musicFrames ?? 0);
}
