import type { YearNote } from "./server/editorial/years";

export type ConfirmedNote = YearNote & { year: number };

export function isConfirmedNote(note: YearNote): note is ConfirmedNote {
  return typeof note.year === "number" && !note.approximate && !note.exclude;
}

export function noteDateLabel(
  note: Pick<YearNote, "year" | "month" | "day" | "approximate">,
) {
  if (typeof note.year !== "number")
    return `Probablemente entre ${note.year.from} y ${note.year.to}`;
  const value = new Date(
    Date.UTC(note.year, (note.month ?? 1) - 1, note.day ?? 1),
  );
  return (
    (note.approximate ? "Aprox. " : "") +
    value.toLocaleDateString("es", {
      timeZone: "UTC",
      day: note.day ? "numeric" : undefined,
      month: note.month ? "long" : undefined,
      year: "numeric",
    })
  );
}
