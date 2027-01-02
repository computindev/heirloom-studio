// Both first-film renderers stage a 48 kHz stereo float mix at 30 fps.
export const mixBytes = (frames: number) => frames * 1600 * 2 * 4;

const needs = {
  mix: "La mezcla de la película",
  score: "La pista musical",
  original: "La copia temporal de un original",
  result: "La copia local del resultado",
};

export type WorkspaceShortfall = {
  purpose: keyof typeof needs;
  neededBytes: number;
  availableBytes: number;
};

export function spaceNotice(issue: WorkspaceShortfall) {
  const { purpose, neededBytes, availableBytes } = issue;
  if (
    !Object.hasOwn(needs, purpose) ||
    !Number.isSafeInteger(neededBytes) ||
    neededBytes < 1 ||
    !Number.isSafeInteger(availableBytes) ||
    availableBytes < 0
  )
    return;
  if (purpose === "result" && availableBytes === 0)
    return "El disco del proyecto indica 0 bytes libres para guardar el resultado. Libera espacio allí y reintenta.";
  const amount = (n: number) =>
    n.toLocaleString("es-CL") + (n === 1 ? " byte" : " bytes");
  return `Quedan ${amount(availableBytes)} libres en el disco del proyecto. ${needs[purpose]} necesita al menos ${amount(neededBytes)}. Libera espacio allí y reintenta.`;
}
