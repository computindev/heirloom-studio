export type PlaceHistoryStep = {
  kind: "open_place_history";
  href: string;
  requiresConfirmation: true;
  readOnly: true;
};

export function placeHistoryLanguage(message: string) {
  const question = message
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^por favor,? /, "")
    .replace(/^¿|[.?!]+$/g, "");
  if (
    /^(?:please )?(?:(?:show(?: me)?|tell me) )?how (?:has this place changed|this place (?:has )?changed) (?:over the years|over time)$/.test(
      question,
    )
  )
    return "en";
  if (
    /^(?:(?:muestrame|ensename|dime|quiero ver|puedes mostrarme|me puedes mostrar) )?como (?:(?:ha cambiado|cambio|ha evolucionado|fue cambiando) este (?:lugar|sitio)|este (?:lugar|sitio) ha cambiado) (?:con los anos|a lo largo de los anos|con el tiempo|con el paso de los anos|a traves de los anos|entre anos)$/.test(
      question,
    )
  )
    return "es";
}

export function placeHistoryStep(projectId: string): PlaceHistoryStep {
  return {
    kind: "open_place_history",
    href: "/projects/" + encodeURIComponent(projectId) + "/catalog#lugares",
    requiresConfirmation: true,
    readOnly: true,
  };
}

export function placeHistoryReply(projectId: string, language: "en" | "es") {
  return {
    answer:
      language === "en"
        ? "Compare images, dates and sources for places you’ve confirmed in the private notebook."
        : "Compara imágenes, fechas y fuentes de los lugares que confirmaste en el cuaderno privado.",
    changes: [],
    nextStep: placeHistoryStep(projectId),
  };
}
