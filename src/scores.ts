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
